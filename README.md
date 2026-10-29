# pstack for Claude Code and Codex

A port of [poteto's pstack](https://github.com/cursor/plugins/tree/main/pstack) from Cursor to Claude Code and Codex. Same skills, same playbooks, same twenty-four principles. One repo installs as a plugin on both.

The plugin lives in [`pstack/`](./pstack/). Its [README](./pstack/README.md) is the full guide. This file covers install and what the port changed.

## Install

Two ways. As a plugin, which each tool updates for you and namespaces on Claude Code (`/pstack:poteto-mode`). Or copied into a skills directory with npx, which puts the files in your project or home directory where you can read and edit them, with bare names (`/poteto-mode`).

### With npx

```bash
npx @jiroamato/pstack install
```

It asks which agent (Claude Code or Codex) and where (this project or your home directory), then copies the skills and the two agents there. Re-run it to update. `npx @jiroamato/pstack uninstall` removes what it installed. For scripts: `npx @jiroamato/pstack --agent claude --scope project`.

| agent | project | global |
|---|---|---|
| Claude Code | `.claude/skills/`, `.claude/agents/` | `~/.claude/skills/`, `~/.claude/agents/` |
| Codex | `.agents/skills/`, `.codex/agents/` | `~/.agents/skills/`, `~/.codex/agents/` |

### As a plugin

Claude Code:

```bash
claude plugin marketplace add jiroamato/pstack
claude plugin install pstack@pstack-plugins
```

Codex:

```bash
codex plugin marketplace add jiroamato/pstack
codex plugin add pstack
```

Then, in a new session, run `/pstack:setup-pstack` (Claude Code) or `$setup-pstack` (Codex) once to pick models, and start any rigorous task with `/pstack:poteto-mode` or `$poteto-mode`. Drop the `pstack:` prefix after an npx install.

Two Codex notes. Most pstack skills are user-invoked, so they stay out of the model's skill list until you type their `$name` in the composer. In `codex exec` scripts that mention is not resolved, so pass the skill's `SKILL.md` path in the prompt instead. And if you already have a user skill with the same name as a pstack skill (`tdd` and `unslop` are common), Codex treats the bare `$name` as ambiguous and attaches neither. Rename or remove one of them.

## What the port changed

pstack's skills are written in the Agent Skills format, so they load on both harnesses as they are. What differed was everything the skills assumed about Cursor: how to spawn a subagent, how to pick a model per role, where transcripts live, how to loop, how to keep a mode on. The port routes all of that through one adapter skill, [`pstack-harness`](./pstack/skills/pstack-harness/SKILL.md), and the other skills reference its rows by name. One file to maintain when a harness changes.

- `pstack/.claude-plugin/plugin.json` and `pstack/.codex-plugin/plugin.json` are the two manifests. `.claude-plugin/marketplace.json` and `.agents/plugins/marketplace.json` at the repo root make the repo installable as a marketplace on each tool.
- `pstack/agents/` holds the Claude Code subagents (`poteto-agent`, `comment-sicko`). `pstack/codex/agents/` holds the same two as Codex TOML, which `setup-pstack` installs into `~/.codex/agents/` because Codex plugins cannot ship agents.
- `~/.pstack/models.md` replaces Cursor's always-applied model rule. It has one section per harness. `setup-pstack` writes it.
- `~/.pstack/store/<slug>/` replaces Cursor's agent store and Project store, one directory per program or run. Orchestrate keeps its tracker there as `notes.md`.
- Every skill that had `disable-model-invocation: true` also has an `agents/openai.yaml` with `allow_implicit_invocation: false`, so Codex treats it as user-invoked too.
- [`deslop`](./pstack/skills/deslop/SKILL.md), [`control-cli`](./pstack/skills/control-cli/SKILL.md), and [`control-ui`](./pstack/skills/control-ui/SKILL.md) are bundled from Cursor's team kit and adapted for both harnesses. Code-writing workflows load `deslop`; web/IDE/Electron workflows load `control-ui`, and CLI/TUI workflows load `control-cli`. Project `verify-<app>` skills supply app-specific commands and selectors alongside those drivers. There is no separate `control` skill. They use available terminal/browser tools; no separate team-kit plugin is needed.
- `make-bot-ui` lost its Cursor Grok Bot webhook. It now wakes a Claude Code session over a channel, Claude Code with the reply on Telegram, or a ChatGPT Dot through Slack. Cloud subagents became git worktrees.
- [`kiss`](./pstack/skills/kiss/SKILL.md) is the port's own addition. It assesses a repo against the principles behind Dune, Lauren Tan's agent-friendly framework, and reports what to improve, in what order, and what to leave alone. It then lands the findings through `correct` and the Refactoring playbook. See the [plugin README](./pstack/README.md#kiss).

- `poteto-mode/scripts/worktree-audit.sh` finds the last chat in each worktree on Claude Code and Codex, on macOS, Linux, and Windows. Upstream reads only Cursor transcripts. The port also searches each worktree's own Claude Code project directory and matches the JSON-escaped Windows path. Expect conflicts in this file on an upstream sync.

Upstream version this port tracks: 0.15.36.

### Windows

The scripts under `pstack/skills/poteto-mode/scripts/` were tested on Windows 11 with Git Bash and Bun. `watch-pr` works against real GitHub PRs through `gh`. `worktree-audit.sh` works after the fix above.

`bun test` passes on Windows after the port changes one upstream test. The `watch-pr` fork-identity test fakes `gh` with a shell script and prepends its directory to `PATH` with `:`, so on Windows the real `gh` ran instead of the fake. The port adds a `gh.cmd` fake next to the shell script and joins `PATH` with the platform's separator. Expect a conflict in `watch-pr/github.test.ts` on an upstream sync.

`statechart` runs on Windows after changes the port adds to its scripts. Upstream stops TLC by killing its POSIX process group through `/bin/sh`. On Windows the port kills the process tree with `taskkill /T` after a check, and `janitor.ts` does the same and removes the command's folders when the command dies. The worker also gets `TEMP` and `TMP`, which Windows reads in place of `TMPDIR`. Java starts with `-Dline.separator=\n`, because the report reads TLC's output line by line and Java on Windows ends lines with CRLF. With those changes, the command produces upstream's committed chart and report byte for byte for all 33 models in its test corpus, on Windows 11 with Node 24 and Temurin 25, and for a sample of them on Bun and Deno. Killing the command stops TLC and removes its folders. Killing the command's whole process tree also stops TLC, but leaves its folders behind, because Windows cannot move the janitor out of the tree. Upstream's `statechart` test suite does not run on Windows, because it replaces Java with a `#!/usr/bin/env node` script. On Linux it gives the same results with the port's changes as without them. Expect conflicts in `run.ts` and `statechart.ts` on an upstream sync. The npm package leaves out the suite's 2.7 MB corpus.

npm drops execute bits when the package is packed on Windows, so the installer marks every file that starts with `#!` executable again.

## Layout

```text
.
├── .claude-plugin/marketplace.json   Claude Code marketplace entry -> ./pstack
├── .agents/plugins/marketplace.json  Codex marketplace entry -> ./pstack
├── package.json                      the npm package, @jiroamato/pstack
├── bin/pstack.js                     the npx installer
├── lib/                              its install logic and menu
├── test/                             its tests, `npm test`
└── pstack/                           the plugin
    ├── .claude-plugin/plugin.json
    ├── .codex-plugin/plugin.json
    ├── agents/                       Claude Code subagents
    ├── codex/agents/                 Codex agent TOML, installed by setup-pstack
    ├── skills/                       the skills, plus pstack-harness
    ├── docs/guide/                   the pstack guide
    └── automations/benny/            dormant automation pack
```

## License

MIT. The pstack skills are copyright Lauren Tan (poteto), from [cursor/plugins](https://github.com/cursor/plugins). The bundled team-kit skills are copyright Cursor. This port keeps both licenses; see [NOTICE](./pstack/NOTICE) and [LICENSE-cursor-team-kit](./pstack/LICENSE-cursor-team-kit).
