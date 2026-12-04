// Command go-reference-pack builds an offline Base Case reference pack from the
// Go standard library source that ships with the local Go toolchain.
//
// Usage:
//
//	go run scripts/go-reference-pack/main.go
//	go run scripts/go-reference-pack/main.go --out build/reference-packs
//
// The generator uses only the Go standard library. It writes both an unpacked
// pack directory and a ZIP archive that can be installed through
// Reference → Documentation packs.
package main

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"go/ast"
	"go/doc"
	"go/doc/comment"
	"go/parser"
	"go/printer"
	"go/token"
	"io"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"regexp"
	"runtime"
	"sort"
	"strings"
	"time"
)

const (
	packID      = "go-stdlib"
	packName    = "Go standard library reference"
	licenseName = "BSD-3-Clause"
	attribution = "Derived from the Go standard library documentation. Copyright 2009 The Go Authors. All rights reserved."
)

var (
	referenceIDPattern = regexp.MustCompile(`^[a-z0-9]+(?:-[a-z0-9]+)*/[a-z0-9]+(?:-[a-z0-9]+)*$`)
	slugPattern        = regexp.MustCompile(`[^a-z0-9]+`)
)

type listPackage struct {
	Dir          string
	ImportPath   string
	Name         string
	Doc          string
	GoFiles      []string
	CgoFiles     []string
	TestGoFiles  []string
	XTestGoFiles []string
	Standard     bool
	Goroot       bool
	Error        *struct {
		Err string
	}
}

type referenceEntry struct {
	ID         string   `json:"id"`
	Kind       string   `json:"kind"`
	Symbol     string   `json:"symbol"`
	Title      string   `json:"title"`
	Aliases    []string `json:"aliases"`
	Summary    string   `json:"summary"`
	Body       string   `json:"body"`
	Example    string   `json:"example,omitempty"`
	Returns    string   `json:"returns,omitempty"`
	Complexity string   `json:"complexity,omitempty"`
	SeeAlso    []string `json:"seeAlso"`
}

type referenceFile struct {
	SchemaVersion int              `json:"schemaVersion"`
	Language      string           `json:"language"`
	Version       string           `json:"version"`
	License       string           `json:"license"`
	Attribution   string           `json:"attribution"`
	Entries       []referenceEntry `json:"entries"`
}

type packManifest struct {
	SchemaVersion int      `json:"schemaVersion"`
	ID            string   `json:"id"`
	Name          string   `json:"name"`
	Version       string   `json:"version"`
	License       string   `json:"license"`
	Attribution   string   `json:"attribution"`
	Files         []string `json:"files"`
}

type builder struct {
	entries  []referenceEntry
	ids      map[string]bool
	typeIDs  map[string]string
	packages map[string]string
}

type stats struct {
	packages int
	entries  int
	jsonSize int
	zipSize  int
}

func main() {
	outRoot := flag.String("out", filepath.Join("build", "reference-packs"), "output directory")
	flag.Parse()

	if err := run(*outRoot); err != nil {
		fmt.Fprintf(os.Stderr, "go-reference-pack: %v\n", err)
		os.Exit(1)
	}
}

