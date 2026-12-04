package judge

import (
	"bytes"
	"context"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"

	"github.com/evanw/esbuild/pkg/api"
)

const compileTimeout = 10 * time.Second
const goCompileTimeout = 30 * time.Second

// compileWorkspace validates user code once per run. TypeScript is transpiled
// to plain ESM so each test executes JavaScript directly instead of asking Node
// to strip types again. Python and JavaScript get a syntax-only check. Java is
// compiled to class files once so each test starts a fresh JVM without paying
// the compiler cost again.
func compileWorkspace(
	ctx context.Context,
	workspace string,
	language string,
	runtimePath string,
	compilerPath string,
	solutionName string,
	goCache string,
) CompileResult {
	started := time.Now()

	switch language {
	case "python":
		return compilePython(ctx, workspace, runtimePath, started)
	case "typescript":
		return compileTypeScript(workspace, started)
	case "javascript":
		return checkJavaScript(ctx, workspace, runtimePath, started)
	case "java":
		return compileJava(ctx, workspace, compilerPath, solutionName, started)
	case "go":
		return compileGo(ctx, workspace, compilerPath, goCache, started)
	default:
		return CompileResult{
			OK:         false,
			Stderr:     fmt.Sprintf("Unsupported language %q.", language),
			DurationMs: time.Since(started).Milliseconds(),
		}
	}
}

func compileGo(
	ctx context.Context,
	workspace string,
	goPath string,
	goCache string,
	started time.Time,
) CompileResult {
	compileContext, cancel := context.WithTimeout(ctx, goCompileTimeout)
	defer cancel()

	if goCache == "" {
		goCache = filepath.Join(workspace, "gocache")
	}
	_ = os.MkdirAll(goCache, 0o700)

	args := []string{
		"build",
		"-trimpath",
		"-buildvcs=false",
		"-ldflags", "-s -w",
		"-o", goBinaryName(),
		"solution.go",
		"harness.go",
		"judge_types.go",
	}
	command := exec.CommandContext(compileContext, goPath, args...)
	command.Dir = workspace
	command.Env = goBuildEnv(workspace, goPath, goCache)
	configureProcess(command)

	var stdout bytes.Buffer
	var stderr bytes.Buffer
	command.Stdout = &stdout
	command.Stderr = &stderr

	err := command.Run()
	result := CompileResult{
		OK:         err == nil,
		Stdout:     stdout.String(),
		Stderr:     stderr.String(),
		DurationMs: time.Since(started).Milliseconds(),
	}

	if compileContext.Err() == context.DeadlineExceeded {
		if command.Process != nil {
			killProcessGroup(command.Process.Pid)
		}
		result.OK = false
		result.Stderr = "Compilation exceeded its time limit."
	}

	return result
}

func goBuildEnv(workspace, goPath, goCache string) []string {
	environment := sanitizedEnv(workspace, filepath.Dir(goPath))
	goroot := filepath.Dir(filepath.Dir(goPath))

	return append(
		environment,
		"GOROOT="+goroot,
		"GOCACHE="+goCache,
		"GOPATH="+filepath.Join(workspace, "gopath"),
		"GOTOOLCHAIN=local",
		"GOPROXY=off",
		"GOSUMDB=off",
		"GO111MODULE=off",
		"GOWORK=off",
		"CGO_ENABLED=0",
		"GOTELEMETRY=off",
		"GOENV=off",
	)
}

func compileJava(
	ctx context.Context,
	workspace string,
	compilerPath string,
	solutionName string,
	started time.Time,
) CompileResult {
	compileContext, cancel := context.WithTimeout(ctx, compileTimeout)
	defer cancel()

	args := []string{
		"-encoding", "UTF-8",
		"-proc:none",
		"-g",
		"-Xlint:none",
		"-J-Xmx512m",
		"-d", "classes",
		"-classpath", "gson.jar",
		solutionName,
		"Harness.java",
		"ListNode.java",
		"TreeNode.java",
		"Json.java",
	}
	command := exec.CommandContext(compileContext, compilerPath, args...)
	command.Dir = workspace
	command.Env = sanitizedEnv(workspace, filepath.Dir(compilerPath))

	var stdout bytes.Buffer
	var stderr bytes.Buffer
	command.Stdout = &stdout
	command.Stderr = &stderr

	err := command.Run()
	result := CompileResult{
		OK:         err == nil,
		Stdout:     stdout.String(),
		Stderr:     stderr.String(),
		DurationMs: time.Since(started).Milliseconds(),
	}

	if compileContext.Err() == context.DeadlineExceeded {
		result.OK = false
		result.Stderr = "Compilation exceeded its time limit."
	}

	return result
}

