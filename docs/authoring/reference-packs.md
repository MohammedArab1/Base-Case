# Reference packs

Reference packs extend the bundled offline reference. They are optional ZIP
archives installed from **Reference → Documentation packs** by pasting an
HTTP(S) URL.

## Archive layout

The ZIP root must contain `reference-pack.json`; a single wrapper directory is
also accepted.

```text
reference-pack.json
python-extra.json
java-extra.json
```

## Manifest

```json
{
  "schemaVersion": 1,
  "id": "python-extended",
  "name": "Python extended reference",
  "version": "1.0.0",
  "license": "CC-BY-SA-4.0",
  "attribution": "Original reference material by the Base Case contributors.",
  "files": ["python-extra.json"]
}
```

Every file in `files` uses the same reference-file schema as the bundled
`content/reference/*.json` files. See `content/reference/README.md`.

## Install behavior

- The archive is limited to 100 MB and 200 MB expanded, using the same ZIP
  protections as content packs.
- The manifest and every reference file are validated before installation.
- Packs live under the app's user-data folder and are indexed into FTS5.
- Removing a pack removes only its files; the bundled reference remains.
- Packs are user-supplied. Base Case validates structure, not claims, examples,
  or licensing. Only install packs you trust.

## Generating the Go standard-library pack

`scripts/go-reference-pack/main.go` builds a pack from the Go source installed
on the machine. It enumerates `go list std`, skips internal, vendor, and command
packages, and extracts package, type, function, method, constant, and variable
documentation with `go/doc`.

```sh
pnpm reference:go-pack
```

The command writes both an unpacked pack and a ZIP:

```text
build/reference-packs/go-stdlib/
├─ reference-pack.json
├─ go-stdlib.json
├─ README.md
└─ LICENSE
build/reference-packs/go-stdlib.zip
```

The pack version and reference version come from the Go toolchain on `PATH`.
To build from a specific toolchain, put its `bin` directory first:

```sh
PATH="$PWD/build/runtime/go/bin:$PATH" pnpm reference:go-pack
```

The Go 1.27.4 toolchain produces 8,751 entries. The JSON is about 26 MiB
uncompressed and the ZIP is about 1.1 MiB. The generator disables cgo while
enumerating packages, so it also works with the stripped Go runtime bundled
with Base Case. The pack uses the Go project's BSD-3-Clause license, includes
the Go `LICENSE`, and attributes the material to the Go authors. It is not an
official Go distribution and is not endorsed by the Go project.

## Hosting a pack

Packs can be served from any static HTTP(S) host. For a local test:

```sh
python3 -m http.server 8000 --directory build/reference-packs
```

Then install this URL from **Reference → Documentation packs**:

```text
http://localhost:8000/go-stdlib.zip
```

Only install packs you trust. Base Case validates the archive structure and
schema, but it does not review documentation claims, examples, or licensing.
