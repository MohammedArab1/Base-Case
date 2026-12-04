# ADR-0014: Raise the installer budget to 500 MB

- Status: Accepted
- Date: 2026-12-03
- Deciders: Maintainer
- Supersedes: The 350 MB installer budget in ADR-0010
- Related: ADR-0010 (runtime bundling), ADR-0013 (Java), ADR-0015 (Go)

## Context

The original 350 MB budget was set when Python and Node were the only bundled
languages. Java added a jlink runtime; Go adds a full compiler and standard
library toolchain. Both are legitimate parts of the practice experience, and
the project owner raised the ceiling to 500 MB rather than making language
support depend on how much of the installer happens to be left.

The Java work already demonstrated why stripping matters: a full JDK was too
large, while a jlink image is about 45–48 MB extracted. Go is similar: the full
GOROOT is about 270 MB extracted, but a stripped toolchain is about 157 MB
extracted and roughly 46 MB compressed.

## Decision

The installer budget is **500 MB**. Runtime packs should still be stripped or
linked to remove test data, compiler source, docs, and unused tools. The jlink
and stripped-Go strategies remain required; the larger budget is headroom, not a
license to ship unoptimized toolchains.

## Consequences

Positive:

- Go can be a first-class bundled language without compromising the other
  runtimes.
- Future language packs have room to grow.
- The installer can absorb platform-specific differences in compression.

Negative:

- Download and install footprint increase.
- Each runtime still needs license, checksum, update, and repair maintenance.
- Release measurements and the performance budget must be updated together.
