package main

import (
	"go/doc"
	"go/parser"
	"go/token"
	"strings"
	"testing"
)

func TestPackVersion(t *testing.T) {
	cases := map[string]string{
		"go1.27.2":          "1.27.2",
		"1.27.2":            "1.27.2",
		"go1.27":            "1.27.0",
		"devel go1.28-abc":  "1.28.0",
		"go1.28.0-rc1":      "1.28.0",
		"go1.27.2+auto":     "1.27.2",
		"go1.27.2-20260101": "1.27.2",
	}

	for input, expected := range cases {
		if actual := packVersion(input); actual != expected {
			t.Errorf("packVersion(%q) = %q, want %q", input, actual, expected)
		}
	}
}

func TestSlug(t *testing.T) {
	cases := map[string]string{
		"encoding/json":         "encoding-json",
		"math/rand/v2":          "math-rand-v2",
		"(*bytes.Buffer).Write": "bytes-buffer-write",
		"  Container/Heap  ":    "container-heap",
		"already-slugged":       "already-slugged",
	}

	for input, expected := range cases {
		if actual := slug(input); actual != expected {
			t.Errorf("slug(%q) = %q, want %q", input, actual, expected)
		}
	}
}

func TestSkipPackage(t *testing.T) {
	for _, importPath := range []string{
		"builtin",
		"cmd/go",
		"internal/abi",
		"crypto/internal/fips140",
		"vendor/golang.org/x/net/http2",
	} {
		if !skipPackage(importPath) {
			t.Errorf("skipPackage(%q) = false, want true", importPath)
		}
	}

	for _, importPath := range []string{
		"encoding/json",
		"encoding/json/v2",
		"container/heap",
		"math/rand/v2",
		"unsafe",
	} {
		if skipPackage(importPath) {
			t.Errorf("skipPackage(%q) = true, want false", importPath)
		}
	}
}

func TestExampleCode(t *testing.T) {
	fset := token.NewFileSet()
	file, err := parser.ParseFile(
		fset,
		"example_test.go",
		`package example

import "fmt"

func ExampleGreeting() {
	fmt.Println("hello")
}`,
		parser.ParseComments,
	)
	if err != nil {
		t.Fatal(err)
	}

	code := exampleCode(fset, doc.Examples(file))
	if !strings.Contains(code, `fmt.Println("hello")`) {
		t.Fatalf("exampleCode did not include the example body: %q", code)
	}
	if strings.HasPrefix(code, "{") || strings.HasSuffix(code, "}") {
		t.Fatalf("exampleCode kept the block braces: %q", code)
	}
}

func TestComposeBody(t *testing.T) {
	body := composeBody("func Example()", "Documentation.")
	if !strings.Contains(body, "```go\nfunc Example()\n```") {
		t.Fatalf("composeBody did not include the code fence: %q", body)
	}
	if !strings.Contains(body, "Documentation.") {
		t.Fatalf("composeBody did not include the docs: %q", body)
	}

	if body := composeBody("", ""); body == "" {
		t.Fatal("composeBody returned an empty fallback body")
	}
}
