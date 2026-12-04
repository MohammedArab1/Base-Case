package judge

import (
	"context"
	"os"
	"path/filepath"
	"runtime"
	"testing"
)

func TestRuntimeInfoUnavailableWhenProbeFails(t *testing.T) {
	runner := &Runner{}
	missing := filepath.Join(t.TempDir(), "missing-runtime")

	info := runner.runtimeInfo(context.Background(), "python", missing, "system", "--version")

	if info.Available {
		t.Fatal("expected an unavailable runtime when the probe fails")
	}
	if info.Error == "" {
		t.Fatal("expected the probe error to be reported")
	}
}

func TestRuntimeInfoUnavailableWhenPathIsEmpty(t *testing.T) {
	runner := &Runner{}

	info := runner.runtimeInfo(context.Background(), "node", "", "system", "--version")

	if info.Available {
		t.Fatal("expected an unavailable runtime when no path was resolved")
	}
	if info.Error != "not found" {
		t.Fatalf("expected not found, got %q", info.Error)
	}
}

func TestBundledRuntimePaths(t *testing.T) {
	root := t.TempDir()

	pythonBinary := filepath.Join(root, "python", "python.exe")
	nodeBinary := filepath.Join(root, "node", "node.exe")
	javaBinary := filepath.Join(root, "java", "bin", "java.exe")
	javacBinary := filepath.Join(root, "java", "bin", "javac.exe")
	goBinary := filepath.Join(root, "go", "bin", "go.exe")
	if runtime.GOOS != "windows" {
		pythonBinary = filepath.Join(root, "python", "bin", "python3")
		nodeBinary = filepath.Join(root, "node", "bin", "node")
		javaBinary = filepath.Join(root, "java", "bin", "java")
		javacBinary = filepath.Join(root, "java", "bin", "javac")
		goBinary = filepath.Join(root, "go", "bin", "go")
	}

	for _, path := range []string{pythonBinary, nodeBinary, javaBinary, javacBinary, goBinary} {
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatalf("mkdir: %v", err)
		}
		if err := os.WriteFile(path, []byte(""), 0o755); err != nil {
			t.Fatalf("write: %v", err)
		}
	}

	if got := bundledPython(root); got != pythonBinary {
		t.Fatalf("expected %s, got %s", pythonBinary, got)
	}
	if got := bundledNode(root); got != nodeBinary {
		t.Fatalf("expected %s, got %s", nodeBinary, got)
	}
	if got := bundledJava(root); got != javaBinary {
		t.Fatalf("expected %s, got %s", javaBinary, got)
	}
	if got := bundledJavac(root); got != javacBinary {
		t.Fatalf("expected %s, got %s", javacBinary, got)
	}
	if got := bundledGo(root); got != goBinary {
		t.Fatalf("expected %s, got %s", goBinary, got)
	}
}

func TestNewRunnerPrefersBundledRuntimes(t *testing.T) {
	root := t.TempDir()

	pythonBinary := filepath.Join(root, "python", "python.exe")
	nodeBinary := filepath.Join(root, "node", "node.exe")
	javaBinary := filepath.Join(root, "java", "bin", "java.exe")
	javacBinary := filepath.Join(root, "java", "bin", "javac.exe")
	goBinary := filepath.Join(root, "go", "bin", "go.exe")
	if runtime.GOOS != "windows" {
		pythonBinary = filepath.Join(root, "python", "bin", "python3")
		nodeBinary = filepath.Join(root, "node", "bin", "node")
		javaBinary = filepath.Join(root, "java", "bin", "java")
		javacBinary = filepath.Join(root, "java", "bin", "javac")
		goBinary = filepath.Join(root, "go", "bin", "go")
	}

	for _, path := range []string{pythonBinary, nodeBinary, javaBinary, javacBinary, goBinary} {
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatalf("mkdir: %v", err)
		}
		if err := os.WriteFile(path, []byte(""), 0o755); err != nil {
			t.Fatalf("write: %v", err)
		}
	}

	t.Setenv("BASE_CASE_RUNTIME_ROOT", root)
	t.Setenv("BASE_CASE_PYTHON", "")
	t.Setenv("BASE_CASE_NODE", "")
	t.Setenv("BASE_CASE_JAVA", "")
	t.Setenv("BASE_CASE_JAVAC", "")
	t.Setenv("BASE_CASE_GO", "")

	runner := NewRunner()

	if runner.PythonPath != pythonBinary || runner.PythonSource != "bundled" {
		t.Fatalf("unexpected python runtime: %s (%s)", runner.PythonPath, runner.PythonSource)
	}
	if runner.NodePath != nodeBinary || runner.NodeSource != "bundled" {
		t.Fatalf("unexpected node runtime: %s (%s)", runner.NodePath, runner.NodeSource)
	}
	if runner.JavaPath != javaBinary || runner.JavaSource != "bundled" {
		t.Fatalf("unexpected java runtime: %s (%s)", runner.JavaPath, runner.JavaSource)
	}
	if runner.JavacPath != javacBinary || runner.JavacSource != "bundled" {
		t.Fatalf("unexpected javac runtime: %s (%s)", runner.JavacPath, runner.JavacSource)
	}
	if runner.GoPath != goBinary || runner.GoSource != "bundled" {
		t.Fatalf("unexpected go runtime: %s (%s)", runner.GoPath, runner.GoSource)
	}
}
