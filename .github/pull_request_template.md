<!--
Solve one underlying problem. Use a Conventional Commits title in plain language, such as
"fix(hooks): a task T3 Code delegates enters poteto-mode".
-->

## Problem

<!-- Explain the problem in a sentence or two. For a bug, include the expected behavior, the
reproduction steps, and the harness, install kind, and platform where it shows. For an upstream
sync, name the upstream version and commit. -->

## Change

<!-- Explain how this fixes the problem. If it spans several areas, explain why they belong to the
same change. Split independent changes. -->

## Scope

<!-- Link the issue this resolves, or the maintainer's request. For a small fix of an obvious bug, say
why it needs no issue. Walk pstack's surfaces and say which applied: harnesses (Claude Code, Codex,
Antigravity), install kinds (plugin, npx project, npx global), hook events (prompt, reminder,
subagent, compaction restore, resume, off), T3 Code prompt shapes (wrapped, delegated, handoff),
platforms (Windows, Linux, macOS), and docs (README, the three adapters, the manifests). -->

## Verification

<!-- Describe the focused tests and the end-to-end run you did in each harness the change touches,
and what you observed for the changed behavior. State anything you could not check. "Tests pass"
alone is insufficient.

For a hook or installer change, run it in the real harness, not only through `npm test`. Attach
evidence to this PR instead of committing PR-only assets. -->

<!-- If you used an agent, end with the model and harness that did the work. -->