func run(outRoot string) error {
	goVersion, err := toolchainVersion()
	if err != nil {
		return err
	}

	packages, err := listStandardPackages()
	if err != nil {
		return err
	}

	b := newBuilder()
	skipped := 0

	for _, pkg := range packages {
		if skipPackage(pkg.ImportPath) || pkg.Error != nil {
			skipped++
			continue
		}

		d, fset, err := parsePackage(pkg)
		if err != nil {
			fmt.Fprintf(os.Stderr, "skip %s: %v\n", pkg.ImportPath, err)
			skipped++
			continue
		}

		b.addPackage(pkg, d, fset)
	}

	if len(b.entries) == 0 {
		return errors.New("no reference entries were generated")
	}

	if err := b.validate(); err != nil {
		return err
	}

	version := packVersion(goVersion)
	reference := referenceFile{
		SchemaVersion: 1,
		Language:      "go",
		Version:       "Go " + goVersion,
		License:       licenseName,
		Attribution:   attribution,
		Entries:       b.entries,
	}

	manifest := packManifest{
		SchemaVersion: 1,
		ID:            packID,
		Name:          packName,
		Version:       version,
		License:       licenseName,
		Attribution:   attribution,
		Files:         []string{packID + ".json"},
	}

	packDir := filepath.Join(outRoot, packID)
	if err := os.RemoveAll(packDir); err != nil {
		return fmt.Errorf("remove previous pack: %w", err)
	}
	if err := os.MkdirAll(packDir, 0o755); err != nil {
		return fmt.Errorf("create pack directory: %w", err)
	}

	referenceJSON, err := json.Marshal(reference)
	if err != nil {
		return fmt.Errorf("encode reference file: %w", err)
	}
	manifestJSON, err := json.MarshalIndent(manifest, "", "  ")
	if err != nil {
		return fmt.Errorf("encode manifest: %w", err)
	}
	manifestJSON = append(manifestJSON, '\n')

	files := []struct {
		name string
		data []byte
	}{
		{"reference-pack.json", manifestJSON},
		{packID + ".json", referenceJSON},
		{"README.md", []byte(packReadme(goVersion))},
	}

	for _, file := range files {
		if err := os.WriteFile(filepath.Join(packDir, file.name), file.data, 0o644); err != nil {
			return fmt.Errorf("write %s: %w", file.name, err)
		}
	}

	license, err := readGoLicense()
	if err != nil {
		return err
	}
	if err := os.WriteFile(filepath.Join(packDir, "LICENSE"), license, 0o644); err != nil {
		return fmt.Errorf("write LICENSE: %w", err)
	}

	archivePath := filepath.Join(outRoot, packID+".zip")
	if err := writeZip(archivePath, packDir, []string{
		"reference-pack.json",
		packID + ".json",
		"README.md",
		"LICENSE",
	}); err != nil {
		return err
	}

	info, err := os.Stat(archivePath)
	if err != nil {
		return fmt.Errorf("stat archive: %w", err)
	}

	result := stats{
		packages: len(packages) - skipped,
		entries:  len(b.entries),
		jsonSize: len(referenceJSON),
		zipSize:  int(info.Size()),
	}

	fmt.Printf("Go %s\n", goVersion)
	fmt.Printf("Packages: %d (%d skipped)\n", result.packages, skipped)
	fmt.Printf("Entries:  %d\n", result.entries)
	fmt.Printf("JSON:     %.1f MiB\n", float64(result.jsonSize)/1024/1024)
	fmt.Printf("ZIP:      %.1f MiB\n", float64(result.zipSize)/1024/1024)
	fmt.Printf("Pack:     %s\n", archivePath)
	return nil
}

func newBuilder() *builder {
	return &builder{
		ids:      map[string]bool{},
		typeIDs:  map[string]string{},
		packages: map[string]string{},
	}
}

func (b *builder) addPackage(pkg listPackage, d *doc.Package, fset *token.FileSet) {
	id := b.uniqueID(slug(pkg.ImportPath))
	b.packages[pkg.ImportPath] = id

	title := "package " + pkg.Name
	if path.Base(pkg.ImportPath) != pkg.Name {
		title += " (" + pkg.ImportPath + ")"
	}

	summary := cleanInline(d.Synopsis(d.Doc))
	if summary == "" {
		summary = "Package " + pkg.ImportPath + " from the Go standard library."
	}

	body := codeBlock("import \""+pkg.ImportPath+"\"") + "\n\n" + markdownDoc(d, d.Doc)
	b.add(referenceEntry{
		ID:      id,
		Kind:    "syntax",
		Symbol:  pkg.ImportPath,
		Title:   title,
		Aliases: cleanList(pkg.Name, path.Base(pkg.ImportPath), pkg.ImportPath, "package "+pkg.Name),
		Summary: summary,
		Body:    body,
		Example: "import \"" + pkg.ImportPath + "\"",
		SeeAlso: []string{},
	})

	for _, t := range d.Types {
		typeID := b.addType(pkg, d, fset, id, t)

		for _, method := range t.Methods {
			if method.Level != 0 {
				continue
			}
			b.addMethod(pkg, d, fset, id, typeID, t, method)
		}
	}

	seenFuncs := map[string]bool{}
	for _, f := range d.Funcs {
		if seenFuncs[f.Name] {
			continue
		}
		seenFuncs[f.Name] = true
		b.addFunc(pkg, d, fset, id, "", f)
	}

	for _, t := range d.Types {
		typeID := b.typeIDs[typeKey(pkg.ImportPath, t.Name)]
		for _, f := range t.Funcs {
			if seenFuncs[f.Name] {
				continue
			}
			seenFuncs[f.Name] = true
			b.addFunc(pkg, d, fset, id, typeID, f)
		}
	}

	for _, value := range d.Consts {
		b.addValue(pkg, d, fset, id, value, "const")
	}
	for _, value := range d.Vars {
		b.addValue(pkg, d, fset, id, value, "var")
	}
}

