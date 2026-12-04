package judge

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync/atomic"
	"time"
)

const (
	memorySampleInterval = 100 * time.Millisecond
	maxProcessCount      = 64
)

type testOutcome struct {
	Status      string
	Actual      json.RawMessage
	UserStdout  string
	UserStderr  string
	DurationMs  int64
	MemoryBytes int64
	Error       *HarnessError
	Message     string
}

func (r *Runner) Run(ctx context.Context, request RunRequest) (RunResult, error) {
	return r.run(ctx, request, nil)
}

// RunWithEvents behaves like Run and additionally emits one TestResult after
// each test. Events are best-effort progress updates; the final RunResult is
// authoritative.
func (r *Runner) RunWithEvents(
	ctx context.Context,
	request RunRequest,
	emit func(TestResult),
) (RunResult, error) {
	return r.run(ctx, request, emit)
}

func (r *Runner) run(
	ctx context.Context,
	request RunRequest,
	emit func(TestResult),
) (RunResult, error) {
	if err := validateRequest(request); err != nil {
		return RunResult{}, err
	}

	language := normalizeLanguage(request.Language)
	runtimePath, err := r.runtimeFor(language)
	if err != nil {
		return RunResult{}, err
	}

	compilerPath := runtimePath
	if language == "java" {
		compilerPath = r.JavacPath
		if compilerPath == "" {
			return RunResult{}, ErrRuntimeMissing
		}
	}

	workspace, err := os.MkdirTemp(r.TempRoot, "base-case-judge-*")
	if err != nil {
		return RunResult{}, fmt.Errorf("create workspace: %w", err)
	}
	defer os.RemoveAll(workspace)

	if err := writeWorkspace(workspace, language, request); err != nil {
		return RunResult{}, err
	}

	compile := compileWorkspace(
		ctx,
		workspace,
		language,
		runtimePath,
		compilerPath,
		javaSolutionName(request.Signature),
		r.GoCache,
	)

	result := RunResult{
		Status:  StatusAccepted,
		Total:   len(request.Tests),
		Compile: compile,
		Tests:   make([]TestResult, 0, len(request.Tests)),
	}

	if ctx.Err() != nil {
		result.Status = StatusCancelled
		result.Message = "The run was cancelled."
		return result, nil
	}

	if !compile.OK {
		result.Status = StatusCompileError
		result.Message = "The code could not be compiled or imported."

		if len(request.Tests) > 0 {
			first := request.Tests[0]
			result.FirstFailure = &Failure{
				Index:      first.Index,
				IsSample:   first.IsSample,
				Status:     StatusCompileError,
				Input:      first.Input,
				Expected:   first.Expected,
				UserStdout: compile.Stdout,
				UserStderr: compile.Stderr,
				Message:    result.Message,
			}
		}

		return result, nil
	}

	for _, test := range request.Tests {
		if ctx.Err() != nil {
			result.Status = StatusCancelled
			result.Message = "The run was cancelled."
			break
		}

		outcome := r.runTest(ctx, workspace, language, runtimePath, request, test)

		testResult := TestResult{
			Index:       test.Index,
			IsSample:    test.IsSample,
			Status:      outcome.Status,
			RuntimeMs:   outcome.DurationMs,
			MemoryBytes: outcome.MemoryBytes,
		}
		result.Tests = append(result.Tests, testResult)
		if emit != nil {
			emit(testResult)
		}
		result.Runtime.TotalMs += outcome.DurationMs
		if outcome.DurationMs > result.Runtime.MaxMs {
			result.Runtime.MaxMs = outcome.DurationMs
		}
		if outcome.MemoryBytes > result.Runtime.PeakMemoryBytes {
			result.Runtime.PeakMemoryBytes = outcome.MemoryBytes
		}

		if outcome.Status == StatusAccepted {
			result.Passed++
			continue
		}

		if result.FirstFailure == nil {
			result.FirstFailure = &Failure{
				Index:       test.Index,
				IsSample:    test.IsSample,
				Status:      outcome.Status,
				Input:       test.Input,
				Expected:    test.Expected,
				Actual:      outcome.Actual,
				UserStdout:  outcome.UserStdout,
				UserStderr:  outcome.UserStderr,
				RuntimeMs:   outcome.DurationMs,
				MemoryBytes: outcome.MemoryBytes,
				Error:       outcome.Error,
				Message:     outcome.Message,
			}
			result.Status = outcome.Status
		}

		if outcome.Status == StatusCompileError {
			result.Compile.OK = false
			result.Compile.Stderr = formatCompileError(outcome)
			result.Message = "The code could not be compiled or imported."
			break
		}

		// Stop at the first non-compile failure. Running every remaining test
		// would turn a slow answer into a minute-long timeout storm, especially
		// in submit mode where 39 hidden tests can each hit the time limit.
		break
	}

	if result.Passed == result.Total && result.Status != StatusCancelled {
		result.Status = StatusAccepted
	}

	return result, nil
}

