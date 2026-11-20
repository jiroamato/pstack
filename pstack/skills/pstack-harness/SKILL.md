---
name: pstack-harness
description: Points skills outside pstack, such as kiss, to the pstack adapter for Claude Code or Codex.
disable-model-invocation: true
---

# pstack harness

pstack skills use Cursor names. Read the adapter for your harness once per session, then map each Cursor name with its tables:

- In Claude Code, [the Claude Code adapter](../../docs/harness/claude-code.md).
- In Codex, [the Codex adapter](../../docs/harness/codex.md).

A skill that names the **skill** row means the adapter's "Run another pstack skill" row. The **spawn** row means its `Task` row and the Subagent fields table.
