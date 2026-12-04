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

func TestGoSandboxDeniesNetwork(t *testing.T) {
	runner := NewRunner()
	requireGoRuntime(t, runner)

	request := sandboxRequest(
		"attempt",
		nil,
		"int",
		`package main

import (
	"net"
	"time"
)

type Solution struct{}

func (s *Solution) attempt() int {
	connection, err := net.DialTimeout("tcp", "1.1.1.1:80", time.Second)
	if err != nil {
		panic(err)
	}
	connection.Close()
	return 1
}
`,
		`{}`,
		`1`,
	)
	request.Language = "go"

	result, err := runner.Run(context.Background(), request)
	if err != nil {
		t.Fatalf("run: %v", err)
	}

	requireSandboxDenial(t, result)
}

func TestGoSandboxDeniesHomeRead(t *testing.T) {
	runner := NewRunner()
	requireGoRuntime(t, runner)

	home, err := os.UserHomeDir()
	if err != nil {
		t.Skipf("no home directory: %v", err)
	}

	path := filepath.Join(home, fmt.Sprintf("base-case-go-sandbox-%d.txt", time.Now().UnixNano()))
	if err := os.WriteFile(path, []byte("sandbox fixture"), 0o600); err != nil {
		t.Skipf("cannot create a home fixture: %v", err)
	}
	t.Cleanup(func() { _ = os.Remove(path) })

	request := sandboxRequest(
		"read",
		[]Param{{Name: "path", Type: "string"}},
		"string",
		`package main

import "os"

type Solution struct{}

func (s *Solution) read(path string) string {
	data, err := os.ReadFile(path)
	if err != nil {
		panic(err)
	}
	return string(data)
}
`,
		fmt.Sprintf(`{"path":%q}`, path),
		`"sandbox fixture"`,
	)
	request.Language = "go"

	result, err := runner.Run(context.Background(), request)
	if err != nil {
		t.Fatalf("run: %v", err)
	}

	requireSandboxDenial(t, result)
}

func TestGoSandboxDeniesProcessExec(t *testing.T) {
	runner := NewRunner()
	requireGoRuntime(t, runner)

	request := sandboxRequest(
		"spawn",
		nil,
		"int",
		`package main

import "os/exec"

type Solution struct{}

func (s *Solution) spawn() int {
	if err := exec.Command("/bin/echo", "escaped").Run(); err != nil {
		panic(err)
	}
	return 1
}
`,
		`{}`,
		`1`,
	)
	request.Language = "go"

	result, err := runner.Run(context.Background(), request)
	if err != nil {
		t.Fatalf("run: %v", err)
	}

	requireSandboxDenial(t, result)
}