func (b *builder) addType(
	pkg listPackage,
	d *doc.Package,
	fset *token.FileSet,
	packageID string,
	t *doc.Type,
) string {
	id := b.uniqueID(slug(pkg.ImportPath) + "-" + slug(t.Name))
	b.typeIDs[typeKey(pkg.ImportPath, t.Name)] = id

	symbol := pkg.Name + "." + t.Name
	summary := cleanInline(d.Synopsis(t.Doc))
	if summary == "" {
		summary = "Type " + t.Name + " in " + pkg.ImportPath + "."
	}

	body := composeBody(typeDeclaration(fset, t), markdownDoc(d, t.Doc))
	b.add(referenceEntry{
		ID:      id,
		Kind:    "type",
		Symbol:  symbol,
		Title:   symbol,
		Aliases: cleanList(t.Name, symbol, pkg.ImportPath+"."+t.Name, pkg.Name+"."+t.Name),
		Summary: summary,
		Body:    body,
		Example: exampleCode(fset, t.Examples),
		SeeAlso: []string{packageID},
	})
	return id
}

func (b *builder) addMethod(
	pkg listPackage,
	d *doc.Package,
	fset *token.FileSet,
	packageID string,
	typeID string,
	t *doc.Type,
	m *doc.Func,
) {
	symbol := pkg.Name + "." + t.Name + "." + m.Name
	summary := cleanInline(d.Synopsis(m.Doc))
	if summary == "" {
		summary = "Method " + m.Name + " on " + t.Name + " in " + pkg.ImportPath + "."
	}

	body := composeBody(funcSignature(fset, m.Decl), markdownDoc(d, m.Doc))
	b.add(referenceEntry{
		ID:      b.uniqueID(slug(pkg.ImportPath) + "-" + slug(t.Name) + "-" + slug(m.Name)),
		Kind:    "method",
		Symbol:  symbol,
		Title:   symbol,
		Aliases: cleanList(m.Name, t.Name+"."+m.Name, symbol, "(*"+t.Name+")."+m.Name, pkg.Name+"."+m.Name),
		Summary: summary,
		Body:    body,
		Example: exampleCode(fset, m.Examples),
		Returns: resultText(fset, m.Decl),
		SeeAlso: cleanRefs(packageID, typeID),
	})
}

func (b *builder) addFunc(
	pkg listPackage,
	d *doc.Package,
	fset *token.FileSet,
	packageID string,
	typeID string,
	f *doc.Func,
) {
	symbol := pkg.Name + "." + f.Name
	summary := cleanInline(d.Synopsis(f.Doc))
	if summary == "" {
		summary = "Function " + f.Name + " in " + pkg.ImportPath + "."
	}

	body := composeBody(funcSignature(fset, f.Decl), markdownDoc(d, f.Doc))
	refs := []string{packageID}
	if typeID != "" {
		refs = append(refs, typeID)
	}

	b.add(referenceEntry{
		ID:      b.uniqueID(slug(pkg.ImportPath) + "-" + slug(f.Name)),
		Kind:    "function",
		Symbol:  symbol,
		Title:   symbol,
		Aliases: cleanList(f.Name, symbol, pkg.ImportPath+"."+f.Name, pkg.Name),
		Summary: summary,
		Body:    body,
		Example: exampleCode(fset, f.Examples),
		Returns: resultText(fset, f.Decl),
		SeeAlso: cleanRefs(refs...),
	})
}

