# pstack for Claude Code, Codex, and Antigravity

A port of [poteto's pstack](https://github.com/cursor/plugins/tree/main/pstack) from Cursor to Claude Code, Codex, and Antigravity. Same skills, same playbooks, same twenty-four principles. One repo installs as a plugin on all three.

The plugin lives in [`pstack/`](./pstack/). Its [README](./pstack/README.md) is the full guide. This file covers install and what the port changed.

## Requirements

- **[Node.js](https://nodejs.org) 20 or newer, on your `PATH`.** Required for both install methods. `npx` needs it, and the hooks that keep `poteto-mode` on run `node`. Without it a plugin install still loads the skills, but none of the hooks run. The `statechart` skill needs more: Node 22.18 to 22.x or 23.6 or newer, or Bun or Deno.
- **Claude Code, Codex, or Antigravity.** For Antigravity, the CLI (`agy`), the app, or the IDE, with sessions on Gemini 4 Neon, the only Gemini model pstack uses. The port is tested on the Antigravity Ultra plan.

## Install

Two ways. As a plugin, which each tool updates for you and namespaces on Claude Code and Codex (`/pstack:poteto-mode`, `$pstack:poteto-mode`). Or copied into a skills directory with npx, which puts the files in your project or home directory where you can read and edit them, with bare names (`/poteto-mode`). Antigravity uses bare names either way.

### With npx

```bash
npx @jiroamato/pstack install
```

It asks which agent (Claude Code, Codex, or Antigravity) and where (this project or your home directory), then copies the skills, the two agents, and a `pstack/` folder with the harness adapters, the guide, and the hook script there. It also adds pstack's hooks to the settings file in the table, and keeps every other setting in that file. Re-run it to update. `npx @jiroamato/pstack uninstall` removes what it installed. A global install follows `CLAUDE_CONFIG_DIR`, `CODEX_HOME`, or `GEMINI_HOME` when you have set one, in place of `~/.claude`, `~/.codex`, or `~/.gemini`. Antigravity itself never reads `GEMINI_HOME`, and T3 Code sets it to the profile folder it starts Antigravity in, so set it only for that. For scripts: `npx @jiroamato/pstack --agent claude --scope project`.

| agent | project | global |
|---|---|---|
| Claude Code | `.claude/skills/`, `.claude/agents/`, `.claude/pstack/`, hooks in `.claude/settings.json` | `~/.claude/skills/`, `~/.claude/agents/`, `~/.claude/pstack/`, hooks in `~/.claude/settings.json` |
| Codex | `.agents/skills/`, `.codex/agents/`, `.agents/pstack/`, hooks in `.codex/hooks.json` | `~/.agents/skills/`, `~/.codex/agents/`, `~/.agents/pstack/`, hooks in `~/.codex/hooks.json` |
| Antigravity | `.agents/skills/`, `.agents/agents/`, `.agents/pstack/`, hooks in `.agents/hooks.json` | `~/.gemini/config/skills/`, `~/.gemini/config/agents/`, `~/.gemini/config/pstack/`, hooks in `~/.gemini/config/hooks.json` |

A Codex and an Antigravity project install share `.agents/skills/` and `.agents/pstack/`, so uninstalling one keeps the files the other still uses. Two installs also share a skills folder when one links to the other, as `~/.claude/skills` linked to `~/.agents/skills` does. Each keeps its own `pstack/` folder, and uninstalling one keeps the skills the other still uses and leaves the link in place. Until both have an install, the installer reminds you that the other agent reads these skills too, since it needs its own install for its hooks and agents.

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

Antigravity:

```bash
agy plugin install https://github.com/jiroamato/pstack
```

Then, in a new session, run `/pstack:setup-pstack` (Claude Code), `$pstack:setup-pstack` (Codex), or `/setup-pstack` (Antigravity) once to pick models, and start any rigorous task with `/pstack:poteto-mode`, `$pstack:poteto-mode`, or `/poteto-mode`. Drop the `pstack:` prefix after an npx install. Codex skips a hook until you trust it, so it asks you to review the pstack hooks the next time it starts. Choose "Trust all and continue", or run `/hooks` later. `setup-pstack` writes `~/.claude/rules/pstack-models.md` on Claude Code, which Claude Code loads into every session, `~/.codex/pstack-models.md` on Codex, and `~/.gemini/config/rules/pstack-models.md` on Antigravity, which Antigravity rereads before every turn. Earlier versions of this port wrote `~/.pstack/models.md`. Re-run `setup-pstack` once after upgrading, then delete that file.

Three Codex notes. A Codex plugin cannot ship agents, so `setup-pstack` copies `poteto-agent` and `comment-sicko` into `~/.codex/agents/`, and a plugin update leaves those copies as they were. Re-run `$pstack:setup-pstack` after each update. Most pstack skills are user-invoked, so they stay out of the model's skill list until you type their `$name`. That works in the composer and, since Codex 0.171, in `codex exec`. And if you already have a user skill with the same name as a pstack skill (`tdd` and `unslop` are common), Codex treats the bare `$name` as ambiguous and attaches neither. Rename or remove one of them.

### Staying in poteto-mode

In Cursor, a Custom Mode keeps `/poteto-mode` in context on every turn. Claude Code, Codex, and Antigravity have none, so the port's hooks do that job:

- One invocation turns the mode on for the session, and each later prompt gets the short reminder a Custom Mode sends.
- After a compaction, the hooks put back the text of `poteto-mode`, the adapter, and the playbooks the session opened.
- Every subagent gets the text of `worker.md`.
- `/pstack:poteto-mode off`, `$pstack:poteto-mode off`, or `/poteto-mode off` in Antigravity ends it.

Antigravity has no hook for a prompt, a compaction, or a starting subagent. So there the hooks run before each model call and act on the first call of each turn, inject the Antigravity adapter verbatim on entry (since Antigravity blocks `read_file` under `~/.gemini/config/pstack/`), find a compaction and open `update_steps` items in the conversation's transcript, and put `worker.md` at the top of each `invoke_subagent` task, including nested subagents. Antigravity also runs the model after an injected `systemMessage`, so `/poteto-mode off` gets a one-line answer from the model where Claude Code and Codex block the prompt.

The hooks keep one small file per session in `~/.pstack/sessions/`. Codex asks you to trust them again after each pstack update, and `codex exec` skips an untrusted hook without a message. A Codex project install also needs the project itself trusted, or Codex ignores its `.codex/hooks.json`. The Codex TUI asks on the first start in the project, and `codex exec --trust` saves it.

Five limits:

- **Claude Code project installs.** Claude Code reads `settings.json` only from the folder it starts in, so start it in the folder that holds `.claude/`. From a subfolder the skills load but the hooks do not run. A Codex or Antigravity project install works from any subfolder.
- **One install per harness.** A plugin and an npx install together run every hook twice.
- **New sessions.** A fork, or a session an app starts for a delegate, needs the command again.
- **The command starts the message.** In Claude Code and Antigravity the command must start the prompt. In every harness, `off` counts only when the command and `off` are the whole message.
- **Antigravity's other agents.** Only `invoke_subagent` tasks get `worker.md`. The agents that `run_workflow` and `/swarm` start do not.

Apps that run Claude Code for you, such as T3 Code, load your settings and plugins, so the same hooks run and the mode stays on across restarts. Start your message with the command there. The hooks read past T3 Code's own wrapper, described below, but not past text that another app puts before the command. Use a plugin or a global install, because a project install reaches a git worktree only when `.claude/` is committed. This was checked with T3 Code's launch flags, not inside the app.

T3 Code runs Antigravity with its own profile folder in place of `~/.gemini`, and links only your skills into it. So a plugin or a global Antigravity install in `~/.gemini/config/` does not reach it. Use a project install, with `.agents/` committed for worktrees, or a global install with `GEMINI_HOME` set to that profile, `~/.t3/userdata/providers/antigravity/<id>/`. T3 Code wraps each prompt in its own instructions, and opens a task it delegates with a note on which agent sent it. The hooks read the command inside both, in every harness.

The hooks were run on Windows and Linux with Claude Code 2.1.329 and Codex 0.171.0, on Windows with Claude Code 2.1.335 and Codex 0.173.0, and not on macOS. On Windows they were run with the Antigravity CLI 1.5.13 and 1.5.18, and with `agy acp` 1.5.18 the way T3 Code starts it, from a plugin, a project, and a global install.

Playbooks copy their steps into a todo list. Claude Code leaves its task tools out on newer models unless `CLAUDE_CODE_ENABLE_TODO_TOOLS` is `1`, which the npx install and `setup-pstack` both set. Codex uses `update_plan` when the session has it, as T3 Code's does, and otherwise a checklist in the reply. Antigravity keeps them with `update_steps`. Each reminder and each restore after a compaction lists the steps still open in those tools.

## What the port changed

Upstream pstack ships a Claude Code build. Each skill in it opens with one line that names the Cursor features it uses and points to an adapter, [`docs/harness/claude-code.md`](./pstack/docs/harness/claude-code.md), which maps each Cursor name to its Claude Code equivalent. This port starts from that build unchanged and adds:

- **Codex.** [`docs/harness/codex.md`](./pstack/docs/harness/codex.md) is the same adapter for Codex, and every skill that names one adapter names all three. Codex plugins cannot ship agents, so `setup-pstack` copies `poteto-agent` and `comment-sicko` from `pstack/codex/agents/` into `~/.codex/agents/`. Each user-invoked skill has an `agents/openai.yaml` that stops Codex from invoking it on its own.
- **Antigravity.** [`docs/harness/antigravity.md`](./pstack/docs/harness/antigravity.md) is the adapter for Antigravity. `pstack/.antigravity-plugin/plugin.json` and `pstack/hooks.json` make the same folder an Antigravity plugin. Antigravity loads a plugin's agents from `agents/`, so `agents/` holds Antigravity's two agents, and Claude Code's moved to `agents/claude/`, which its manifest names.
- **Manifests and installer.** The port adds a plugin manifest per harness, two marketplace files, and the npx installer. A copied install keeps the adapters and the guide in a `pstack/` folder beside the skills, with every link rewritten to match.
- **Adapter rows.** The "This port" table in the Claude Code adapter covers names upstream's tables miss, such as `/loop`, `/visualize`, and Custom Modes. The port also remaps the todo list to `TaskCreate` and `resume` to `SendMessage`. [`ketchup`](./pstack/skills/ketchup/SKILL.md) gains the adapter line because it uses `/visualize`. `npm test` fails when a skill uses a Cursor name that an adapter has no row for.
- **Other vendors in T3 Code.** Upstream runs its review panels and the arena judge on more than one vendor, because Cursor serves them all. Claude Code and Codex each run one vendor, and Antigravity's subagents take no model name, so there those seats fall back to the session's own. T3 Code runs all three, and it already tells each session to start a child on the provider that serves a model. The "T3 Code" section of each adapter adds what T3 Code cannot know. T3 Code's Antigravity provider serves the panels' default `gemini-4-neon`, the only Gemini model the port uses. Without it, that seat takes the first model that is not Gemini from the first provider that is not Claude. `setup-pstack` also offers the other providers' models.
- **Hooks.** [`hooks/pstack-hook.mjs`](./pstack/hooks/pstack-hook.mjs) keeps `poteto-mode` on, as [Staying in poteto-mode](#staying-in-poteto-mode) describes.
- **Agents.** Upstream's `poteto-agent` names a Cursor model and looks for `poteto-mode` under `~/.cursor/plugins/`. The port's version runs on the parent's model unless the spawn passes one, and reads `poteto-mode` from the plugin folder. So where upstream spawns `generalPurpose` for an `auto` or `inherit-parent` role, because its `poteto-agent` pins Opus 5.5, each adapter keeps `poteto-agent`. The Codex agent files set no model, because one there overrides the spawn's. The Antigravity agent files cannot be picked as the main agent, and they list no tools, because a tool name the running Antigravity does not know can hang a subagent.
- **Bundled skills.** [`deslop`](./pstack/skills/deslop/SKILL.md), [`control-cli`](./pstack/skills/control-cli/SKILL.md), and [`control-ui`](./pstack/skills/control-ui/SKILL.md) come from Cursor's team kit, which upstream assumes is installed. [`kiss`](./pstack/skills/kiss/SKILL.md) is the port's own skill. It assesses a repo against the principles behind Dune, Lauren Tan's agent-friendly framework. The port syncs it verbatim from [jiroamato/kiss](https://github.com/jiroamato/kiss) and never edits it here. [`pstack-harness`](./pstack/skills/pstack-harness/SKILL.md) now only points to the three adapters.
- **One change per PR.** When a task involves more than one change or fix, up front or found mid-run, `poteto-mode` splits it into one PR per change, each on its own branch off trunk (stacked only on a PR it builds on) and opened once verified. The change is one added line in [`poteto-mode`](./pstack/skills/poteto-mode/SKILL.md), under Non-negotiables, leaving upstream's lines untouched.
- **Fast mode follows the parent.** Upstream runs every Opus 5.5 subagent on its `-fast` slug. In the port, no default names a `-fast` slug, and a subagent runs in fast mode only when the chat that spawns it does. The rule is one paragraph in [`poteto-mode`](./pstack/skills/poteto-mode/SKILL.md), under Subagents. Outside T3 Code no harness lets a spawn set fast mode, so the adapters pass nothing. In T3 Code the adapters read the session's own options from `orchestrator_capabilities`. `npm test` fails when a skill or adapter names a `-fast` model slug.
- **`make-bot-ui`.** Upstream's version needs a Cursor automation. The port's version wakes a Claude Code session over a channel, Claude Code with the reply on Telegram, or a ChatGPT Dot through Slack.
- **`worktree-audit.sh`.** Upstream's script reads only Cursor transcripts. The port's version also reads Claude Code, Codex, and Antigravity transcripts.
- **`watch-pr` test on Windows.** The port adds a `gh.cmd` fake and joins `PATH` with the platform's separator, so the test never runs the real `gh`.

Upstream's Cursor-only `automations/benny` pack is not in its Claude Code build, so it is not here either.

This port tracks upstream 0.15.50. The commit is `metadata.upstreamCommit` in `pstack/.claude-plugin/plugin.json`.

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

Resolve conflicts in the port-owned files above, give any new skill that names the Claude Code adapter the Codex and Antigravity lines too (`npm test` fails until it does), add a row to all three adapters for any new Cursor name, then set `upstreamVersion` and `upstreamCommit`. Upstream's `agents/` files are this port's `agents/claude/`, so carry a change to them there. CI runs `npm test` on Linux and Windows, and the `poteto-mode` and `statechart` scripts' own suites on Linux.

### Windows

The scripts under `pstack/skills/poteto-mode/scripts/` pass `bun test` on Windows 11 with Git Bash. `watch-pr` works against real GitHub PRs through `gh`. Upstream 0.15.46 runs `statechart` on native Windows itself, so the port no longer patches it. Its Lean 4 mode, new in 0.15.50, needs Lean v4.34.1 on `PATH` or in `LEAN_SYSROOT` there, because its pinned `mise` install covers only macOS and Linux. Its own test suite passes on Linux, and on native Windows some of its tests fail on path separators, `npm.cmd`, and POSIX signals. On native Windows, `--out` must name a folder that does not exist yet, since an existing empty folder fails with `EPERM` when the run moves its output in. npm drops execute bits when the package is packed on Windows, so the installer marks every file that starts with `#!` executable again. The npm package leaves out the `statechart` test suite, 3.6 MB with its Lean corpus.

## License

MIT. The pstack skills are copyright Lauren Tan (poteto), from [cursor/plugins](https://github.com/cursor/plugins). The bundled team-kit skills are copyright Cursor. This port keeps both licenses; see [NOTICE](./pstack/NOTICE) and [LICENSE-cursor-team-kit](./pstack/LICENSE-cursor-team-kit).
