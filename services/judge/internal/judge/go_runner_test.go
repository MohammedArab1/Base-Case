package judge

import (
	"context"
	"encoding/json"
	"os/exec"
	"testing"
	"time"
)

func goRequest(
	code string,
	signature Signature,
	input string,
	expected string,
	checker Checker,
) RunRequest {
	return RunRequest{
		ProblemID: "test/go",
		Language:  "go",
		Code:      code,
		Mode:      "sample",
		Signature: signature,
		Limits: Limits{
			TimeMs:   3000,
			MemoryMb: 256,
		},
		Checker: checker,
		Tests: []Test{
			{
				Index:    0,
				IsSample: true,
				Input:    json.RawMessage(input),
				Expected: json.RawMessage(expected),
			},
		},
	}
}

func requireGoRuntime(t *testing.T, runner *Runner) {
	t.Helper()
	if runner.GoPath == "" || exec.Command(runner.GoPath, "version").Run() != nil {
		t.Skip("go is not available")
	}
}

func TestGoPairSumAccepted(t *testing.T) {
	runner := NewRunner()
	requireGoRuntime(t, runner)

	request := goRequest(
		`package main

type Solution struct{}

func (s *Solution) pairSum(nums []int, target int) []int {
	seen := map[int]int{}
	for index, value := range nums {
		if first, ok := seen[target-value]; ok {
			return []int{first, index}
		}
		seen[value] = index
	}
	return []int{}
}
`,
		Signature{
			Kind:      "function",
			ClassName: "Solution",
			Method:    "pairSum",
			Params: []Param{
				{Name: "nums", Type: "int[]"},
				{Name: "target", Type: "int"},
			},
			Returns: "int[]",
			Mutates: []string{},
		},
		`{"nums":[2,7,11,15],"target":9}`,
		`[0,1]`,
		Checker{Kind: "exact"},
	)

	result, err := runner.Run(context.Background(), request)
	if err != nil {
		t.Fatalf("run: %v", err)
	}
	if result.Status != StatusAccepted {
		t.Fatalf("expected accepted, got %s failure=%+v compile=%+v", result.Status, result.FirstFailure, result.Compile)
	}
}

func TestGoAllTypes(t *testing.T) {
	runner := NewRunner()
	requireGoRuntime(t, runner)

	signature := Signature{
		Kind:      "function",
		ClassName: "Solution",
		Method:    "allTypes",
		Params: []Param{
			{Name: "a", Type: "int"},
			{Name: "b", Type: "long"},
			{Name: "c", Type: "double"},
			{Name: "d", Type: "boolean"},
			{Name: "e", Type: "string"},
			{Name: "f", Type: "char"},
			{Name: "g", Type: "int[]"},
			{Name: "h", Type: "long[]"},
			{Name: "i", Type: "double[]"},
			{Name: "j", Type: "boolean[]"},
			{Name: "k", Type: "string[]"},
			{Name: "l", Type: "int[][]"},
			{Name: "m", Type: "string[][]"},
			{Name: "n", Type: "ListNode"},
			{Name: "t", Type: "TreeNode"},
		},
		Returns: "string",
		Mutates: []string{},
	}

	code := `package main

import "strconv"

type Solution struct{}

func (s *Solution) allTypes(
	a int,
	b int64,
	c float64,
	d bool,
	e string,
	f rune,
	g []int,
	h []int64,
	i []float64,
	j []bool,
	k []string,
	l [][]int,
	m [][]string,
	n *ListNode,
	t *TreeNode,
) string {
	return strconv.Itoa(a) + "|" + strconv.FormatInt(b, 10) + "|" +
		strconv.FormatFloat(c, 'g', -1, 64) + "|" +
		strconv.FormatBool(d) + "|" + e + "|" + string(f) + "|" +
		strconv.Itoa(len(g)) + "|" + strconv.Itoa(len(h)) + "|" +
		strconv.Itoa(len(i)) + "|" + strconv.FormatBool(j[0]) + "|" +
		strconv.Itoa(len(k)) + "|" + strconv.Itoa(len(l)) + "|" +
		strconv.Itoa(len(m)) + "|" + strconv.Itoa(n.Val) + "|" +
		strconv.Itoa(t.Val)
}
`

	request := goRequest(
		code,
		signature,
		`{"a":7,"b":9000000000,"c":2.5,"d":true,"e":"héllo","f":"Z","g":[1,2],"h":[3,4],"i":[1.5,2.5],"j":[true,false],"k":["a","b"],"l":[[1,2],[3]],"m":[["x"],["y","z"]],"n":[5,6],"t":[1,2,3]}`,
		`"7|9000000000|2.5|true|héllo|Z|2|2|2|true|2|2|2|5|1"`,
		Checker{Kind: "exact"},
	)

	result, err := runner.Run(context.Background(), request)
	if err != nil {
		t.Fatalf("run: %v", err)
	}
	if result.Status != StatusAccepted {
		t.Fatalf("expected accepted, got %s failure=%+v compile=%+v", result.Status, result.FirstFailure, result.Compile)
	}
}