func (b *builder) addValue(
	pkg listPackage,
	d *doc.Package,
	fset *token.FileSet,
	packageID string,
	value *doc.Value,
	keyword string,
) {
	declaration := valueDeclaration(fset, value)
	docs := markdownDoc(d, value.Doc)

	for _, name := range value.Names {
		symbol := pkg.Name + "." + name
		summary := cleanInline(d.Synopsis(value.Doc))
		if summary == "" {
			label := "Constant"
			if keyword == "var" {
				label = "Variable"
			}
			summary = label + " " + name + " in " + pkg.ImportPath + "."
		}

		b.add(referenceEntry{
			ID:      b.uniqueID(slug(pkg.ImportPath) + "-" + slug(name)),
			Kind:    "syntax",
			Symbol:  symbol,
			Title:   symbol,
			Aliases: cleanList(name, symbol, pkg.ImportPath+"."+name, pkg.Name),
			Summary: summary,
			Body:    composeBody(declaration, docs),
			SeeAlso: []string{packageID},
		})
	}
}

func (b *builder) add(entry referenceEntry) {
	if entry.Aliases == nil {
		entry.Aliases = []string{}
	}
	if entry.SeeAlso == nil {
		entry.SeeAlso = []string{}
	}
	if entry.Example == "" {
		entry.Example = ""
	}
	b.entries = append(b.entries, entry)
	b.ids[entry.ID] = true
}

func (b *builder) uniqueID(base string) string {
	if base == "" {
		base = "entry"
	}

	id := packID + "/" + base
	if !b.ids[id] {
		return id
	}

	for index := 2; ; index++ {
		candidate := fmt.Sprintf("%s/%s-%d", packID, base, index)
		if !b.ids[candidate] {
			return candidate
		}
	}
}

func (b *builder) validate() error {
	issues := 0

	for index, entry := range b.entries {
		report := func(format string, args ...any) {
			fmt.Fprintf(os.Stderr, "entry %d (%s): %s\n", index, entry.ID, fmt.Sprintf(format, args...))
			issues++
		}

		if !referenceIDPattern.MatchString(entry.ID) {
			report("invalid id")
		}
		if strings.TrimSpace(entry.Kind) == "" {
			report("empty kind")
		}
		if strings.TrimSpace(entry.Symbol) == "" {
			report("empty symbol")
		}
		if strings.TrimSpace(entry.Title) == "" {
			report("empty title")
		}
		if strings.TrimSpace(entry.Summary) == "" {
			report("empty summary")
		}
		if strings.TrimSpace(entry.Body) == "" {
			report("empty body")
		}
		if len(entry.Aliases) > 20 {
			report("%d aliases", len(entry.Aliases))
		}
		if len(entry.SeeAlso) > 20 {
			report("%d seeAlso links", len(entry.SeeAlso))
		}
		for _, alias := range entry.Aliases {
			if strings.TrimSpace(alias) == "" {
				report("empty alias")
			}
		}
		for _, ref := range entry.SeeAlso {
			if !b.ids[ref] {
				report("unresolved seeAlso %q", ref)
			}
		}
	}

	if issues > 0 {
		return fmt.Errorf("%d reference validation issue(s)", issues)
	}
	return nil
}

func parsePackage(pkg listPackage) (*doc.Package, *token.FileSet, error) {
	names := append(append([]string{}, pkg.GoFiles...), pkg.CgoFiles...)
	names = append(names, pkg.TestGoFiles...)
	names = append(names, pkg.XTestGoFiles...)
	sort.Strings(names)

	if len(names) == 0 {
		return nil, nil, errors.New("package has no Go files")
	}

	fset := token.NewFileSet()
	files := make([]*ast.File, 0, len(names))

	for _, name := range names {
		file, err := parser.ParseFile(fset, filepath.Join(pkg.Dir, name), nil, parser.ParseComments)
		if err != nil {
			return nil, nil, fmt.Errorf("parse %s: %w", name, err)
		}
		files = append(files, file)
	}

	d, err := doc.NewFromFiles(fset, files, pkg.ImportPath)
	if err != nil {
		return nil, nil, fmt.Errorf("extract docs: %w", err)
	}
	return d, fset, nil
}

