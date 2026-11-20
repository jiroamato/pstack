# pstack for Claude Code and Codex

A port of [poteto's pstack](https://github.com/cursor/plugins/tree/main/pstack) from Cursor to Claude Code and Codex. Same skills, same playbooks, same twenty-four principles. One repo installs as a plugin on both.

The plugin lives in [`pstack/`](./pstack/). Its [README](./pstack/README.md) is the full guide. This file covers install and what the port changed.

## Requirements

- **[Node.js](https://nodejs.org) 20 or newer, on your `PATH`.** Required for both install methods. `npx` needs it, and the hooks that keep `poteto-mode` on run `node`. Without it a plugin install still loads the skills, but none of the hooks run.
- **Claude Code or Codex.**

## Install

Two ways. As a plugin, which each tool updates for you and namespaces on Claude Code (`/pstack:poteto-mode`). Or copied into a skills directory with npx, which puts the files in your project or home directory where you can read and edit them, with bare names (`/poteto-mode`).

### With npx

```bash
npx @jiroamato/pstack install
```

It asks which agent (Claude Code or Codex) and where (this project or your home directory), then copies the skills, the two agents, and a `pstack/` folder with the harness adapters, the guide, and the hook script there. It also adds pstack's hooks to the settings file in the table, and keeps every other setting in that file. Re-run it to update. `npx @jiroamato/pstack uninstall` removes what it installed. A global install follows `CLAUDE_CONFIG_DIR` or `CODEX_HOME` when you have set one, in place of `~/.claude` or `~/.codex`. For scripts: `npx @jiroamato/pstack --agent claude --scope project`.

| agent | project | global |
|---|---|---|
| Claude Code | `.claude/skills/`, `.claude/agents/`, `.claude/pstack/`, hooks in `.claude/settings.json` | `~/.claude/skills/`, `~/.claude/agents/`, `~/.claude/pstack/`, hooks in `~/.claude/settings.json` |
| Codex | `.agents/skills/`, `.codex/agents/`, `.agents/pstack/`, hooks in `.codex/hooks.json` | `~/.agents/skills/`, `~/.codex/agents/`, `~/.agents/pstack/`, hooks in `~/.codex/hooks.json` |

### As a plugin

Claude Code:

```bash
claude plugin marketplace add jiroamato/pstack
claude plugin install pstack@pstack-plugins
```

Codex:

```bash
codex plugin marketplace add jiroamato/pstack
codex plugin add pstack@pstack-plugins
```

Then, in a new session, run `/pstack:setup-pstack` (Claude Code) or `$pstack:setup-pstack` (Codex) once to pick models, and start any rigorous task with `/pstack:poteto-mode` or `$pstack:poteto-mode`. Drop the `pstack:` prefix after an npx install. Codex skips a hook until you trust it, so it asks you to review the pstack hooks the next time it starts. Choose "Trust all and continue", or run `/hooks` later. `setup-pstack` writes `~/.claude/rules/pstack-models.md` on Claude Code, which Claude Code loads into every session, and `~/.codex/pstack-models.md` on Codex. Earlier versions of this port wrote `~/.pstack/models.md`. Re-run `setup-pstack` once after upgrading, then delete that file.

Two Codex notes. Most pstack skills are user-invoked, so they stay out of the model's skill list until you type their `$name`. That works in the composer and, since Codex 0.171, in `codex exec`. And if you already have a user skill with the same name as a pstack skill (`tdd` and `unslop` are common), Codex treats the bare `$name` as ambiguous and attaches neither. Rename or remove one of them.

### Staying in poteto-mode

In Cursor, a Custom Mode keeps `/poteto-mode` in context on every turn. Claude Code and Codex have no Custom Modes, so the port ships hooks that do the same job:

- **One invocation turns the mode on for the session.** That turn is told where the playbooks, the adapter, and `worker.md` are. Each later prompt arrives with the short reminder a Custom Mode sends: the mode is still on, and where to read the skill again.
- **Compaction no longer drops the skill.** After a compaction the hooks put back those paths and the text of `poteto-mode`, the adapter, and the playbooks the session opened. They also list the other pstack files the session had read, and the open tasks in Claude Code.
- **Every subagent gets `worker.md`.** The hooks give its text to each agent the session starts, whether or not the brief names it.
- **`off` ends it.** Type `/pstack:poteto-mode off` or `$pstack:poteto-mode off`, without the `pstack:` prefix after an npx install.

The hooks keep one small file per session in `~/.pstack/sessions/`. A plugin install loads them from the plugin. An npx install registers them in the settings file. Codex runs a hook only after you trust it, and asks again after each pstack update. Its review screen lists the four hooks by name, each starting with `pstack:`. `codex exec` skips an untrusted hook without a message.

Four limits:

- **Claude Code project installs.** Start Claude Code in the folder that holds `.claude/`. From a subfolder it still loads the skills, but it reads `settings.json` only from the folder it starts in, so the hooks do not run. A Codex project install works from any subfolder.
- **One install per harness.** With a plugin and an npx install together, both sets of hooks run and each message arrives twice.
- **Forked sessions.** A fork is a new session, so type the command again there.
- **The command starts the message.** In Claude Code the hooks look for `/pstack:poteto-mode` at the start of the prompt. In both harnesses `off` counts only when the command and `off` are the whole message.

An app that runs Claude Code for you, such as T3 Code, runs the same hooks, because it loads your Claude Code settings and plugins. This was checked with the flags T3 Code starts Claude Code with, not inside the app. Three things differ there:

- **Send the command as its own message.** When the app puts text before your message, such as a marker for a reply you quoted, the command no longer starts the message.
- **Use a plugin or a global install.** These apps often work in a git worktree, and a project install reaches a worktree only when `.claude/` is committed.
- **Each session the app starts is separate.** The mode stays on when the app restarts or resumes a session. A new session it creates for a delegate needs the command too.

The hooks were run live on Windows and Linux, with Claude Code 2.1.329 and Codex 0.171.0, as a project install and a global install on both, and as a plugin on Windows. Each run covered the terminal UI or print and exec mode. They have not been run on macOS.

Playbooks copy their steps into a todo list. Claude Code leaves its task tools out on newer models unless `CLAUDE_CODE_ENABLE_TODO_TOOLS` is `1`. The npx install sets it in the settings file, and `setup-pstack` sets it for a plugin install. Codex 0.171 has no plan tool, so there the steps go in a checklist in the reply.

## What the port changed

Upstream pstack now ships its own Claude Code build: a copy of the Cursor skills with one line at the top of each skill that names the Cursor primitives it uses. The line points to a Claude Code adapter, [`docs/harness/claude-code.md`](./pstack/docs/harness/claude-code.md), which maps each Cursor name, such as `Task`, a model slug, or a rule path, to its Claude Code equivalent. This port starts from that build, unchanged, and adds what upstream leaves out:

- **Codex.** [`docs/harness/codex.md`](./pstack/docs/harness/codex.md) is the same adapter for Codex, and every skill that names the Claude Code adapter also names it. `pstack/codex/agents/` holds `poteto-agent` and `comment-sicko` as Codex TOML, which `setup-pstack` installs into `~/.codex/agents/`, because Codex plugins cannot ship agents. Every skill with `disable-model-invocation: true` has an `agents/openai.yaml` with `allow_implicit_invocation: false`.
- **Manifests and installer.** `pstack/.claude-plugin/plugin.json` and `pstack/.codex-plugin/plugin.json`, the two marketplace files at the repo root, and the npx installer. A copied install puts the adapters, the guide, and the plugin README in a `pstack/` folder next to the skills folder, such as `~/.claude/pstack/`, and rewrites each link so it still resolves.
- **Rows the upstream adapter misses.** The "This port" table at the end of the Claude Code adapter covers the bundled team-kit skills, Cursor's `create-skill`, the agent store (`~/.pstack/store/<slug>/`), `/loop`, `/visualize`, Custom Modes, the vendor check, the task tools, transcript paths on Windows, and copied installs. Two upstream rows changed: the todo list maps to `TaskCreate`, and `resume` maps to `SendMessage`. [`ketchup`](./pstack/skills/ketchup/SKILL.md) uses `/visualize`, so it gains the line that names the adapters. `npm test` fails when a skill uses a Cursor name that either adapter has no row for.
- **Hooks.** [`hooks/pstack-hook.mjs`](./pstack/hooks/pstack-hook.mjs) keeps `poteto-mode` on for the session, as [Staying in poteto-mode](#staying-in-poteto-mode) describes. `hooks/claude.json` and `hooks/codex.json` register it, and each plugin manifest names its own file.
- **Agents.** Upstream's `poteto-agent.md` names a Cursor model slug and searches `~/.cursor/plugins/` for `poteto-mode`. The port's runs on the parent's model unless the spawn passes one, and reads `poteto-mode` from `${CLAUDE_PLUGIN_ROOT}`. `comment-sicko` is limited to read-only tools. The Codex agent files set no model, because a model in the file overrides the one each spawn passes.
- **Bundled skills.** [`deslop`](./pstack/skills/deslop/SKILL.md), [`control-cli`](./pstack/skills/control-cli/SKILL.md), and [`control-ui`](./pstack/skills/control-ui/SKILL.md) come from Cursor's team kit, which upstream assumes is installed. [`kiss`](./pstack/skills/kiss/SKILL.md) is the port's own: it assesses a repo against the principles behind Dune, Lauren Tan's agent-friendly framework, and reports what to improve, in what order, and what to leave alone. It is synced verbatim from [jiroamato/kiss](https://github.com/jiroamato/kiss) and never edited here. It links to [`pstack-harness`](./pstack/skills/pstack-harness/SKILL.md), which now only points to the two adapters.
- **`make-bot-ui`.** Upstream's version needs a Cursor automation. The port's wakes a Claude Code session over a channel, Claude Code with the reply on Telegram, or a ChatGPT Dot through Slack.
- **`worktree-audit.sh`.** Upstream reads only Cursor transcripts. The port also reads Claude Code and Codex transcripts, including each worktree's own Claude Code project folder and JSON-escaped Windows paths.
- **`watch-pr` test on Windows.** The fork-identity test fakes `gh` with a shell script on `PATH`. The port adds a `gh.cmd` fake and joins `PATH` with the platform's separator, so the real `gh` does not run instead.

Upstream's Cursor-only `automations/benny` pack is not in its Claude Code build, so it is not here either.

Upstream version this port tracks: 0.15.46 (`metadata.upstreamCommit` in `pstack/.claude-plugin/plugin.json`).

### Syncing upstream

Apply upstream's change to its Claude Code build since the commit this port tracks, as a three-way patch:

```bash
git fetch upstream
old=$(node -p 'require("./pstack/.claude-plugin/plugin.json").metadata.upstreamCommit')
git diff "$old" upstream/main -- harness/pstack/claude-code \
  ':!harness/pstack/claude-code/plugin.json' ':!harness/pstack/claude-code/.claude-plugin' \
  | git apply -3 -p4 --directory=pstack
npm test
```

Resolve conflicts in the port-owned files above, give any new skill that names the Claude Code adapter the Codex line too (`npm test` fails until it does), add a row to both adapters for any new Cursor name, then set `upstreamVersion` and `upstreamCommit`.

### Windows

The scripts under `pstack/skills/poteto-mode/scripts/` pass `bun test` on Windows 11 with Git Bash. `watch-pr` works against real GitHub PRs through `gh`. Upstream 0.15.46 runs `statechart` on native Windows itself, so the port no longer patches it. npm drops execute bits when the package is packed on Windows, so the installer marks every file that starts with `#!` executable again. The npm package leaves out the `statechart` test suite's 2.7 MB corpus.

## Layout

```text
.
├── .claude-plugin/marketplace.json   Claude Code marketplace entry -> ./pstack
├── .agents/plugins/marketplace.json  Codex marketplace entry -> ./pstack
├── package.json                      the npm package, @jiroamato/pstack
├── bin/pstack.js                     the npx installer
├── lib/                              its install logic and menu
├── test/                             installer and plugin-tree tests, `npm test`
└── pstack/                           the plugin, upstream's Claude Code build plus the port's files
    ├── .claude-plugin/plugin.json
    ├── .codex-plugin/plugin.json
    ├── agents/                       Claude Code subagents
    ├── codex/agents/                 Codex agent TOML, installed by setup-pstack
    ├── hooks/                        the hook script, and one manifest per harness
    ├── skills/                       the skills
    └── docs/
        ├── harness/                  the Claude Code and Codex adapters
        └── guide/                    the pstack guide
```

## License

MIT. The pstack skills are copyright Lauren Tan (poteto), from [cursor/plugins](https://github.com/cursor/plugins). The bundled team-kit skills are copyright Cursor. This port keeps both licenses; see [NOTICE](./pstack/NOTICE) and [LICENSE-cursor-team-kit](./pstack/LICENSE-cursor-team-kit).
