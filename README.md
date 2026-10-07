# pstack for Claude Code and Codex

A port of [poteto's pstack](https://github.com/cursor/plugins/tree/main/pstack) from Cursor to Claude Code and Codex. Same skills, same playbooks, same twenty-four principles. One repo installs as a plugin on both.

The plugin lives in [`pstack/`](./pstack/). Its [README](./pstack/README.md) is the full guide. This file covers install and what the port changed.

## Install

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

Then, in a new session, run `/pstack:setup-pstack` (Claude Code) or `$setup-pstack` (Codex) once to pick models, and start any rigorous task with `/pstack:poteto-mode` or `$poteto-mode`.

Two Codex notes. Most pstack skills are user-invoked, so they stay out of the model's skill list until you type their `$name` in the composer. In `codex exec` scripts that mention is not resolved, so pass the skill's `SKILL.md` path in the prompt instead. And if you already have a user skill with the same name as a pstack skill (`tdd` and `unslop` are common), Codex treats the bare `$name` as ambiguous and attaches neither. Rename or remove one of them.

## What the port changed

pstack's skills are written in the Agent Skills format, so they load on both harnesses as they are. What differed was everything the skills assumed about Cursor: how to spawn a subagent, how to pick a model per role, where transcripts live, how to loop, how to keep a mode on. The port routes all of that through one adapter skill, [`pstack-harness`](./pstack/skills/pstack-harness/SKILL.md), and the other skills reference its rows by name. One file to maintain when a harness changes.

- `pstack/.claude-plugin/plugin.json` and `pstack/.codex-plugin/plugin.json` are the two manifests. `.claude-plugin/marketplace.json` and `.agents/plugins/marketplace.json` at the repo root make the repo installable as a marketplace on each tool.
- `pstack/agents/` holds the Claude Code subagents (`poteto-agent`, `comment-sicko`). `pstack/codex/agents/` holds the same two as Codex TOML, which `setup-pstack` installs into `~/.codex/agents/` because Codex plugins cannot ship agents.
- `~/.pstack/models.md` replaces Cursor's always-applied model rule. It has one section per harness. `setup-pstack` writes it.
- Every skill that had `disable-model-invocation: true` also has an `agents/openai.yaml` with `allow_implicit_invocation: false`, so Codex treats it as user-invoked too.
- `make-bot-ui` lost its Cursor Grok Bot webhook. It now wakes a Claude Code session over a channel, Claude Code with the reply on Telegram, or a ChatGPT Dot through Slack. Cloud subagents became git worktrees.

Upstream version at the time of the port: 0.15.15.

## Layout

```text
.
├── .claude-plugin/marketplace.json   Claude Code marketplace entry -> ./pstack
├── .agents/plugins/marketplace.json  Codex marketplace entry -> ./pstack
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

MIT. The skills are copyright Lauren Tan (poteto), from [cursor/plugins](https://github.com/cursor/plugins). This port keeps that license and notice.