func listStandardPackages() ([]listPackage, error) {
	cmd := exec.Command("go", "list", "-json", "std")
	// The packaged Go runtime is a stripped toolchain without cgo. Disabling
	// cgo keeps `go list` working there and only drops cgo-specific files from
	// the generated documentation.
	cmd.Env = append(os.Environ(), "CGO_ENABLED=0")
	var stderr bytes.Buffer
	cmd.Stderr = &stderr

	output, err := cmd.Output()
	if err != nil {
		return nil, fmt.Errorf("go list std: %w: %s", err, strings.TrimSpace(stderr.String()))
	}

	decoder := json.NewDecoder(bytes.NewReader(output))
	var packages []listPackage

	for {
		var pkg listPackage
		if err := decoder.Decode(&pkg); errors.Is(err, io.EOF) {
			break
		} else if err != nil {
			return nil, fmt.Errorf("decode go list output: %w", err)
		}
		packages = append(packages, pkg)
	}

	sort.Slice(packages, func(i, j int) bool {
		return packages[i].ImportPath < packages[j].ImportPath
	})
	return packages, nil
}

func toolchainVersion() (string, error) {
	cmd := exec.Command("go", "env", "GOVERSION")
	output, err := cmd.Output()
	if err != nil {
		return "", fmt.Errorf("read Go version: %w", err)
	}

	version := strings.TrimSpace(string(output))
	version = strings.TrimPrefix(version, "devel ")
	version = strings.TrimPrefix(version, "go")
	version = strings.Fields(version)[0]
	if version == "" {
		return "", errors.New("the Go toolchain reported an empty version")
	}
	return version, nil
}

func packVersion(goVersion string) string {
	version := strings.TrimSpace(goVersion)
	version = strings.TrimPrefix(version, "devel ")
	version = strings.TrimPrefix(version, "go")
	version = strings.Fields(version)[0]

	parts := strings.Split(version, ".")
	for len(parts) < 3 {
		parts = append(parts, "0")
	}
	parts = parts[:3]

	for index, part := range parts {
		var digits strings.Builder
		for _, char := range part {
			if char < '0' || char > '9' {
				break
			}
			digits.WriteRune(char)
		}
		if digits.Len() == 0 {
			parts[index] = "0"
		} else {
			parts[index] = digits.String()
		}
	}
	return strings.Join(parts, ".")
}

func skipPackage(importPath string) bool {
	if importPath == "builtin" {
		return true
	}
	if importPath == "cmd" || strings.HasPrefix(importPath, "cmd/") {
		return true
	}
	if importPath == "internal" || strings.HasPrefix(importPath, "internal/") ||
		strings.Contains(importPath, "/internal/") {
		return true
	}
	if importPath == "vendor" || strings.HasPrefix(importPath, "vendor/") ||
		strings.Contains(importPath, "/vendor/") {
		return true
	}
	return false
}

func funcSignature(fset *token.FileSet, decl *ast.FuncDecl) string {
	if decl == nil || decl.Type == nil {
		return ""
	}

	typ := render(fset, decl.Type)
	typ = strings.TrimPrefix(typ, "func")

	if decl.Recv != nil {
		receiver := fieldListText(fset, decl.Recv)
		if receiver == "" {
			receiver = "receiver"
		}
		return "func (" + receiver + ") " + decl.Name.Name + typ
	}
	return "func " + decl.Name.Name + typ
}