func TestGoCharAndMatrixReturn(t *testing.T) {
	runner := NewRunner()
	requireGoRuntime(t, runner)

	charResult, err := runner.Run(
		context.Background(),
		goRequest(
			`package main

type Solution struct{}

func (s *Solution) pick(text string) rune {
	return []rune(text)[0]
}
`,
			Signature{
				Kind:      "function",
				ClassName: "Solution",
				Method:    "pick",
				Params:    []Param{{Name: "text", Type: "string"}},
				Returns:   "char",
				Mutates:   []string{},
			},
			`{"text":"Z"}`,
			`"Z"`,
			Checker{Kind: "exact"},
		),
	)
	if err != nil {
		t.Fatalf("char run: %v", err)
	}
	if charResult.Status != StatusAccepted {
		t.Fatalf("expected char accepted, got %s failure=%+v", charResult.Status, charResult.FirstFailure)
	}

	matrixResult, err := runner.Run(
		context.Background(),
		goRequest(
			`package main

import "strconv"

type Solution struct{}

func (s *Solution) rows(grid [][]int) [][]string {
	return [][]string{{strconv.Itoa(grid[0][0])}, {"ok"}}
}
`,
			Signature{
				Kind:      "function",
				ClassName: "Solution",
				Method:    "rows",
				Params:    []Param{{Name: "grid", Type: "int[][]"}},
				Returns:   "string[][]",
				Mutates:   []string{},
			},
			`{"grid":[[7,8],[9]]}`,
			`[["7"],["ok"]]`,
			Checker{Kind: "exact"},
		),
	)
	if err != nil {
		t.Fatalf("matrix run: %v", err)
	}
	if matrixResult.Status != StatusAccepted {
		t.Fatalf("expected matrix accepted, got %s failure=%+v", matrixResult.Status, matrixResult.FirstFailure)
	}
}

func TestGoMutatesArray(t *testing.T) {
	runner := NewRunner()
	requireGoRuntime(t, runner)

	signature := Signature{
		Kind:      "function",
		ClassName: "Solution",
		Method:    "reverse",
		Params:    []Param{{Name: "nums", Type: "int[]"}},
		Returns:   "void",
		Mutates:   []string{"nums"},
	}

	code := `package main

type Solution struct{}

func (s *Solution) reverse(nums []int) {
	for left, right := 0, len(nums)-1; left < right; left, right = left+1, right-1 {
		nums[left], nums[right] = nums[right], nums[left]
	}
}
`

	result, err := runner.Run(
		context.Background(),
		goRequest(
			code,
			signature,
			`{"nums":[1,2,3]}`,
			`{"returnValue":null,"mutated":{"nums":[3,2,1]}}`,
			Checker{Kind: "exact"},
		),
	)
	if err != nil {
		t.Fatalf("run: %v", err)
	}
	if result.Status != StatusAccepted {
		t.Fatalf("expected accepted, got %s failure=%+v compile=%+v", result.Status, result.FirstFailure, result.Compile)
	}
}