var supportedParamTypes = map[string]struct{}{
	"int": {}, "long": {}, "double": {}, "boolean": {}, "string": {}, "char": {},
	"int[]": {}, "long[]": {}, "double[]": {}, "boolean[]": {}, "string[]": {},
	"int[][]": {}, "string[][]": {}, "ListNode": {}, "TreeNode": {},
}

var supportedReturnTypes = map[string]struct{}{
	"int": {}, "long": {}, "double": {}, "boolean": {}, "string": {}, "char": {},
	"int[]": {}, "long[]": {}, "double[]": {}, "boolean[]": {}, "string[]": {},
	"int[][]": {}, "string[][]": {}, "ListNode": {}, "TreeNode": {}, "void": {},
}

func validateRequest(request RunRequest) error {
	language := normalizeLanguage(request.Language)
	if language != "python" && language != "typescript" && language != "javascript" &&
		language != "java" && language != "go" {
		return fmt.Errorf("%w: unsupported language %q", ErrInvalidRequest, request.Language)
	}

	if request.Signature.Kind != "function" {
		return fmt.Errorf("%w: only function signatures are supported in the Phase 1 judge", ErrInvalidRequest)
	}

	if strings.TrimSpace(request.Signature.ClassName) == "" {
		return fmt.Errorf("%w: signature.className is required", ErrInvalidRequest)
	}

	if strings.TrimSpace(request.Signature.Method) == "" {
		return fmt.Errorf("%w: signature.method is required", ErrInvalidRequest)
	}

	if language == "java" {
		if !isJavaIdentifier(request.Signature.ClassName) {
			return fmt.Errorf("%w: signature.className is not a valid Java identifier", ErrInvalidRequest)
		}
		if isJavaReservedTypeName(request.Signature.ClassName) {
			return fmt.Errorf("%w: signature.className conflicts with a judge type", ErrInvalidRequest)
		}
		if !isJavaIdentifier(request.Signature.Method) {
			return fmt.Errorf("%w: signature.method is not a valid Java identifier", ErrInvalidRequest)
		}
	}

	if language == "go" {
		if !isGoIdentifier(request.Signature.ClassName) {
			return fmt.Errorf("%w: signature.className is not a valid Go identifier", ErrInvalidRequest)
		}
		if isGoReservedTypeName(request.Signature.ClassName) {
			return fmt.Errorf("%w: signature.className conflicts with a judge type", ErrInvalidRequest)
		}
		if !isGoIdentifier(request.Signature.Method) {
			return fmt.Errorf("%w: signature.method is not a valid Go identifier", ErrInvalidRequest)
		}
	}

	params := make(map[string]bool, len(request.Signature.Params))
	for _, param := range request.Signature.Params {
		if strings.TrimSpace(param.Name) == "" {
			return fmt.Errorf("%w: signature params must have a name", ErrInvalidRequest)
		}
		if language == "java" && !isJavaIdentifier(param.Name) {
			return fmt.Errorf("%w: parameter name %q is not a valid Java identifier", ErrInvalidRequest, param.Name)
		}
		if language == "go" && !isGoIdentifier(param.Name) {
			return fmt.Errorf("%w: parameter name %q is not a valid Go identifier", ErrInvalidRequest, param.Name)
		}
		if _, ok := supportedParamTypes[param.Type]; !ok {
			return fmt.Errorf("%w: unsupported parameter type %q", ErrInvalidRequest, param.Type)
		}
		if params[param.Name] {
			return fmt.Errorf("%w: duplicate parameter %q", ErrInvalidRequest, param.Name)
		}
		params[param.Name] = true
	}

	if _, ok := supportedReturnTypes[request.Signature.Returns]; !ok {
		return fmt.Errorf("%w: unsupported return type %q", ErrInvalidRequest, request.Signature.Returns)
	}

	mutates := make(map[string]bool, len(request.Signature.Mutates))
	for _, name := range request.Signature.Mutates {
		if !params[name] {
			return fmt.Errorf("%w: mutates references unknown parameter %q", ErrInvalidRequest, name)
		}
		if mutates[name] {
			return fmt.Errorf("%w: duplicate mutates entry %q", ErrInvalidRequest, name)
		}
		mutates[name] = true
	}

	if len(request.Tests) == 0 {
		return fmt.Errorf("%w: at least one test is required", ErrInvalidRequest)
	}

	if len(request.Tests) > 500 {
		return fmt.Errorf("%w: too many tests (max 500)", ErrInvalidRequest)
	}

	if request.Mode != "" && request.Mode != "sample" && request.Mode != "submit" && request.Mode != "review" {
		return fmt.Errorf("%w: unsupported mode %q", ErrInvalidRequest, request.Mode)
	}

	return nil
}