func resultText(fset *token.FileSet, decl *ast.FuncDecl) string {
	if decl == nil || decl.Type == nil || decl.Type.Results == nil {
		return ""
	}

	fields := decl.Type.Results.List
	if len(fields) == 0 {
		return ""
	}

	parts := make([]string, 0, len(fields))
	for _, field := range fields {
		typ := render(fset, field.Type)
		if len(field.Names) == 0 {
			parts = append(parts, typ)
			continue
		}

		names := make([]string, 0, len(field.Names))
		for _, name := range field.Names {
			names = append(names, name.Name)
		}
		parts = append(parts, strings.Join(names, ", ")+" "+typ)
	}

	if len(parts) == 1 {
		return parts[0]
	}
	return "(" + strings.Join(parts, ", ") + ")"
}

func typeDeclaration(fset *token.FileSet, t *doc.Type) string {
	if t.Decl != nil {
		for _, spec := range t.Decl.Specs {
			typeSpec, ok := spec.(*ast.TypeSpec)
			if !ok || typeSpec.Name.Name != t.Name {
				continue
			}

			var buffer strings.Builder
			buffer.WriteString("type ")
			buffer.WriteString(typeSpec.Name.Name)

			if typeSpec.TypeParams != nil && len(typeSpec.TypeParams.List) > 0 {
				buffer.WriteString("[")
				buffer.WriteString(fieldListText(fset, typeSpec.TypeParams))
				buffer.WriteString("]")
			}

			if typeSpec.Assign.IsValid() {
				buffer.WriteString(" = ")
			} else {
				buffer.WriteString(" ")
			}

			buffer.WriteString(render(fset, typeSpec.Type))
			return buffer.String()
		}
	}

	return "type " + t.Name
}

func valueDeclaration(fset *token.FileSet, value *doc.Value) string {
	if value.Decl == nil {
		return ""
	}

	decl := *value.Decl
	decl.Doc = nil

	text := render(fset, &decl)
	if len(text) > 12_000 {
		text = text[:12_000] + "\n// …"
	}
	return text
}

func fieldListText(fset *token.FileSet, list *ast.FieldList) string {
	if list == nil {
		return ""
	}

	parts := make([]string, 0, len(list.List))
	for _, field := range list.List {
		typ := render(fset, field.Type)
		if len(field.Names) == 0 {
			parts = append(parts, typ)
			continue
		}

		names := make([]string, 0, len(field.Names))
		for _, name := range field.Names {
			names = append(names, name.Name)
		}
		parts = append(parts, strings.Join(names, ", ")+" "+typ)
	}
	return strings.Join(parts, ", ")
}

func render(fset *token.FileSet, node any) string {
	var buffer bytes.Buffer
	config := printer.Config{Mode: printer.RawFormat, Tabwidth: 8}
	if err := config.Fprint(&buffer, fset, node); err != nil {
		return ""
	}
	return buffer.String()
}

func exampleCode(fset *token.FileSet, examples []*doc.Example) string {
	candidates := make([]*doc.Example, 0, len(examples))
	for _, example := range examples {
		if example != nil && example.Code != nil {
			candidates = append(candidates, example)
		}
	}

	sort.SliceStable(candidates, func(i, j int) bool {
		leftBase := candidates[i].Suffix == ""
		rightBase := candidates[j].Suffix == ""
		if leftBase != rightBase {
			return leftBase
		}
		return candidates[i].Order < candidates[j].Order
	})

	for _, example := range candidates {
		code := strings.TrimSpace(render(fset, example.Code))
		if strings.HasPrefix(code, "{") && strings.HasSuffix(code, "}") {
			code = strings.TrimSpace(code[1 : len(code)-1])
		}
		if code == "" {
			continue
		}
		if len(code) > 4_000 {
			code = code[:4_000] + "\n// …"
		}
		return code
	}
	return ""
}

func markdownDoc(d *doc.Package, text string) string {
	text = strings.TrimSpace(text)
	if text == "" {
		return ""
	}

	// Go doc links point at pkg.go.dev or at anchors inside the official page.
	// The reference viewer cannot resolve either, so keep the link text and
	// drop the URL.
	parser := d.Parser()
	printer := d.Printer()
	printer.DocLinkURL = func(*comment.DocLink) string { return "" }

	rendered := strings.TrimSpace(string(printer.Markdown(parser.Parse(text))))
	if rendered == "" {
		return text
	}
	return rendered
}

