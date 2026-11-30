# Performance measurements — Phase 9

Last measured: 2026-11-30
Build: unsigned macOS arm64/x64 release bundle, bundled Python 3.12.15, Node
24.22.0, and a jlink Temurin 25 runtime, `pnpm package:mac`.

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
| Cold start to first shell       | < 4000 | 695 ms warm; 4252 ms first launch | Pass warm; first launch needs OS scan |
| Coding library ready            | < 750  | 339 ms                            | Pass                                  |
| Problem open to editor ready    | < 250  | 43 ms                             | Pass                                  |
| Design scenario to canvas ready | < 1500 | 421 ms                            | Pass                                  |
| Judge sample run (5 tests)      | < 2000 | 495 ms                            | Pass                                  |
| Idle memory, whole process tree | < 600  | 292.2 MB                          | Pass                                  |
| Working memory after canvas     | < 900  | 381.6 MB                          | Pass                                  |
| macOS DMG (arm64)               | < 350  | 284.1 MB                          | Pass                                  |
| macOS ZIP (arm64)               | < 350  | 284.2 MB                          | Pass                                  |
| macOS DMG (x64)                 | < 350  | 293.5 MB                          | Pass                                  |
| macOS ZIP (x64)                 | < 350  | 293.6 MB                          | Pass                                  |
| App bundle on disk (arm64)      | —      | 757.6 MB                          | —                                     |

The idle figure includes Electron helpers and the spawned judge sidecar. The
working figure is sampled four seconds after the design canvas finishes
loading. Results vary with the machine, OS build, and whether the app has been
recently launched; record the machine and date when comparing releases.

## Notes

- The judge sidecar is spawned lazily, so bundling Python, Node, and Java does
  not affect cold start.
- The Temurin JDK is a jlink image containing `java.base`, `jdk.compiler`, and
  `jdk.unsupported`. It adds about 68 MB to the app bundle and about 32–41 MB to
  the compressed installer. Both macOS artifacts remain below the 350 MB budget.
- The first launch after packaging included a one-time macOS validation scan and
  took 4252 ms; the next launch took 695 ms. Re-check first-launch behavior on
  clean machines before changing the cold-start budget.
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