func normalizeLanguage(language string) string {
	switch language {
	case "py":
		return "python"
	case "ts":
		return "typescript"
	case "js":
		return "javascript"
	default:
		return language
	}
}

func javaSolutionName(signature Signature) string {
	return signature.ClassName + ".java"
}

func goBinaryName() string {
	if runtime.GOOS == "windows" {
		return "solution.exe"
	}
	return "solution.bin"
}

func isJavaIdentifier(value string) bool {
	if value == "" || isJavaKeyword(value) {
		return false
	}

	for index, char := range value {
		if index == 0 {
			if !isJavaIdentifierStart(char) {
				return false
			}
			continue
		}
		if !isJavaIdentifierPart(char) {
			return false
		}
	}

	return true
}

func isJavaIdentifierStart(char rune) bool {
	return char == '_' || char == '$' ||
		(char >= 'A' && char <= 'Z') ||
		(char >= 'a' && char <= 'z')
}

func isJavaIdentifierPart(char rune) bool {
	return isJavaIdentifierStart(char) || (char >= '0' && char <= '9')
}

func isJavaReservedTypeName(name string) bool {
	switch name {
	case "Harness", "Json", "ListNode", "TreeNode":
		return true
	default:
		return false
	}
}

func isJavaKeyword(value string) bool {
	switch value {
	case "abstract", "assert", "boolean", "break", "byte", "case", "catch", "char",
		"class", "const", "continue", "default", "do", "double", "else", "enum",
		"extends", "final", "finally", "float", "for", "goto", "if", "implements",
		"import", "instanceof", "int", "interface", "long", "native", "new",
		"package", "private", "protected", "public", "return", "short", "static",
		"strictfp", "super", "switch", "synchronized", "this", "throw", "throws",
		"transient", "try", "void", "volatile", "while", "true", "false", "null",
		"_":
		return true
	default:
		return false
	}
}

func isGoIdentifier(value string) bool {
	if value == "" || value == "_" || isGoKeyword(value) {
		return false
	}

	for index, char := range value {
		if index == 0 {
			if !isGoIdentifierStart(char) {
				return false
			}
			continue
		}
		if !isGoIdentifierPart(char) {
			return false
		}
	}

	return true
}

func isGoIdentifierStart(char rune) bool {
	return char == '_' ||
		(char >= 'A' && char <= 'Z') ||
		(char >= 'a' && char <= 'z')
}