func composeBody(code string, docs string) string {
	code = strings.TrimSpace(code)
	docs = strings.TrimSpace(docs)

	switch {
	case code != "" && docs != "":
		return codeBlock(code) + "\n\n" + docs
	case code != "":
		return codeBlock(code)
	case docs != "":
		return docs
	default:
		return "Go standard library documentation."
	}
}

func codeBlock(code string) string {
	return "```go\n" + code + "\n```"
}

func cleanInline(value string) string {
	return strings.Join(strings.Fields(value), " ")
}

func cleanList(values ...string) []string {
	seen := map[string]bool{}
	result := make([]string, 0, len(values))

	for _, value := range values {
		value = cleanInline(value)
		if value == "" || seen[strings.ToLower(value)] {
			continue
		}
		seen[strings.ToLower(value)] = true
		result = append(result, value)
		if len(result) == 20 {
			break
		}
	}
	return result
}

func cleanRefs(values ...string) []string {
	seen := map[string]bool{}
	result := make([]string, 0, len(values))

	for _, value := range values {
		if value == "" || seen[value] {
			continue
		}
		seen[value] = true
		result = append(result, value)
	}
	return result
}

func typeKey(importPath string, name string) string {
	return importPath + "\x00" + name
}

func slug(value string) string {
	value = strings.ToLower(strings.TrimSpace(value))
	value = slugPattern.ReplaceAllString(value, "-")
	value = strings.Trim(value, "-")
	if value == "" {
		return "entry"
	}
	return value
}

func readGoLicense() ([]byte, error) {
	root := runtime.GOROOT()
	candidates := []string{
		filepath.Join(root, "LICENSE"),
		filepath.Join(root, "..", "LICENSE"),
		filepath.Join(root, "..", "..", "LICENSE"),
	}

	for _, candidate := range candidates {
		data, err := os.ReadFile(candidate)
		if err == nil {
			return data, nil
		}
	}

	return []byte(goLicenseFallback), nil
}

const goLicenseFallback = `Copyright 2009 The Go Authors. All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are
met:

   * Redistributions of source code must retain the above copyright
notice, this list of conditions and the following disclaimer.
   * Redistributions in binary form must reproduce the above
copyright notice, this list of conditions and the following disclaimer
in the documentation and/or other materials provided with the
distribution.
   * Neither the name of Google Inc. nor the names of its
contributors may be used to endorse or promote products derived from
this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
"AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT
OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
`

func timeFixed() time.Time {
	return time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
}

func writeZip(archivePath string, root string, names []string) error {
	if err := os.MkdirAll(filepath.Dir(archivePath), 0o755); err != nil {
		return fmt.Errorf("create archive directory: %w", err)
	}

	file, err := os.Create(archivePath)
	if err != nil {
		return fmt.Errorf("create archive: %w", err)
	}
	defer file.Close()

	writer := zip.NewWriter(file)
	modified := timeFixed()

	for _, name := range names {
		data, err := os.ReadFile(filepath.Join(root, name))
		if err != nil {
			writer.Close()
			return fmt.Errorf("read %s for archive: %w", name, err)
		}

		header := &zip.FileHeader{
			Name:     name,
			Method:   zip.Deflate,
			Modified: modified,
		}
		header.SetMode(0o644)

		entry, err := writer.CreateHeader(header)
		if err != nil {
			writer.Close()
			return fmt.Errorf("add %s to archive: %w", name, err)
		}
		if _, err := entry.Write(data); err != nil {
			writer.Close()
			return fmt.Errorf("write %s to archive: %w", name, err)
		}
	}

	if err := writer.Close(); err != nil {
		return fmt.Errorf("finish archive: %w", err)
	}
	return nil
}

func packReadme(goVersion string) string {
	return fmt.Sprintf(`# %s

Generated from the Go %s standard library source by
`+"`scripts/go-reference-pack/main.go`"+`.

The entries are derived from the official Go documentation comments and are
distributed under the Go project's BSD-3-Clause license. See LICENSE.

Install this pack in Base Case from **Reference → Documentation packs** by
hosting the ZIP at an HTTP(S) URL and pasting that URL into the installer.
`, packName, goVersion)
}