func compilePython(
	ctx context.Context,
	workspace string,
	runtimePath string,
	started time.Time,
) CompileResult {
	compileContext, cancel := context.WithTimeout(ctx, compileTimeout)
	defer cancel()

	command := exec.CommandContext(compileContext, runtimePath, "-I", "-B", "-m", "py_compile", "solution.py")
	command.Dir = workspace
	command.Env = sanitizedEnv(workspace, filepath.Dir(runtimePath))

	var stdout bytes.Buffer
	var stderr bytes.Buffer
	command.Stdout = &stdout
	command.Stderr = &stderr

	err := command.Run()
	result := CompileResult{
		OK:         err == nil,
		Stdout:     stdout.String(),
		Stderr:     stderr.String(),
		DurationMs: time.Since(started).Milliseconds(),
	}

	if compileContext.Err() == context.DeadlineExceeded {
		result.OK = false
		result.Stderr = "Compilation exceeded its time limit."
	}

	return result
}

func compileTypeScript(workspace string, started time.Time) CompileResult {
	source, err := os.ReadFile(filepath.Join(workspace, "solution.ts"))
	if err != nil {
		return CompileResult{
			OK:         false,
			Stderr:     fmt.Sprintf("Read solution: %v", err),
			DurationMs: time.Since(started).Milliseconds(),
		}
	}

	transformed := api.Transform(string(source), api.TransformOptions{
		Loader:     api.LoaderTS,
		Format:     api.FormatESModule,
		Target:     api.ES2020,
		Sourcefile: "solution.ts",
		Sourcemap:  api.SourceMapInline,
	})

	result := CompileResult{
		OK:         len(transformed.Errors) == 0,
		Stdout:     formatEsbuildMessages(transformed.Warnings),
		Stderr:     formatEsbuildMessages(transformed.Errors),
		DurationMs: time.Since(started).Milliseconds(),
	}

	if !result.OK {
		return result
	}

	if err := os.WriteFile(filepath.Join(workspace, "solution.mjs"), transformed.Code, 0o600); err != nil {
		result.OK = false
		result.Stderr = fmt.Sprintf("Write compiled solution: %v", err)
	}

	return result
}

func checkJavaScript(
	ctx context.Context,
	workspace string,
	runtimePath string,
	started time.Time,
) CompileResult {
	compileContext, cancel := context.WithTimeout(ctx, compileTimeout)
	defer cancel()

	command := exec.CommandContext(compileContext, runtimePath, "--check", "solution.mjs")
	command.Dir = workspace
	command.Env = sanitizedEnv(workspace, filepath.Dir(runtimePath))

	var stdout bytes.Buffer
	var stderr bytes.Buffer
	command.Stdout = &stdout
	command.Stderr = &stderr

	err := command.Run()
	result := CompileResult{
		OK:         err == nil,
		Stdout:     stdout.String(),
		Stderr:     stderr.String(),
		DurationMs: time.Since(started).Milliseconds(),
	}

	if compileContext.Err() == context.DeadlineExceeded {
		result.OK = false
		result.Stderr = "Compilation exceeded its time limit."
	}

	return result
}

func formatEsbuildMessages(messages []api.Message) string {
	var builder strings.Builder

	for _, message := range messages {
		if message.Location != nil {
			fmt.Fprintf(
				&builder,
				"%s:%d:%d: ",
				message.Location.File,
				message.Location.Line,
				message.Location.Column,
			)
		}
		builder.WriteString(message.Text)
		builder.WriteString("\n")

		for _, note := range message.Notes {
			fmt.Fprintf(&builder, "  note: %s\n", note.Text)
		}
	}

	return builder.String()
}
