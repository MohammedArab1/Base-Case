//go:build darwin

package judge

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestJavaSandboxDeniesNetwork(t *testing.T) {
	runner := NewRunner()
	requireRuntime(t, runner, "java")

	request := sandboxRequest(
		"attempt",
		nil,
		"int",
		`public class Solution {
    public int attempt() throws Exception {
        try (java.net.Socket socket = new java.net.Socket()) {
            socket.connect(new java.net.InetSocketAddress("1.1.1.1", 80), 1000);
        }
        return 1;
    }
}
`,
		`{}`,
		`1`,
	)
	request.Language = "java"

	result, err := runner.Run(context.Background(), request)
	if err != nil {
		t.Fatalf("run: %v", err)
	}

	requireSandboxDenial(t, result)
}

func TestJavaSandboxDeniesHomeRead(t *testing.T) {
	runner := NewRunner()
	requireRuntime(t, runner, "java")

	home, err := os.UserHomeDir()
	if err != nil {
		t.Skipf("no home directory: %v", err)
	}

	path := filepath.Join(home, fmt.Sprintf("base-case-java-sandbox-%d.txt", time.Now().UnixNano()))
	if err := os.WriteFile(path, []byte("sandbox fixture"), 0o600); err != nil {
		t.Skipf("cannot create a home fixture: %v", err)
	}
	t.Cleanup(func() { _ = os.Remove(path) })

	request := sandboxRequest(
		"read",
		[]Param{{Name: "path", Type: "string"}},
		"string",
		`public class Solution {
    public String read(String path) throws Exception {
        return java.nio.file.Files.readString(java.nio.file.Path.of(path));
    }
}
`,
		fmt.Sprintf(`{"path":%q}`, path),
		`"sandbox fixture"`,
	)
	request.Language = "java"

	result, err := runner.Run(context.Background(), request)
	if err != nil {
		t.Fatalf("run: %v", err)
	}

	requireSandboxDenial(t, result)
}

func TestJavaSandboxDeniesProcessExec(t *testing.T) {
	runner := NewRunner()
	requireRuntime(t, runner, "java")

	request := sandboxRequest(
		"spawn",
		nil,
		"int",
		`public class Solution {
    public int spawn() throws Exception {
        new ProcessBuilder("/bin/echo", "escaped").start().waitFor();
        return 1;
    }
}
`,
		`{}`,
		`1`,
	)
	request.Language = "java"

	result, err := runner.Run(context.Background(), request)
	if err != nil {
		t.Fatalf("run: %v", err)
	}

	requireSandboxDenial(t, result)
}