func isGoIdentifierPart(char rune) bool {
	return isGoIdentifierStart(char) || (char >= '0' && char <= '9')
}

func isGoReservedTypeName(name string) bool {
	switch name {
	case "ListNode", "TreeNode":
		return true
	default:
		return false
	}
}

func isGoKeyword(value string) bool {
	switch value {
	case "break", "default", "func", "interface", "select", "case", "defer",
		"go", "map", "struct", "chan", "else", "goto", "package", "switch",
		"const", "fallthrough", "if", "range", "type", "continue", "for",
		"import", "return", "var", "nil", "true", "false", "iota":
		return true
	default:
		return false
	}
}

func writeWorkspace(workspace, language string, request RunRequest) error {
	var solutionName string
	var harnessName string
	var harness string

	switch language {
	case "python":
		solutionName = "solution.py"
		harnessName = "harness.py"
		harness = pythonHarness(request.Signature)
	case "typescript":
		solutionName = "solution.ts"
		harnessName = "harness.mjs"
		harness = typescriptHarness(request.Signature, "./solution.mjs")
	case "javascript":
		solutionName = "solution.mjs"
		harnessName = "harness.mjs"
		harness = typescriptHarness(request.Signature, "./solution.mjs")
	case "java":
		solutionName = javaSolutionName(request.Signature)
		harnessName = "Harness.java"
		generated, generateErr := javaHarness(request.Signature)
		if generateErr != nil {
			return fmt.Errorf("%w: %v", ErrInvalidRequest, generateErr)
		}
		harness = generated
	case "go":
		solutionName = "solution.go"
		harnessName = "harness.go"
		generated, generateErr := goHarness(request.Signature)
		if generateErr != nil {
			return fmt.Errorf("%w: %v", ErrInvalidRequest, generateErr)
		}
		harness = generated
	default:
		return fmt.Errorf("%w: unsupported language %q", ErrInvalidRequest, language)
	}

	if language == "java" {
		if err := writeJavaSupport(workspace); err != nil {
			return err
		}
	}
	if language == "go" {
		if err := writeGoSupport(workspace); err != nil {
			return err
		}
	}

	if err := os.WriteFile(filepath.Join(workspace, solutionName), []byte(request.Code), 0o600); err != nil {
		return fmt.Errorf("write solution: %w", err)
	}

	if err := os.WriteFile(filepath.Join(workspace, harnessName), []byte(harness), 0o600); err != nil {
		return fmt.Errorf("write harness: %w", err)
	}

	return nil
}

func writeJavaSupport(workspace string) error {
	files := []struct {
		name    string
		content string
	}{
		{name: "ListNode.java", content: javaListNodeSource},
		{name: "TreeNode.java", content: javaTreeNodeSource},
		{name: "Json.java", content: javaJSONSource},
	}

	for _, file := range files {
		if err := os.WriteFile(
			filepath.Join(workspace, file.name),
			[]byte(file.content),
			0o600,
		); err != nil {
			return fmt.Errorf("write Java support file %s: %w", file.name, err)
		}
	}

	if err := os.WriteFile(
		filepath.Join(workspace, "gson.jar"),
		javaGsonJar,
		0o600,
	); err != nil {
		return fmt.Errorf("write Java JSON library: %w", err)
	}

	if err := os.MkdirAll(filepath.Join(workspace, "classes"), 0o700); err != nil {
		return fmt.Errorf("create Java classes directory: %w", err)
	}

	return nil
}

func writeGoSupport(workspace string) error {
	if err := os.WriteFile(
		filepath.Join(workspace, "judge_types.go"),
		[]byte(goJudgeTypesSource),
		0o600,
	); err != nil {
		return fmt.Errorf("write Go judge types: %w", err)
	}

	if err := os.MkdirAll(filepath.Join(workspace, "gopath"), 0o700); err != nil {
		return fmt.Errorf("create Go workspace directory: %w", err)
	}

	return nil
}

