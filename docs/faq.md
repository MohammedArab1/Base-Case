# FAQ

## Is an account or network connection required?

No. Base Case has no account system and no cloud backend. Coding practice, the
judge, system design, review scheduling, and content search work offline. Only a
configured cloud AI provider needs a network connection.

## Why does macOS or Windows warn about the app?

The alpha builds are unsigned. macOS Gatekeeper and Windows SmartScreen warn
about any unsigned app. Follow the per-app steps in `install.md`. Do not disable
Gatekeeper or SmartScreen globally.

## Do I need Python, Node, Java, or Go installed?

No. Release installers bundle pinned Python 3.12, Node 24, Temurin 25, and Go
1.27 runtimes (including `javac` and the Go toolchain). Settings → Diagnostics
reports whether each runtime is `bundled`, `system`, or unavailable.
Development builds may fall back to the host system.

## The judge says a runtime is missing. What now?

Open **Settings → Diagnostics → Run self-test**. If the judge or a runtime fails,
reinstall the current build. For a development checkout, run
`corepack pnpm judge:build` and `corepack pnpm runtimes:fetch`, then restart the
app.

## Why did my correct-looking solution fail a hidden test?

Hidden tests are ordinary inputs and expected outputs; they are not a security
boundary. Common causes are an empty input, a single element, duplicates, a
negative number, or an in-place signature that returns the wrong value. Read the
first failing case, then compare your output with the expected output. If you
believe the test itself is wrong, open a content issue and include the problem
slug, the input, your output, and the expected output.

## Are sample runs counted as attempts?

No. Sample runs are for iteration. A submission creates an attempt, and the
first submission creates a review card. Review-mode runs never auto-grade.

## How does the review schedule work?

Review cards use FSRS. The first submission creates a card; later submissions
update it. You can grade a due card from the Review view. Daily limits for
reviews and new cards are in Settings.

## Can I use the app for system design without a drawing tablet?

Yes. The canvas works with a mouse or trackpad. Notes are optional and
supplementary; a design attempt needs at least one canvas element, but the
canvas can be simple and the notes can carry the details that are hard to draw.

## Do the lessons need AI or a network connection?

No. The 60 lessons, their diagrams, complexity tables, self-check answers, and
linked exercises are bundled and work offline. Completing a lesson only writes a
local progress row. AI clarification is an optional extra when a provider is
configured.

## Is the AI tutor required?

No. AI is off by default and every core feature works without it. When enabled,
the app shows a context preview before anything leaves the machine. Pre-authored
hints, explanations, and the offline lesson library are the primary learning
path; the AI panel is labeled Experimental. Lesson clarification is one of the
per-feature toggles and never replaces the written lesson.

## Which providers work?

The mock provider works offline. The OpenAI-compatible provider works with
OpenAI, local servers such as Ollama, and other compatible endpoints. API keys
are stored with the operating system's secure storage and are never exposed to
the renderer or included in exports. In Settings, **Load models** calls the
provider's `GET /models` endpoint and offers the results as suggestions; you can
still type a model ID manually when the endpoint is unavailable.

Some gateways also require routing headers. Settings → AI provider → **Custom
headers (JSON)** accepts a JSON object sent with every request. OpenCode
endpoints are handled automatically: the app sends a stable
`x-opencode-session` per conversation and a real `User-Agent`, so there is
nothing to hardcode. A manually supplied `x-opencode-session` is ignored for
OpenCode endpoints; custom headers remain available for other gateways.

Header values are stored locally in plain text, are not exported, and are only
sent to the configured provider.

## Where is my data, and how do I move it?

Data lives in the platform application-data folder shown in Settings → Data and
environment. **Export data** writes a JSON file with attempts, drafts, notes,
review cards, mistake tags, and settings. API keys and custom provider headers
are excluded. Import merges the file into the current profile.

## Where are the logs?

Logs are local files in the app data folder. Open **Settings → Data and
environment → Open logs folder**, or read `logs/app.log` under the path shown
there. AI failures are recorded as `provider.test_failed`,
`provider.http_error`, or `ai.request_failed` with the provider's redacted
response detail. See `troubleshooting.md` for a 401/403 checklist.

## Can I use my own content?

Yes. Content packs can be imported as a ZIP or folder from Settings. Imported
packs are validated, shown with an **Unverified** badge, and can be removed
without deleting attempts. The folder/ZIP structure and a complete example pack
are documented in `authoring/pack-import.md`; the example lives at
`scripts/fixtures/packs/smoke-fixture/`.

## Does the app collect telemetry?

No. There is no telemetry, analytics, crash upload, or account system. Logs and
backups stay on the machine. The diagnostics report is generated locally and is
only shared if you copy it yourself.

## Why is Linux not supported?

The initial release targets macOS and Windows. Linux is explicitly out of scope
for the alpha; see `known-limitations.md`.

## How do I report a security issue?

Follow `SECURITY.md`. Do not open a public issue for sandbox escapes, key
exposure, data loss, or path traversal.