func TestGoListNodeAndTree(t *testing.T) {
	runner := NewRunner()
	requireGoRuntime(t, runner)

	listCode := `package main

type Solution struct{}

func (s *Solution) reverseList(head *ListNode) *ListNode {
	var previous *ListNode
	for head != nil {
		next := head.Next
		head.Next = previous
		previous = head
		head = next
	}
	return previous
}
`
	listResult, err := runner.Run(
		context.Background(),
		goRequest(
			listCode,
			Signature{
				Kind:      "function",
				ClassName: "Solution",
				Method:    "reverseList",
				Params:    []Param{{Name: "head", Type: "ListNode"}},
				Returns:   "ListNode",
				Mutates:   []string{},
			},
			`{"head":[1,2,3]}`,
			`[3,2,1]`,
			Checker{Kind: "exact"},
		),
	)
	if err != nil {
		t.Fatalf("list run: %v", err)
	}
	if listResult.Status != StatusAccepted {
		t.Fatalf("expected list accepted, got %s failure=%+v compile=%+v", listResult.Status, listResult.FirstFailure, listResult.Compile)
	}

	treeCode := `package main

type Solution struct{}

func (s *Solution) invertTree(root *TreeNode) *TreeNode {
	if root == nil {
		return nil
	}
	root.Left, root.Right = s.invertTree(root.Right), s.invertTree(root.Left)
	return root
}
`
	treeResult, err := runner.Run(
		context.Background(),
		goRequest(
			treeCode,
			Signature{
				Kind:      "function",
				ClassName: "Solution",
				Method:    "invertTree",
				Params:    []Param{{Name: "root", Type: "TreeNode"}},
				Returns:   "TreeNode",
				Mutates:   []string{},
			},
			`{"root":[4,2,7,1,3,6,9]}`,
			`[4,7,2,9,6,3,1]`,
			Checker{Kind: "exact"},
		),
	)
	if err != nil {
		t.Fatalf("tree run: %v", err)
	}
	if treeResult.Status != StatusAccepted {
		t.Fatalf("expected tree accepted, got %s failure=%+v compile=%+v", treeResult.Status, treeResult.FirstFailure, treeResult.Compile)
	}
}

func TestGoCompileError(t *testing.T) {
	runner := NewRunner()
	requireGoRuntime(t, runner)

	request := goRequest(
		`package main

type Solution struct{}

func (s *Solution) pairSum(nums []int, target int) []int {
	return []int{0, 1
}
`,
		Signature{
			Kind:      "function",
			ClassName: "Solution",
			Method:    "pairSum",
			Params: []Param{
				{Name: "nums", Type: "int[]"},
				{Name: "target", Type: "int"},
			},
			Returns: "int[]",
			Mutates: []string{},
		},
		`{"nums":[2,7],"target":9}`,
		`[0,1]`,
		Checker{Kind: "exact"},
	)

	result, err := runner.Run(context.Background(), request)
	if err != nil {
		t.Fatalf("run: %v", err)
	}
	if result.Status != StatusCompileError {
		t.Fatalf("expected compile_error, got %s failure=%+v", result.Status, result.FirstFailure)
	}
	if result.Compile.OK || result.Compile.Stderr == "" {
		t.Fatalf("expected go build output, got %+v", result.Compile)
	}
}

func TestGoRuntimeErrorLine(t *testing.T) {
	runner := NewRunner()
	requireGoRuntime(t, runner)

	request := goRequest(
		`package main

type Solution struct{}

func (s *Solution) pairSum(nums []int, target int) []int {
	first := nums[len(nums)+2]
	return []int{first, 0}
}
`,
		Signature{
			Kind:      "function",
			ClassName: "Solution",
			Method:    "pairSum",
			Params: []Param{
				{Name: "nums", Type: "int[]"},
				{Name: "target", Type: "int"},
			},
			Returns: "int[]",
			Mutates: []string{},
		},
		`{"nums":[2,7],"target":9}`,
		`[0,1]`,
		Checker{Kind: "exact"},
	)

	result, err := runner.Run(context.Background(), request)
	if err != nil {
		t.Fatalf("run: %v", err)
	}
	if result.Status != StatusRuntimeError {
		t.Fatalf("expected runtime_error, got %s failure=%+v", result.Status, result.FirstFailure)
	}
	if result.FirstFailure == nil || result.FirstFailure.Error == nil {
		t.Fatalf("expected a harness error, got %+v", result.FirstFailure)
	}
	if result.FirstFailure.Error.UserLine != 6 {
		t.Fatalf("expected failure on line 6, got %d (%+v)", result.FirstFailure.Error.UserLine, result.FirstFailure.Error)
	}
}

