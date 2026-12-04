# ADR-0015: Add Go as a judge language

- Status: Accepted
- Date: 2026-12-03
- Deciders: Maintainer
- Related: ADR-0014 (installer budget), ADR-0002 (Go judge sidecar)

## Context

Go is a natural next language for coding-interview practice and the repository's
judge is already written in Go. The judge being implemented in Go does not
provide user-code compilation, so a Go SDK must be bundled. The existing
function signatures map cleanly to a generated `Solution` struct and method.

Go has no class system, but the content model only uses a class name and a
method name. A struct with a method preserves that contract. Go's standard
library also provides JSON, so the Java Gson dependency is not needed.

## Decision

Bundle a stripped Go 1.27 toolchain and compile user code once per run with
`go build`; run the resulting binary once per test. The judge:

- generates `solution.go`, `harness.go`, `judge_types.go`, and a temporary
  `gopath`;
- maps the content signature to a `Solution` struct and generated method;
- writes the result envelope to `result.json` so user stdout remains normal
  program output and the judge's output cap still applies;
- recovers panics and maps the first `solution.go` stack frame to a line number;
- sets `GO111MODULE=off`, `GOTOOLCHAIN=local`, `GOPROXY=off`, `GOSUMDB=off`,
  `CGO_ENABLED=0`, and a persistent `GOCACHE`;
- applies the existing process, memory, time, and output limits;
- treats the workspace binary as the Seatbelt execution root so the compiled
  program can run without granting access to the Go toolchain at runtime.

## Consequences

Positive:

- Users can practice in Go, and existing content needs no signature rewrite.
- Go binaries start quickly and need no JVM-style memory allowance.
- Standard-library-only imports keep the judge deterministic and offline.

Negative:

- The Go toolchain adds about 157 MB extracted and roughly 46 MB compressed.
  Packaged 0.3.0 sizes are 329.8 MB (arm64 DMG) and 341.8 MB (x64 DMG), with
  the app bundle at 931.1 MB.
- The first build can take a few seconds while the standard library is cached.
- Only the bundled standard library is available; external modules are blocked.
- The compiler process needs its own timeout, process-group cleanup, and cache
  lifecycle.

## Follow-up

- Measure packaged installer size on macOS x64 and Windows.
- Warm and persist `GOCACHE` across app launches.
- Add Go reference solutions selectively; starters are generated for all
  function-style problems.
