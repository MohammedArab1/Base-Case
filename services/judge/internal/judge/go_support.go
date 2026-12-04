package judge

import _ "embed"

// Go support files are stored as .txt so the Go tool does not treat them as
// packages in this repository. They are copied into the per-run workspace.

//go:embed go_assets/judge_types.go.txt
var goJudgeTypesSource string

//go:embed go_assets/harness.go.txt
var goHarnessTemplate string