func (r *Runner) runTest(
	parent context.Context,
	workspace string,
	language string,
	runtimePath string,
	request RunRequest,
	test Test,
) testOutcome {
	inputEnvelope, err := json.Marshal(map[string]json.RawMessage{"input": test.Input})
	if err != nil {
		return testOutcome{
			Status:  StatusInternalError,
			Message: fmt.Sprintf("encode test input: %v", err),
		}
	}

	if parent.Err() != nil {
		return testOutcome{
			Status:  StatusCancelled,
			Message: "The run was cancelled.",
		}
	}

	timeout := time.Duration(effectiveTimeLimit(request)) * time.Millisecond
	testContext, cancel := context.WithTimeout(parent, timeout)
	defer cancel()

	command := commandFor(language, runtimePath, workspace, request)
	command.Dir = workspace
	command.Env = sanitizedEnv(workspace, filepath.Dir(runtimePath))
	command.Stdin = bytes.NewReader(inputEnvelope)

	stdout, stdoutOverflow := newCappedBuffer(r.outputLimit())
	stderr, stderrOverflow := newCappedBuffer(r.outputLimit())
	command.Stdout = stdout
	command.Stderr = stderr

	if r.Sandbox {
		sandboxRoot := runtimePath
		// A compiled Go binary lives in the workspace, not the Go runtime tree.
		if language == "go" {
			sandboxRoot = workspace
		}
		command = sandboxCommand(command, workspace, sandboxRoot)
	}
	configureProcess(command)

	if language == "go" {
		_ = os.Remove(filepath.Join(workspace, "result.json"))
	}

	started := time.Now()
	if err := command.Start(); err != nil {
		return testOutcome{
			Status:     StatusInternalError,
			DurationMs: time.Since(started).Milliseconds(),
			Message:    fmt.Sprintf("start runtime: %v", err),
		}
	}

	memoryLimitBytes := int64(effectiveProcessMemoryMb(request)) * 1024 * 1024

	// On Windows this places the child in a kill-on-close Job Object so the
	// runtime tree cannot outlive the judge, even if the judge is killed. The
	// job also carries memory, CPU, and process-count limits as a backstop.
	guard := guardProcess(command.Process.Pid, processLimits{
		MemoryBytes:  memoryLimitBytes,
		CPUTime:      timeout * 2,
		MaxProcesses: maxProcessCount,
	})
	defer guard.release()

	waitChannel := make(chan error, 1)
	go func() {
		waitChannel <- command.Wait()
	}()

	memoryExceeded := make(chan struct{}, 1)
	processExceeded := make(chan struct{}, 1)
	samplerStop := make(chan struct{})
	samplerDone := make(chan struct{})
	var sampledPeak atomic.Int64

	go func() {
		defer close(samplerDone)

		ticker := time.NewTicker(memorySampleInterval)
		defer ticker.Stop()

		for {
			select {
			case <-samplerStop:
				return
			case <-ticker.C:
				current, count := processTreeStats(command.Process.Pid)
				if current > sampledPeak.Load() {
					sampledPeak.Store(current)
				}

				if count > maxProcessCount {
					select {
					case processExceeded <- struct{}{}:
					default:
					}
					return
				}

				if current > memoryLimitBytes {
					select {
					case memoryExceeded <- struct{}{}:
					default:
					}
					return
				}
			}
		}
	}()

	forcedStatus := ""
	forcedMessage := ""
	var waitError error

	select {
	case waitError = <-waitChannel:
	case <-testContext.Done():
		guard.terminate(command.Process.Pid)
		waitError = <-waitChannel
		if errors.Is(testContext.Err(), context.DeadlineExceeded) {
			forcedStatus = StatusTimeLimitExceeded
		} else {
			forcedStatus = StatusCancelled
		}
	case <-stdoutOverflow:
		guard.terminate(command.Process.Pid)
		waitError = <-waitChannel
		forcedStatus = StatusOutputLimitExceeded
	case <-stderrOverflow:
		guard.terminate(command.Process.Pid)
		waitError = <-waitChannel
		forcedStatus = StatusOutputLimitExceeded
	case <-memoryExceeded:
		guard.terminate(command.Process.Pid)
		waitError = <-waitChannel
		forcedStatus = StatusMemoryLimitExceeded
	case <-processExceeded:
		guard.terminate(command.Process.Pid)
		waitError = <-waitChannel
		forcedStatus = StatusRuntimeError
		forcedMessage = fmt.Sprintf("Execution exceeded its process limit (%d).", maxProcessCount)
	}

	close(samplerStop)
	<-samplerDone

	peakMemory := guard.peak(command.ProcessState)
	if sampled := sampledPeak.Load(); sampled > peakMemory {
		peakMemory = sampled
	}

	// A fast allocation can finish between samples. The kernel high-water mark
	// still catches it, so report the limit instead of a misleading pass/fail.
	if forcedStatus == "" && peakMemory > memoryLimitBytes {
		forcedStatus = StatusMemoryLimitExceeded
	}

	duration := time.Since(started).Milliseconds()
	userStdout := stdout.String()
	userStderr := stderr.String()

	// A runtime can exhaust its memory between samples and either exit with a
	// fatal allocation error or hang. Treat its OOM signature as a memory
	// result, including when the watchdog had to stop it at the time limit.
	if memoryFailure(language, userStderr) &&
		(forcedStatus == "" || forcedStatus == StatusTimeLimitExceeded) {
		forcedStatus = StatusMemoryLimitExceeded
		forcedMessage = "Execution exceeded its memory limit."
	}

	if forcedStatus != "" {
		message := forcedMessage
		if message == "" {
			message = "Execution exceeded its time limit."
			switch forcedStatus {
			case StatusOutputLimitExceeded:
				message = "Execution produced too much output and was stopped."
			case StatusCancelled:
				message = "The run was cancelled."
			case StatusMemoryLimitExceeded:
				message = "Execution exceeded its memory limit."
			}
		}
		return testOutcome{
			Status:      forcedStatus,
			UserStdout:  userStdout,
			UserStderr:  userStderr,
			DurationMs:  duration,
			MemoryBytes: peakMemory,
			Message:     message,
		}
	}

	response, ok := harnessResponse{}, false
	if language == "go" {
		if data, readErr := os.ReadFile(filepath.Join(workspace, "result.json")); readErr == nil {
			response, ok = parseHarnessBytes(data)
		}
	} else {
		response, ok = parseHarnessOutput(userStdout)
	}
	if !ok {
		status := StatusRuntimeError
		message := "The program exited without producing a harness result."
		if waitError == nil {
			status = StatusInternalError
			message = "The harness produced no result."
		}
		return testOutcome{
			Status:      status,
			UserStdout:  userStdout,
			UserStderr:  userStderr,
			DurationMs:  duration,
			MemoryBytes: peakMemory,
			Message:     message,
		}
	}

	if language == "go" {
		// Go writes the result envelope to result.json so user stdout remains
		// ordinary program output. Attach the process output to the response.
		response.UserStdout = userStdout
		response.UserStderr = userStderr
	}

	if !response.OK {
		status := StatusRuntimeError
		if response.Error != nil && strings.Contains(response.Error.Type, "SyntaxError") {
			status = StatusCompileError
		}
		// Java's -Xmx is derived from the content memory limit. A heap
		// OutOfMemoryError is therefore a memory-limit result, not a generic
		// runtime failure.
		if response.Error != nil && strings.Contains(response.Error.Type, "OutOfMemoryError") {
			status = StatusMemoryLimitExceeded
		}
		return testOutcome{
			Status:      status,
			UserStdout:  response.UserStdout,
			UserStderr:  response.UserStderr,
			DurationMs:  duration,
			MemoryBytes: peakMemory,
			Error:       response.Error,
		}
	}

	actual, err := buildActual(response, request)
	if err != nil {
		return testOutcome{
			Status:      StatusInternalError,
			UserStdout:  response.UserStdout,
			UserStderr:  response.UserStderr,
			DurationMs:  duration,
			MemoryBytes: peakMemory,
			Message:     fmt.Sprintf("build actual value: %v", err),
		}
	}

	passed, err := compareValues(test.Expected, actual, request.Checker)
	if err != nil {
		return testOutcome{
			Status:      StatusInternalError,
			Actual:      actual,
			UserStdout:  response.UserStdout,
			UserStderr:  response.UserStderr,
			DurationMs:  duration,
			MemoryBytes: peakMemory,
			Message:     fmt.Sprintf("compare result: %v", err),
		}
	}

	if passed {
		return testOutcome{
			Status:      StatusAccepted,
			Actual:      actual,
			UserStdout:  response.UserStdout,
			UserStderr:  response.UserStderr,
			DurationMs:  duration,
			MemoryBytes: peakMemory,
		}
	}

	return testOutcome{
		Status:      StatusWrongAnswer,
		Actual:      actual,
		UserStdout:  response.UserStdout,
		UserStderr:  response.UserStderr,
		DurationMs:  duration,
		MemoryBytes: peakMemory,
		Message:     "The result does not match the expected value.",
	}
}

