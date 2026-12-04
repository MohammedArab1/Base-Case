package judge

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"
)

// runtimeProbeTimeout leaves room for a cold JVM start on Windows, where
// antivirus scanning and tool-cache validation can take several seconds.
const runtimeProbeTimeout = 10 * time.Second

// Runner owns language discovery and per-run workspace execution. Runtime
// bundling is a later decision; BASE_CASE_PYTHON and BASE_CASE_NODE can point
// at pinned runtimes when they are packaged with the app.
type Runner struct {
	PythonPath       string
	PythonSource     string
	NodePath         string
	NodeSource       string
	JavaPath         string
	JavaSource       string
	JavacPath        string
	JavacSource      string
	GoPath           string
	GoSource         string
	GoCache          string
	TempRoot         string
	OutputLimitBytes int
	Sandbox          bool
}

type RuntimeInfo struct {
	Name      string `json:"name"`
	Path      string `json:"path"`
	Source    string `json:"source,omitempty"`
	Version   string `json:"version"`
	Available bool   `json:"available"`
	Error     string `json:"error,omitempty"`
}

func NewRunner() *Runner {
	runtimeRoot := bundledRuntimeRoot()

	pythonPath := os.Getenv("BASE_CASE_PYTHON")
	pythonSource := "env"
	if pythonPath == "" {
		pythonPath = bundledPython(runtimeRoot)
		pythonSource = "bundled"
	}
	if pythonPath == "" {
		if runtime.GOOS == "windows" {
			// The Windows Store "python3" alias is often a stub that never runs
			// Python. Probe candidates and keep the first one that executes.
			pythonPath = firstWorkingRuntime("python", "python3")
		} else {
			pythonPath = firstWorkingRuntime("python3", "python")
		}
		pythonSource = "system"
	}

	nodePath := os.Getenv("BASE_CASE_NODE")
	nodeSource := "env"
	if nodePath == "" {
		nodePath = bundledNode(runtimeRoot)
		nodeSource = "bundled"
	}
	if nodePath == "" {
		nodePath = firstWorkingRuntime("node")
		nodeSource = "system"
	}

	javaPath := os.Getenv("BASE_CASE_JAVA")
	javaSource := "env"
	if javaPath == "" {
		javaPath = bundledJava(runtimeRoot)
		javaSource = "bundled"
	}
	if javaPath == "" {
		javaPath = firstWorkingRuntime("java")
		javaSource = "system"
	}

	javacPath := os.Getenv("BASE_CASE_JAVAC")
	javacSource := "env"
	if javacPath == "" && javaPath != "" {
		javacPath = siblingJavac(javaPath)
		javacSource = javaSource
	}
	if javacPath == "" {
		javacPath = bundledJavac(runtimeRoot)
		javacSource = "bundled"
	}
	if javacPath == "" {
		javacPath = firstWorkingRuntime(javacExecutableName())
		javacSource = "system"
	}

	goPath := os.Getenv("BASE_CASE_GO")
	goSource := "env"
	if goPath == "" {
		goPath = bundledGo(runtimeRoot)
		goSource = "bundled"
	}
	if goPath == "" {
		goPath = firstWorkingRuntime("go")
		goSource = "system"
	}
	goCache := resolveGoCache()

	return &Runner{
		PythonPath:       pythonPath,
		PythonSource:     pythonSource,
		NodePath:         nodePath,
		NodeSource:       nodeSource,
		JavaPath:         javaPath,
		JavaSource:       javaSource,
		JavacPath:        javacPath,
		JavacSource:      javacSource,
		GoPath:           goPath,
		GoSource:         goSource,
		GoCache:          goCache,
		TempRoot:         os.Getenv("BASE_CASE_JUDGE_TMP"),
		OutputLimitBytes: 1024 * 1024,
		Sandbox:          true,
	}
}

// bundledRuntimeRoot finds the runtime directory next to the judge binary. In
// the packaged app the judge lives in Resources/judge and the runtimes in
// Resources/runtimes; in development they are build/judge and build/runtime.
func bundledRuntimeRoot() string {
	if root := os.Getenv("BASE_CASE_RUNTIME_ROOT"); root != "" {
		return root
	}

	executable, err := os.Executable()
	if err != nil {
		return ""
	}

	directory := filepath.Dir(executable)
	candidates := []string{
		filepath.Join(directory, "runtimes"),
		filepath.Join(directory, "runtime"),
		filepath.Join(directory, "..", "runtimes"),
		filepath.Join(directory, "..", "runtime"),
	}

	for _, candidate := range candidates {
		if info, err := os.Stat(candidate); err == nil && info.IsDir() {
			return candidate
		}
	}

	return ""
}

func bundledPython(root string) string {
	if root == "" {
		return ""
	}

	return firstExistingFile(
		filepath.Join(root, "python", "bin", "python3"),
		filepath.Join(root, "python", "bin", "python"),
		filepath.Join(root, "python", "python.exe"),
	)
}

func bundledNode(root string) string {
	if root == "" {
		return ""
	}

	return firstExistingFile(
		filepath.Join(root, "node", "bin", "node"),
		filepath.Join(root, "node", "node.exe"),
	)
}

