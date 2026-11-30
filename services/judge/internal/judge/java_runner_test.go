package judge

import (
	"context"
	"encoding/json"
	"testing"
	"time"
)

func javaRequest(
	code string,
	signature Signature,
	input string,
	expected string,
	checker Checker,
) RunRequest {
	return RunRequest{
		ProblemID: "test/java",
		Language:  "java",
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

func TestJavaAllTypes(t *testing.T) {
	runner := NewRunner()
	requireRuntime(t, runner, "java")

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

	code := `public class Solution {
    public String allTypes(
        int a,
        long b,
        double c,
        boolean d,
        String e,
        char f,
        int[] g,
        long[] h,
        double[] i,
        boolean[] j,
        String[] k,
        int[][] l,
        String[][] m,
        ListNode n,
        TreeNode t
    ) {
        return a + "|" + b + "|" + c + "|" + d + "|" + e + "|" + f + "|"
            + g.length + "|" + h.length + "|" + i.length + "|" + j[0] + "|"
            + k.length + "|" + l.length + "|" + m.length + "|"
            + n.val + "|" + t.val;
    }
}`

	request := javaRequest(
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
		t.Fatalf("expected accepted, got %s failure=%+v", result.Status, result.FirstFailure)
	}
}

func TestJavaCharReturn(t *testing.T) {
	runner := NewRunner()
	requireRuntime(t, runner, "java")

	signature := Signature{
		Kind:      "function",
		ClassName: "Solution",
		Method:    "pick",
		Params:    []Param{{Name: "text", Type: "string"}},
		Returns:   "char",
		Mutates:   []string{},
	}
	code := `public class Solution {
    public char pick(String text) {
        return text.charAt(0);
    }
}`

	result, err := runner.Run(
		context.Background(),
		javaRequest(code, signature, `{"text":"Z"}`, `"Z"`, Checker{Kind: "exact"}),
	)
	if err != nil {
		t.Fatalf("run: %v", err)
	}
	if result.Status != StatusAccepted {
		t.Fatalf("expected accepted, got %s failure=%+v", result.Status, result.FirstFailure)
	}
}

func TestJavaMatrixReturn(t *testing.T) {
	runner := NewRunner()
	requireRuntime(t, runner, "java")

	signature := Signature{
		Kind:      "function",
		ClassName: "Solution",
		Method:    "rows",
		Params:    []Param{{Name: "grid", Type: "int[][]"}},
		Returns:   "string[][]",
		Mutates:   []string{},
	}
	code := `public class Solution {
    public String[][] rows(int[][] grid) {
        return new String[][] { { String.valueOf(grid[0][0]) }, { "ok" } };
    }
}`

	result, err := runner.Run(
		context.Background(),
		javaRequest(code, signature, `{"grid":[[7,8],[9]]}`, `[["7"],["ok"]]`, Checker{Kind: "exact"}),
	)
	if err != nil {
		t.Fatalf("run: %v", err)
	}
	if result.Status != StatusAccepted {
		t.Fatalf("expected accepted, got %s failure=%+v", result.Status, result.FirstFailure)
	}
}

func TestJavaMutatesArray(t *testing.T) {
	runner := NewRunner()
	requireRuntime(t, runner, "java")

	signature := Signature{
		Kind:      "function",
		ClassName: "Solution",
		Method:    "reverse",
		Params:    []Param{{Name: "nums", Type: "int[]"}},
		Returns:   "void",
		Mutates:   []string{"nums"},
	}

	code := `public class Solution {
    public void reverse(int[] nums) {
        for (int left = 0, right = nums.length - 1; left < right; left++, right--) {
            int value = nums[left];
            nums[left] = nums[right];
            nums[right] = value;
        }
    }
}`

	result, err := runner.Run(
		context.Background(),
		javaRequest(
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
		t.Fatalf("expected accepted, got %s failure=%+v", result.Status, result.FirstFailure)
	}
}

func TestJavaListNodeAndTree(t *testing.T) {
	runner := NewRunner()
	requireRuntime(t, runner, "java")

	listSignature := Signature{
		Kind:      "function",
		ClassName: "Solution",
		Method:    "reverseList",
		Params:    []Param{{Name: "head", Type: "ListNode"}},
		Returns:   "ListNode",
		Mutates:   []string{},
	}
	listCode := `public class Solution {
    public ListNode reverseList(ListNode head) {
        ListNode previous = null;
        while (head != null) {
            ListNode next = head.next;
            head.next = previous;
            previous = head;
            head = next;
        }
        return previous;
    }
}`

	listResult, err := runner.Run(
		context.Background(),
		javaRequest(
			listCode,
			listSignature,
			`{"head":[1,2,3]}`,
			`[3,2,1]`,
			Checker{Kind: "exact"},
		),
	)
	if err != nil {
		t.Fatalf("list run: %v", err)
	}
	if listResult.Status != StatusAccepted {
		t.Fatalf("expected list accepted, got %s failure=%+v", listResult.Status, listResult.FirstFailure)
	}

	treeSignature := Signature{
		Kind:      "function",
		ClassName: "Solution",
		Method:    "invertTree",
		Params:    []Param{{Name: "root", Type: "TreeNode"}},
		Returns:   "TreeNode",
		Mutates:   []string{},
	}
	treeCode := `public class Solution {
    public TreeNode invertTree(TreeNode root) {
        if (root == null) {
            return null;
        }
        TreeNode left = invertTree(root.left);
        TreeNode right = invertTree(root.right);
        root.left = right;
        root.right = left;
        return root;
    }
}`

	treeResult, err := runner.Run(
		context.Background(),
		javaRequest(
			treeCode,
			treeSignature,
			`{"root":[4,2,7,1,3,6,9]}`,
			`[4,7,2,9,6,3,1]`,
			Checker{Kind: "exact"},
		),
	)
	if err != nil {
		t.Fatalf("tree run: %v", err)
	}
	if treeResult.Status != StatusAccepted {
		t.Fatalf("expected tree accepted, got %s failure=%+v", treeResult.Status, treeResult.FirstFailure)
	}
}

func TestJavaOutputLimitExceeded(t *testing.T) {
	runner := NewRunner()
	runner.OutputLimitBytes = 4096
	requireRuntime(t, runner, "java")

	signature := Signature{
		Kind:      "function",
		ClassName: "Solution",
		Method:    "run",
		Params:    []Param{},
		Returns:   "int",
		Mutates:   []string{},
	}
	code := `public class Solution {
    public int run() {
        while (true) {
            System.out.println("x".repeat(1024));
        }
    }
}`

	request := javaRequest(code, signature, `{}`, `1`, Checker{Kind: "exact"})
	request.Limits.TimeMs = 5000

	result, err := runner.Run(context.Background(), request)
	if err != nil {
		t.Fatalf("run: %v", err)
	}
	if result.Status != StatusOutputLimitExceeded {
		t.Fatalf("expected output_limit_exceeded, got %s failure=%+v", result.Status, result.FirstFailure)
	}
}

func TestJavaMemoryLimitExceeded(t *testing.T) {
	runner := NewRunner()
	requireRuntime(t, runner, "java")

	signature := Signature{
		Kind:      "function",
		ClassName: "Solution",
		Method:    "run",
		Params:    []Param{},
		Returns:   "int",
		Mutates:   []string{},
	}
	code := `public class Solution {
    public int run() {
        java.util.List<int[]> chunks = new java.util.ArrayList<>();
        while (true) {
            chunks.add(new int[2_000_000]);
        }
    }
}`

	request := javaRequest(code, signature, `{}`, `1`, Checker{Kind: "exact"})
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

func TestJavaRunCancellation(t *testing.T) {
	runner := NewRunner()
	requireRuntime(t, runner, "java")

	signature := Signature{
		Kind:      "function",
		ClassName: "Solution",
		Method:    "run",
		Params:    []Param{},
		Returns:   "int",
		Mutates:   []string{},
	}
	code := `public class Solution {
    public int run() {
        while (true) {
            Thread.onSpinWait();
        }
    }
}`

	request := javaRequest(code, signature, `{}`, `1`, Checker{Kind: "exact"})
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

func TestJavaTimeLimitExceeded(t *testing.T) {
	runner := NewRunner()
	requireRuntime(t, runner, "java")

	signature := Signature{
		Kind:      "function",
		ClassName: "Solution",
		Method:    "run",
		Params:    []Param{},
		Returns:   "int",
		Mutates:   []string{},
	}
	code := `public class Solution {
    public int run() {
        while (true) {
            Thread.onSpinWait();
        }
    }
}`

	request := javaRequest(code, signature, `{}`, `1`, Checker{Kind: "exact"})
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
		t.Fatalf("Java time limit took too long: %s", elapsed)
	}
}