func commandFor(language, runtimePath, workspace string, request RunRequest) *exec.Cmd {
	if language == "python" {
		return exec.Command(runtimePath, "-I", "-B", "harness.py")
	}

	if language == "go" {
		return exec.Command(filepath.Join(workspace, goBinaryName()))
	}

	if language == "java" {
		heapMb := javaHeapMb(request)
		args := []string{
			fmt.Sprintf("-Xms%dM", minInt(heapMb, 16)),
			fmt.Sprintf("-Xmx%dM", heapMb),
			"-XX:+UseSerialGC",
			"-XX:ActiveProcessorCount=1",
			"-XX:-UsePerfData",
			"-XX:-CreateCoredumpOnCrash",
			"-XX:MaxMetaspaceSize=64M",
			"-XX:ReservedCodeCacheSize=32M",
			"-XX:CompressedClassSpaceSize=32M",
			"-Dfile.encoding=UTF-8",
			"-Dstdout.encoding=UTF-8",
			"-Dstderr.encoding=UTF-8",
			"-Djava.awt.headless=true",
			"-Duser.language=en",
			"-Duser.country=US",
			"-Djava.io.tmpdir=.",
			"-cp",
			"classes" + string(os.PathListSeparator) + "gson.jar",
			"Harness",
		}

		return exec.Command(runtimePath, args...)
	}

	args := []string{
		"--no-warnings",
		"--enable-source-maps",
		fmt.Sprintf("--max-old-space-size=%d", effectiveMemoryMb(request)),
		"harness.mjs",
	}

	return exec.Command(runtimePath, args...)
}

