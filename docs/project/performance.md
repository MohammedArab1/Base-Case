# Performance measurements — Phase 9

Last measured: 2026-12-04
Build: unsigned macOS arm64/x64 release bundle, bundled Python 3.12.15, Node
24.22.0, a jlink Temurin 25 runtime, and a stripped Go 1.27.4 toolchain,
`pnpm package:mac`.

Run:

```sh
CSC_IDENTITY_AUTO_DISCOVERY=false pnpm package:mac
node scripts/measure-packaged.mjs
```

The script launches the packaged app with a fresh profile, completes
onboarding, loads the coding library, opens Pair Sum, runs the sample suite
through the real judge, opens the design workspace and Excalidraw canvas, and
samples the process tree. It never contacts the network.

## Budgets and results

| Measurement                     | Budget | Result                            | Status                                |
| ------------------------------- | ------ | --------------------------------- | ------------------------------------- |
| Cold start to first shell       | < 4000 | 728 ms warm; 7865 ms first launch | Pass warm; first launch needs OS scan |
| Coding library ready            | < 750  | 325 ms                            | Pass                                  |
| Problem open to editor ready    | < 250  | 43 ms                             | Pass                                  |
| Design scenario to canvas ready | < 1500 | 405 ms                            | Pass                                  |
| Judge sample run (5 tests)      | < 2000 | 510 ms                            | Pass                                  |
| Idle memory, whole process tree | < 600  | 287.6 MB                          | Pass                                  |
| Working memory after canvas     | < 900  | 379.4 MB                          | Pass                                  |
| macOS DMG (arm64)               | < 500  | 329.9 MB                          | Pass                                  |
| macOS ZIP (arm64)               | < 500  | 334.1 MB                          | Pass                                  |
| macOS DMG (x64)                 | < 500  | 341.8 MB                          | Pass                                  |
| macOS ZIP (x64)                 | < 500  | 346.1 MB                          | Pass                                  |
| App bundle on disk (arm64)      | —      | 931.1 MB                          | —                                     |

The idle figure includes Electron helpers and the spawned judge sidecar. The
working figure is sampled four seconds after the design canvas finishes
loading. Results vary with the machine, OS build, and whether the app has been
recently launched; record the machine and date when comparing releases.

## Notes

- The judge sidecar is spawned lazily, so bundling Python, Node, and Java does
  not affect cold start.
- The Temurin JDK is a jlink image containing `java.base`, `jdk.compiler`, and
  `jdk.unsupported`. Go is the official 1.27.4 toolchain with compiler source,
  tests, docs, and unused tools stripped. Together they add about 235 MB to the
  app bundle and about 78–90 MB to the compressed installer over the pre-language
  baseline. Both macOS artifacts remain below the 500 MB budget.
- The first launch after packaging included a one-time macOS validation scan and
  took 7865 ms; the next launch took 728 ms. Re-check first-launch behavior on
  clean machines before changing the cold-start budget.
- A cold Go build of a small harness takes about 2–3 seconds with an empty
  `GOCACHE`; subsequent builds are cached. Go binaries start in milliseconds.
- First judge runs include runtime warm-up; subsequent tests are much faster.
- Excalidraw is the largest renderer chunk (~1.6 MB) and dominates design open
  time. It is loaded only when the design workspace opens.
- App size stayed under budget after adding the second macOS architecture and
  the expanded content set (measured at 25 + 8). The current set is
  81 + 8 + 60 lessons, so remeasure before tightening the budget. Splitting or
  pruning Excalidraw/Mermaid chunks is the main future optimization if the
  budget tightens.
- Windows numbers are recorded by the manual installer workflow (B2); CI does
  not run packaged performance measurements.

## What is not measured here

- Long sessions with thousands of attempts or notes.
- A 100,000-element judge submission (covered by judge conformance tests, not
  this end-to-end script).
- GPU-heavy canvas scenes or very large Excalidraw files.
- High-DPI and multi-monitor window rendering.

These should be sampled during the private beta (B10) on real user hardware.
