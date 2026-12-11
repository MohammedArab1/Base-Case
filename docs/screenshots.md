# Screenshots

Captured automatically from the Playwright suite with
`BASE_CASE_PLAYWRIGHT_SCREENSHOTS="$PWD/docs/assets/screenshots" pnpm smoke:playwright`.
The screenshots use a fresh local profile and the mock AI provider; no real
account, network service, or personal data is involved.

> These images predate the Learn library. They remain representative of the
> coding, design, review, and AI flows, but the sidebar now also includes
> **Learn**. Regenerate after the next UI capture pass.

## Coding workspace

The inspector can sit beside the statement and editor on wide windows, or stack
below them on narrower ones.

![Coding workspace with the inspector inline](assets/screenshots/inspector-inline.png)

![Coding workspace at a narrower window](assets/screenshots/inspector-stacked.png)

## AI assistance

The AI panel previews the exact context before sending anything. The
explain-back check evaluates the learner's own explanation, and mistake tags
stay unchecked until the learner confirms them.

![Explain-back verdict in the AI panel](assets/screenshots/ai-explain-back.png)

![Suggested mistake tags with confirmation checkboxes](assets/screenshots/ai-mistake-tags.png)

![Applied mistake tags in the attempt history](assets/screenshots/ai-hint.png)

## Expanded content

A linked-list problem from the 75-problem Grind 75 collection, solved in TypeScript.

![Reverse Chain in the coding workspace](assets/screenshots/linked-list.png)

## Editor assistance

TypeScript and Python completion lists, Tab indentation, and visible syntax-error
markers.

![Editor with a syntax error marker](assets/screenshots/editor-diagnostics.png)

## Progress and review

The 14-day activity chart, pattern coverage, mistake tags, and review queue are
local SQLite views.

![Progress view with activity chart](assets/screenshots/review-progress.png)

## System design

The design workspace is canvas-first: optional notes and an AI interviewer sit
beside the drawing, and submitting opens the AI review and reference comparison.

![System design workspace with a revealed reference](assets/screenshots/design-reference.png)

## Diagnostics

The local self-test checks the database, storage, logs, content counts, search
index, judge, runtimes, and AI configuration without contacting the network.

![Diagnostics self-test report](assets/screenshots/diagnostics.png)