func TestGoOutputLimitExceeded(t *testing.T) {
	runner := NewRunner()
	runner.OutputLimitBytes = 4096
	requireGoRuntime(t, runner)

	request := goRequest(
		`package main

import (
	"fmt"
	"strings"
)

type Solution struct{}

func (s *Solution) run() int {
	for {
		fmt.Println(strings.Repeat("x", 1024))
	}
}
`,
		Signature{
			Kind:      "function",
			ClassName: "Solution",
			Method:    "run",
			Params:    []Param{},
			Returns:   "int",
			Mutates:   []string{},
		},
		`{}`,
		`1`,
		Checker{Kind: "exact"},
	)
	request.Limits.TimeMs = 5000

	result, err := runner.Run(context.Background(), request)
	if err != nil {
		t.Fatalf("run: %v", err)
	}
	if result.Status != StatusOutputLimitExceeded {
		t.Fatalf("expected output_limit_exceeded, got %s failure=%+v", result.Status, result.FirstFailure)
	}
}

func TestGoTimeLimitExceeded(t *testing.T) {
	runner := NewRunner()
	requireGoRuntime(t, runner)

	request := goRequest(
		`package main

type Solution struct{}

func (s *Solution) run() int {
	for {
	}
}
`,
		Signature{
			Kind:      "function",
			ClassName: "Solution",
			Method:    "run",
			Params:    []Param{},
			Returns:   "int",
			Mutates:   []string{},
		},
		`{}`,
		`1`,
		Checker{Kind: "exact"},
	)
	request.Limits.TimeMs = 100

	started := time.Now()
	result, err := runner.Run(context.Background(), request)
	if err != nil {
		t.Fatalf("run: %v", err)
	}
	if result.Status != StatusTimeLimitExceeded {
		t.Fatalf("expected time_limit_exceeded, got %s failure=%+v", result.Status, result.FirstFailure)
	}
	if elapsed := time.Since(started); elapsed > 5*time.Second {
		t.Fatalf("Go time limit took too long: %s", elapsed)
	}
}

func TestGoMemoryLimitExceeded(t *testing.T) {
	runner := NewRunner()
	requireGoRuntime(t, runner)

	request := goRequest(
		`package main

type Solution struct{}

func (s *Solution) run() int {
	chunks := [][]byte{}
	for {
		chunks = append(chunks, make([]byte, 2*1024*1024))
	}
}
`,
		Signature{
			Kind:      "function",
			ClassName: "Solution",
			Method:    "run",
			Params:    []Param{},
			Returns:   "int",
			Mutates:   []string{},
		},
		`{}`,
		`1`,
		Checker{Kind: "exact"},
	)
	request.Limits.MemoryMb = 32
	request.Limits.TimeMs = 5000

	result, err := runner.Run(context.Background(), request)
	if err != nil {
		t.Fatalf("run: %v", err)
	}
	if result.Status != StatusMemoryLimitExceeded {
		t.Fatalf("expected memory_limit_exceeded, got %s peak=%d failure=%+v", result.Status, result.Runtime.PeakMemoryBytes, result.FirstFailure)
	}
}

func TestGoRunCancellation(t *testing.T) {
	runner := NewRunner()
	requireGoRuntime(t, runner)

	request := goRequest(
		`package main

type Solution struct{}

func (s *Solution) run() int {
	for {
	}
}
`,
		Signature{
			Kind:      "function",
			ClassName: "Solution",
			Method:    "run",
			Params:    []Param{},
			Returns:   "int",
			Mutates:   []string{},
		},
		`{}`,
		`1`,
		Checker{Kind: "exact"},
	)
	request.Limits.TimeMs = 10_000

	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	var result RunResult
	var runErr error

	go func() {
		result, runErr = runner.Run(ctx, request)
		close(done)
	}()

	time.Sleep(500 * time.Millisecond)
	cancel()
	<-done

	if runErr != nil {
		t.Fatalf("run: %v", runErr)
	}
	if result.Status != StatusCancelled {
		t.Fatalf("expected cancelled, got %s failure=%+v", result.Status, result.FirstFailure)
	}
}