func parseHarnessBytes(data []byte) (harnessResponse, bool) {
	var response harnessResponse
	if err := json.Unmarshal(data, &response); err != nil {
		return harnessResponse{}, false
	}
	if response.OK || response.Error != nil {
		return response, true
	}
	return harnessResponse{}, false
}

func parseHarnessOutput(output string) (harnessResponse, bool) {
	lines := strings.Split(output, "\n")

	for index := len(lines) - 1; index >= 0; index-- {
		line := strings.TrimSpace(lines[index])
		if line == "" {
			continue
		}

		if response, ok := parseHarnessBytes([]byte(line)); ok {
			return response, true
		}
	}

	return harnessResponse{}, false
}

func buildActual(response harnessResponse, request RunRequest) (json.RawMessage, error) {
	if len(request.Signature.Mutates) == 0 {
		if len(response.Result) == 0 {
			return json.RawMessage("null"), nil
		}
		return response.Result, nil
	}

	returnValue := response.Result
	if len(returnValue) == 0 {
		returnValue = json.RawMessage("null")
	}

	mutated := make(map[string]json.RawMessage, len(request.Signature.Mutates))
	for _, name := range request.Signature.Mutates {
		if value, ok := response.Mutated[name]; ok {
			mutated[name] = value
		}
	}

	combined, err := json.Marshal(map[string]any{
		"returnValue": returnValue,
		"mutated":     mutated,
	})
	if err != nil {
		return nil, err
	}

	return combined, nil
}

