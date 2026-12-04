# ADR-0013: Add Java as a judge language

- Status: Accepted
- Date: 2026-11-30
- Deciders: Maintainer
- Supersedes: —
- Related: ADR-0010 (runtime bundling), ADR-0002 (Go judge sidecar)

## Context

Python and TypeScript cover the initial interview practice use cases, but Java
is the first post-MVP language in `PLAN.md` and is common in large-company
interviews. The judge already separates language discovery, compilation,
harness generation, execution, and result comparison, so Java can be added
without changing the protocol or content model.

Java introduces two costs that Python and Node do not:

- The runtime needs both a JVM and a compiler (`javac`) to compile user code
  once per run.
- A fresh JVM has more startup and non-heap memory overhead than Python or Node.

The installer budget is now 500 MB (raised in ADR-0014). The pre-Java macOS
package was about 252 MB.

## Decision

Ship a pinned Eclipse Temurin 25 runtime built at fetch time with `jlink`. The
image contains `java.base`, `jdk.compiler`, and `jdk.unsupported`, so it includes
both `java` and `javac` at about 45–48 MB extracted. The fetch script downloads
the host JDK and the target platform's JMODs, then runs the host `jlink` with the
target modules; this also supports cross-architecture packaging (x64 and Windows
images from an arm64 Mac). The judge invokes `javac` once per run, then starts
one fresh JVM per test using `classes/` and a bundled Gson JAR. The Java harness
uses reflection so user compile errors point at the user's class and
method-signature mistakes become clear runtime errors. User stdout and stderr are
teed to the process stderr so existing output limits still apply.

Java-specific execution controls:

- `-Xmx` is derived from the content memory limit with non-heap headroom.
- The OS memory limit gets a fixed 64 MB JVM allowance.
- `-XX:+UseSerialGC`, `-XX:ActiveProcessorCount=1`, `-XX:-UsePerfData`.
- A 3x time multiplier is applied when content has no explicit Java multiplier.
- `-proc:none` disables annotation processing during compilation.
- `-g` keeps line numbers for stack-trace mapping.

The JVM runs inside the existing macOS Seatbelt profile and Windows Job Object.
Java's `SecurityManager` is not used; it is disabled in modern JDKs and was never
the security boundary.

## Consequences

Positive:

- Users can solve and submit the same function-style problems in Java.
- Existing problems need no content rewrite: starters are generated from the
  signature, and Java reference solutions are optional.
- The judge protocol and checkers stay unchanged.
- macOS Seatbelt compatibility and JVM startup were verified in a spike.
- The jlink image keeps the installer well under the 500 MB budget and supports
  cross-architecture packaging without running target binaries.

Negative:

- Installer and app-bundle size grow. The measured macOS arm64 package is
  284.1 MB DMG / 284.2 MB ZIP, and the x64 package is 293.5 MB DMG / 293.6 MB
  ZIP, both under the 500 MB budget. The Java runtime adds about 68 MB to the app
  bundle and about 32–41 MB to the compressed installer.
- The first launch after packaging included a one-time macOS validation scan and
  took 4252 ms; subsequent launches took about 695 ms. Re-check this on clean
  machines.
- The JDK needs security updates and license/notice maintenance.
- JVM memory and startup overhead require conservative limits.
- The jlink image adds nested binaries to package signing and verification.

## Alternatives considered

- **System JDK only:** small installer, but violates zero-setup and version
  determinism.
- **Download Java on first use:** smaller installer, but breaks the offline-first
  promise for the first Java run.
- **JRE plus Eclipse ECJ:** avoids shipping a compiler, but adds a compiler
  dependency and licensing complexity.
- **Full or stripped JDK:** simpler to fetch, but added 207 MB to the app bundle
  and pushed the x64 installer within about 18 MB of the budget.
- **jlink image:** chosen; the remaining cost is the host JDK and target JMODs
  download during packaging.

## Follow-up

- Measure the Windows installer size before release.
- Re-check first-launch cold start on clean machines.
- Extend Windows verification to Java memory-limit and process-tree behavior.