func bundledJava(root string) string {
	if root == "" {
		return ""
	}

	return firstExistingFile(
		filepath.Join(root, "java", "bin", "java"),
		filepath.Join(root, "java", "bin", "java.exe"),
	)
}

func bundledJavac(root string) string {
	if root == "" {
		return ""
	}

	return firstExistingFile(
		filepath.Join(root, "java", "bin", "javac"),
		filepath.Join(root, "java", "bin", "javac.exe"),
	)
}

func bundledGo(root string) string {
	if root == "" {
		return ""
	}

	return firstExistingFile(
		filepath.Join(root, "go", "bin", "go"),
		filepath.Join(root, "go", "bin", "go.exe"),
	)
}

func resolveGoCache() string {
	candidates := []string{}

	if configured := os.Getenv("BASE_CASE_GO_CACHE"); configured != "" {
		candidates = append(candidates, configured)
	}
	candidates = append(candidates, filepath.Join(os.TempDir(), "base-case-go-cache"))

	for _, candidate := range candidates {
		if err := os.MkdirAll(candidate, 0o700); err == nil {
			return candidate
		}
	}
	return ""
}

func siblingJavac(javaPath string) string {
	candidate := filepath.Join(filepath.Dir(javaPath), javacExecutableName())
	if info, err := os.Stat(candidate); err == nil && !info.IsDir() {
		return candidate
	}
	return ""
}

func javacExecutableName() string {
	if runtime.GOOS == "windows" {
		return "javac.exe"
	}
	return "javac"
}

func firstExistingFile(paths ...string) string {
	for _, path := range paths {
		if info, err := os.Stat(path); err == nil && !info.IsDir() {
			return path
		}
	}

	return ""
}

// firstWorkingRuntime returns the first candidate that both resolves on PATH
// and runs. If none run, it returns the first resolved path so Doctor can show
// why the runtime is unusable instead of reporting it as missing.
func firstWorkingRuntime(names ...string) string {
	fallback := ""

	for _, name := range names {
		path, err := exec.LookPath(name)
		if err != nil {
			continue
		}

		if fallback == "" {
			fallback = path
		}

		if runtimeRuns(path) {
			return path
		}
	}

	return fallback
}

func runtimeRuns(path string) bool {
	ctx, cancel := context.WithTimeout(context.Background(), runtimeProbeTimeout)
	defer cancel()

	return exec.CommandContext(ctx, path, "--version").Run() == nil
}

func (r *Runner) runtimeFor(language string) (string, error) {
	switch language {
	case "python":
		if r.PythonPath == "" {
			return "", ErrRuntimeMissing
		}
		return r.PythonPath, nil
	case "typescript", "javascript":
		if r.NodePath == "" {
			return "", ErrRuntimeMissing
		}
		return r.NodePath, nil
	case "java":
		if r.JavaPath == "" {
			return "", ErrRuntimeMissing
		}
		return r.JavaPath, nil
	case "go":
		if r.GoPath == "" {
			return "", ErrRuntimeMissing
		}
		return r.GoPath, nil
	default:
		return "", ErrInvalidRequest
	}
}

func (r *Runner) outputLimit() int {
	if r.OutputLimitBytes <= 0 {
		return 1024 * 1024
	}
	return r.OutputLimitBytes
}

// Doctor reports the resolved runtimes, including whether each came from an
// env override, a bundled pack, or the host system.
func (r *Runner) Doctor(ctx context.Context) map[string]RuntimeInfo {
	return map[string]RuntimeInfo{
		"python": r.runtimeInfo(ctx, "python", r.PythonPath, r.PythonSource, "-B", "--version"),
		"node":   r.runtimeInfo(ctx, "node", r.NodePath, r.NodeSource, "--version"),
		"java":   r.runtimeInfo(ctx, "java", r.JavaPath, r.JavaSource, "-version"),
		"javac":  r.runtimeInfo(ctx, "javac", r.JavacPath, r.JavacSource, "-version"),
		"go":     r.runtimeInfo(ctx, "go", r.GoPath, r.GoSource, "version"),
	}
}

func (r *Runner) runtimeInfo(
	ctx context.Context,
	name string,
	path string,
	source string,
	args ...string,
) RuntimeInfo {
	info := RuntimeInfo{Name: name, Path: path, Source: source}

	if path == "" {
		info.Error = "not found"
		return info
	}

	versionCtx, cancel := context.WithTimeout(ctx, runtimeProbeTimeout)
	defer cancel()

	output, err := exec.CommandContext(versionCtx, path, args...).CombinedOutput()
	if err != nil {
		info.Error = err.Error()
		if details := firstLine(strings.TrimSpace(string(output))); details != "" {
			info.Error += ": " + details
		}
		return info
	}

	info.Available = true
	info.Version = firstLine(strings.TrimSpace(string(output)))
	return info
}

func firstLine(value string) string {
	if index := strings.IndexByte(value, '\n'); index >= 0 {
		return strings.TrimSpace(value[:index])
	}
	return value
}