func formatCompileError(outcome testOutcome) string {
	if outcome.Error == nil {
		return outcome.Message
	}
	if outcome.Error.Stack != "" {
		return outcome.Error.Stack
	}
	return fmt.Sprintf("%s: %s", outcome.Error.Type, outcome.Error.Message)
}

func effectiveTimeLimit(request RunRequest) int {
	limit := request.Limits.TimeMs
	if limit <= 0 {
		limit = 2000
	}

	language := normalizeLanguage(request.Language)
	multiplier := 0.0
	if value, ok := request.Limits.LanguageMultipliers[language]; ok {
		multiplier = value
	}
	// Java pays JVM startup on every test. Existing content predates Java, so
	// apply the same generous multiplier even when a problem has no explicit
	// entry for it.
	if multiplier <= 0 && language == "java" {
		multiplier = 3
	}
	if multiplier > 0 {
		limit = int(float64(limit) * multiplier)
	}

	if limit < 100 {
		return 100
	}
	if limit > 60000 {
		return 60000
	}
	return limit
}

func memoryFailure(language string, stderr string) bool {
	switch normalizeLanguage(language) {
	case "go":
		return strings.Contains(stderr, "fatal error: out of memory") ||
			strings.Contains(stderr, "cannot allocate memory") ||
			strings.Contains(stderr, "VirtualAlloc of")
	case "java":
		return strings.Contains(stderr, "OutOfMemoryError")
	case "python":
		return strings.Contains(stderr, "MemoryError")
	case "typescript", "javascript":
		return strings.Contains(stderr, "JavaScript heap out of memory")
	default:
		return false
	}
}

func effectiveMemoryMb(request RunRequest) int {
	memory := request.Limits.MemoryMb
	if memory <= 0 {
		memory = 256
	}

	language := normalizeLanguage(request.Language)
	if multiplier, ok := request.Limits.LanguageMultipliers[language]; ok && multiplier > 0 {
		memory = int(float64(memory) * multiplier)
	}

	if memory < 32 {
		return 32
	}
	if memory > 4096 {
		return 4096
	}
	return memory
}

// effectiveProcessMemoryMb is the OS-level limit used by the sampler and the
// Windows Job Object. A JVM carries more non-heap overhead than Python or Node,
// so Java gets a small fixed allowance on top of the content limit.
func effectiveProcessMemoryMb(request RunRequest) int {
	memory := effectiveMemoryMb(request)
	if normalizeLanguage(request.Language) == "java" {
		memory += 64
	}
	if memory > 4096 {
		return 4096
	}
	return memory
}

func javaHeapMb(request RunRequest) int {
	heap := effectiveMemoryMb(request) - 80
	if heap < 64 {
		heap = 64
	}
	if heap > 4032 {
		heap = 4032
	}
	return heap
}

func minInt(left, right int) int {
	if left < right {
		return left
	}
	return right
}

func sanitizedEnv(workspace, runtimeDirectory string) []string {
	pathEntries := []string{runtimeDirectory}
	if path := os.Getenv("PATH"); path != "" {
		pathEntries = append(pathEntries, path)
	}

	environment := []string{
		"PATH=" + strings.Join(pathEntries, string(os.PathListSeparator)),
		"TZ=UTC",
		"LANG=en_US.UTF-8",
		"LC_ALL=en_US.UTF-8",
		"PYTHONIOENCODING=utf-8",
		"PYTHONNOUSERSITE=1",
		"PYTHONHASHSEED=0",
		"PYTHONDONTWRITEBYTECODE=1",
		"NODE_NO_WARNINGS=1",
		"NO_COLOR=1",
		"HOME=" + workspace,
		"USERPROFILE=" + workspace,
		"TMPDIR=" + workspace,
		"TEMP=" + workspace,
		"TMP=" + workspace,
	}

	if runtime.GOOS == "windows" {
		for _, key := range []string{"SystemRoot", "WINDIR", "COMSPEC", "PATHEXT"} {
			if value := os.Getenv(key); value != "" {
				environment = append(environment, key+"="+value)
			}
		}
	}

	return environment
}
