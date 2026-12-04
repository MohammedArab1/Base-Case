# Offline reference library

This directory contains the curated offline reference shown in the app. It is
not official documentation. Entries are original summaries, examples, and
interview-focused notes written for Base Case.

## Files

One JSON file per language:

- `python.json`
- `typescript.json`
- `java.json`
- `go.json`

Each file is validated at app startup and indexed into SQLite FTS5. The version
field should match the bundled runtime where possible.

## Entry shape

```json
{
  "id": "python/dict-get",
  "kind": "method",
  "symbol": "dict.get",
  "title": "dict.get(key, default)",
  "aliases": ["dictionary lookup", "default value"],
  "summary": "Read a dictionary value without raising when the key is absent.",
  "body": "Markdown explanation with code fences.",
  "example": "counts.get(word, 0) + 1",
  "returns": "The stored value or the default.",
  "complexity": "Expected O(1).",
  "seeAlso": ["python/defaultdict", "python/counter"]
}
```

`kind` is one of `syntax`, `function`, `method`, `type`, `recipe`, or `error`.
Search covers the title, symbol, aliases, and body. Put the words a learner
would actually type into `aliases` and the summary.

## Content rules

- Keep entries short and task-focused.
- Prefer original wording and examples.
- Never paste copyrighted documentation wholesale.
- Link related entries with `seeAlso`.
- Use fenced code blocks for snippets inside `body`; use `example` for the
  primary copyable snippet.
- The files are licensed CC BY-SA 4.0 under `CONTENT_LICENSE`.

## Optional documentation packs

You can distribute additional reference entries as a ZIP that contains a
`reference-pack.json` at its root:

```json
{
  "schemaVersion": 1,
  "id": "python-extended",
  "name": "Python extended reference",
  "version": "1.0.0",
  "license": "CC-BY-SA-4.0",
  "attribution": "Original reference material by the Base Case contributors.",
  "files": ["python-extended.json"]
}
```

Each file in `files` must use the reference-file schema above. Pack IDs must be
unique. In the app, open **Reference → Documentation packs**, paste a trusted
HTTP(S) ZIP URL, and choose **Install from URL**. The pack is validated locally,
stored in the user data folder, and remains available offline. Remove it from the
same panel.

For a complete Go standard-library pack generated from the local toolchain, see
[`docs/authoring/reference-packs.md`](../../docs/authoring/reference-packs.md).
