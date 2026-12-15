# pstack in Codex

pstack skills use Cursor names. In Codex, read this file once per session, then map each Cursor name in a skill with the tables below. `<pstack>` means the folder that holds `skills/` and `docs/`. In a copied install (`npx @jiroamato/pstack`), `<pstack>/skills/` is the skills folder that holds the skill, such as `~/.agents/skills/`, and `<pstack>/docs/` and `<pstack>/README.md` are in the `pstack/` folder beside it, such as `~/.agents/pstack/docs/`. `~/.codex` means `$CODEX_HOME` when that variable is set. If a Cursor field has no row, drop it and say so. Never pass a field or value the tool schema rejects.

## Tools

| Cursor | Codex |
| --- | --- |
| `Task` | `spawn_agent`. Spawns run in the background. Codex has two versions of the agent tools, so follow the one your `spawn_agent` schema shows. When it requires `task_name`, as in T3 Code, each final answer arrives as a message when the agent finishes, and `wait_agent` blocks until any agent has an update and returns only a summary. Otherwise, as in the Codex CLI's default, `spawn_agent` returns an `agent_id`, and `wait_agent` takes those ids as `targets` and returns each finished agent's answer. Either way, spawn every seat before you wait, keep each id or `task_name`, and wait until every seat has reported. |
| `AskQuestion` | `request_user_input` when the turn lists it. The Codex CLI lists it only in Plan mode. Otherwise ask in plain text, or under an autonomy grant make the call and say what you chose. |
| Open a todolist, or copy steps into the todolist tool | `update_plan` when the session lists it, as T3 Code does. The Codex CLI leaves it out by default, so then write the steps as a numbered checklist in your reply, and show it again in your final reply with each step ticked or marked `n/a` with its reason. |
| Run another pstack skill (`/name` or "the **name** skill") | Read `<pstack>/skills/<name>/SKILL.md` and follow it. Most pstack skills are user-invoked only, so a delegate cannot resolve `$name`. When you tell the user to type it, write `$pstack:<name>` in a plugin install and `$<name>` in a copied install. |
| `Grep`, `Glob` | `rg` in the shell. |
| `cursor-team-kit` skills: `deslop`, `control-ui`, `control-cli` | They ship with pstack. Read `<pstack>/skills/<name>/SKILL.md` and follow it. |
| Cursor's built-in `create-skill` | `$skill-creator`, bundled with Codex. |

## Subagent fields

| Cursor | Codex |
| --- | --- |
| Every spawn | The agent starts from its brief and not from your history. When the schema has `fork_turns`, pass `fork_turns: "none"` and a `task_name` of lowercase letters, digits, and underscores, since its default, `all`, copies your whole history and breaks the review separation pstack relies on. When it has `fork_context`, omit it or pass `false`. |
| `subagent_type: generalPurpose` | `agent_type: "default"` |
| `poteto-agent`, `comment-sicko` | `agent_type: "poteto-agent"`, `agent_type: "comment-sicko"`, once `setup-pstack` has installed them in `~/.codex/agents/` and the `spawn_agent` schema lists `agent_type`. Otherwise use `default` for both, and put the agent file's job in the message, right after its `worker.md` line. For `poteto-agent`, that is "Read `<pstack>/skills/poteto-mode/SKILL.md` in full before any work", as an absolute path. For `comment-sicko`, it is the `developer_instructions` of `comment-sicko.toml`, then the scope. A plugin install keeps that file in `<pstack>/codex/agents/`, and a copied install wrote it to `.codex/agents/` or `~/.codex/agents/`. A `comment-sicko` brief also gives the absolute path of `<pstack>/skills/why/SKILL.md`, since it runs `/why` and its skill list hides that skill. |
| Any other `subagent_type` when the `spawn_agent` schema has no `agent_type` | Omit `agent_type`. Codex lists the field only once custom agents are installed. |
| `readonly: true` | `agent_type: "explorer"`, or `default` when the schema has no `agent_type`. Codex does not sandbox a spawned agent on its own, not even through an agent file's `sandbox_mode`, so the brief also says "do not edit files", and you check `git status` afterward. |
| `readonly: false` | `agent_type: "default"`, or `worker` for implementation. |
| `environment: "cloud"` | Create a `git worktree` per worker and name its path and branch in the message. |
| `environment: "local"` | Omit. |
| `cloud_base_branch: <b>` | Base the worker's worktree on `<b>`. |
| `run_in_background: true` | Omit. Every spawn runs in the background. |
| `resume` | With `task_name` tools, `followup_task` with the agent's `task_name` gives an agent that finished or is idle a new task, with its context intact. `send_message` adds a note to a running agent without starting a turn, and `interrupt_agent` stops its current turn. With `agent_id` tools, `send_input` with the agent's id gives it a new message, `interrupt: true` stops its current turn first, and `resume_agent` reopens an agent you closed. |
| `file_attachments` | List the paths in the brief. |

## Models

| Cursor | Codex |
| --- | --- |
| A `claude-*`, `gemini-*`, `grok-*`, or `gpt-*` slug | When the `spawn_agent` schema lists that same model, pass it as `model`. Otherwise map by family: `claude-opus-*` to `gpt-6.2-sol`, `claude-fable-*` to `gpt-6.2-astra`, and any other family to `gpt-6-luna`. Drop `-fast`, and pass no service tier on a spawn. In T3 Code, see [T3 Code](#t3-code). `spawn_agent` rejects every model its schema does not list, even one the provider serves. |
| The `model:` line in `poteto-agent`'s file | The Codex agent files set no model. Pass `model` and `reasoning_effort` on every spawn of `poteto-agent`, mapped with this table. A value in an agent file overrides what the spawn passes. |
| The effort in a slug, such as the `xhigh` in `claude-opus-5-5-xhigh` | `reasoning_effort: "xhigh"`. Codex takes `low`, `medium`, `high`, `xhigh`, and `max`. |
| `auto` or `inherit-parent` | Omit `model` and `reasoning_effort`. `poteto-agent` already runs on the session model, so where a skill says to spawn `generalPurpose` for these values, still spawn `poteto-agent`. |
| The `pstack-models.mdc` rule, `~/.cursor/rules/pstack-models.mdc` | `~/.codex/pstack-models.md`. Codex does not load it on its own, so read it before you pick a model for a role. If the file or the role's line is missing, use the skill's default slug. |
| A role value `<model> <effort>`, such as `gpt-6.2-sol xhigh` | `model: "gpt-6.2-sol"` and `reasoning_effort: "xhigh"`. |
| "A different vendor", "never from the parent's vendor" | Families go by model name. When every runnable model is GPT, treat `gpt-6.2-astra`, `gpt-6.2-sol`, and `gpt-6-luna` as the families and say the vendor check did not run. In T3 Code another vendor can run. See [T3 Code](#t3-code). |

If a spawn rejects `model` or `reasoning_effort`, retry without the field that failed and say so.

## setup-pstack

Codex has no always-applied rule file, so `setup-pstack` writes a file that skills read. Follow its steps with these changes:

- Detect. The detected models are the ones `spawn_agent` lists for `model`, in its schema or its description, or in a model catalog in your context. `spawn_agent` rejects every other name, so a Claude or Gemini model the provider serves does not count. Of the Gemini models it lists, keep only Gemini 4 Neon. If it lists none, use `model` from `~/.codex/config.toml`, or ask the user to paste the ids from their `/model` picker. Write each as `<model> <effort>`. The effort is the last token, so the budget step works as written.
- Load. If `~/.codex/pstack-models.md` is missing and `~/.pstack/models.md` exists, an older version of this port wrote it. Read its `## codex` section as the current choices, and tell the user the old file can be deleted.
- Defaults. Map each default slug with the Models rows: `claude-opus-5-5-xhigh` is `gpt-6.2-sol xhigh` and `claude-fable-5-2-high` is `gpt-6.2-astra high`, unless the session can run the Claude model itself.
- T3 Code. When the session lists `delegate_task`, the detected models also include the models that `orchestrator_capabilities` lists for other providers, except Gemini models other than `gemini-4-neon`. Write one as `<model> <effort>`, such as `claude-opus-5-5 xhigh`. A default slug keeps its own model when a provider can run it, and `gemini-4-neon-xhigh` takes the model that [T3 Code](#t3-code) gives it.
- Write. Write `~/.codex/pstack-models.md` with no frontmatter, then the comment lines, the `# defaults: 3` line, the `# budget` line, and one line per role from step 5 as `<model> <effort>`. Overwrite the whole file. Never put the role lines in `AGENTS.md`.
- Agents. Codex plugins cannot ship agents. In a plugin install, copy `<pstack>/codex/agents/poteto-agent.toml` and `<pstack>/codex/agents/comment-sicko.toml` to `~/.codex/agents/`, creating the folder if needed, and replace `<setup-pstack fills this in>` on the `poteto-mode path:` line with the absolute path of `<pstack>/skills/poteto-mode/SKILL.md`. Overwrite both files on every run, since a plugin update does not touch them and a re-run is how they get its changes. A copied install already put both files in `.codex/agents/` or `~/.codex/agents/` with the path filled in. Set no `model` or `model_reasoning_effort` in either file, and delete those lines from a file an older setup filled in. A value there overrides what a spawn passes, and pstack picks the model and effort for each spawn. The agents load in new Codex sessions.
- Hooks. pstack's hooks keep `poteto-mode` on through later turns and compaction, and Codex runs a hook only after the user trusts it. The Codex TUI asks about new or changed hooks when it starts. Tell the user to choose "Trust all and continue" there, or to run `/hooks`, and to do it again after each pstack update. A project install's hooks also need the project trusted, or Codex ignores its `.codex/hooks.json`. The TUI asks on the first start in the project, and `codex exec --trust` saves it.

## Paths

| Cursor | Codex |
| --- | --- |
| `.cursor/skills/`, `~/.cursor/skills/` | `.agents/skills/`, `~/.agents/skills/` |
| `~/.cursor/plugins/`, `.cursor-plugin/plugin.json` | `~/.codex/plugins/cache/<marketplace>/pstack/<version>/`, `.codex-plugin/plugin.json` |
| `.cursor/rules/*.mdc`, always-applied rules | `AGENTS.md`. Codex never reads `.mdc` files. The model rule is the exception. See Models. |
| `https://github.com/cursor/plugins/blob/main/pstack/<path>` | `<pstack>/<path>` when that file exists. Read the local copy and never fetch it. Give the user the URL when they need a link. |
| Transcripts in `~/.cursor/projects/<slug>/agent-transcripts/` | `~/.codex/sessions/YYYY/MM/DD/rollout-<timestamp>-<id>.jsonl`. The first line is `session_meta` and holds `cwd`. Read only files whose `cwd` is this workspace. |
| `.cursor/worktrees/` | `~/.codex/worktrees/` for Codex app worktrees. `git worktree list` is the source of truth. |
| The agent's store, "the root agent's store (path in the system prompt)" | `~/.pstack/store/<slug>/`, one folder per run or program, where `<slug>` names the work. Create it on first use. |
| Install steps: `/add-plugin pstack`, Customize in the sidebar, `cursor/plugins` and `pstack@cursor-plugins`, and the note that other tools may not run the workflow skills | This port is [jiroamato/pstack](https://github.com/jiroamato/pstack). It installs with `npx @jiroamato/pstack install`, or as a plugin: `claude plugin marketplace add jiroamato/pstack`, then `claude plugin install pstack@pstack-plugins`, in Claude Code, `codex plugin marketplace add jiroamato/pstack`, then `codex plugin add pstack@pstack-plugins`, in Codex, and `agy plugin install https://github.com/jiroamato/pstack` in Antigravity. Its workflow skills, models, and the always-on mode run in all three through these adapters. |

## Cursor-only features

Codex has no Cursor Automations, Bugbot, Cursor cloud agents, built-in PR tool, built-in `/loop`, or `/visualize`. When a step needs one, put one line in your reply, `Skipped in Codex: <step>. <reason>.`, then go on to the next step. Do not stop, ask, or retry. When a later step needs what the skipped step made, such as a URL or a key, leave a placeholder and name it in the line.

| Cursor | Codex |
| --- | --- |
| Cursor Automations: routines, `update_state` routine calls, `api2.cursor.sh/automations` webhooks, routine wakes, and `SendToUser` secret requests | Skip with the line. This port's `make-bot-ui` wakes a ChatGPT Dot through Slack instead. Follow it as written. |
| Bugbot | Bugbot comments on a GitHub PR are ordinary review threads, so triage them with the forge command that the step gives. Skip a step that starts, waits for, or configures Bugbot when the PR has no Bugbot check or comment. |
| Cursor cloud agents | `environment: "cloud"` maps to a worktree, as in Subagent fields. Skip a step that needs the cloud agent itself. |
| A built-in PR tool | Use the forge command that the step gives, such as `gh pr create`. That is not a skip, so write no line. |
| `/loop`, `/loop until X`, `/loop 1h` | Poll inside the turn with a shell loop, such as `until <check>; do sleep 300; done`, or spawn an agent that watches the event and reports. For a schedule that outlives the session, the Codex app's Automations. |
| `/visualize`, a chart | Draw a Mermaid diagram, or render the chart to an SVG or PNG with a script and give its absolute path. In T3 Code, render it with `html_preview`, then `html_render`. |
| The image-generation tool | An image-generation tool or skill when the session lists one. Otherwise draw the picture as an SVG or a Mermaid diagram and give its absolute path. |
| A Custom Mode, Option+Enter or Alt+Enter, keeping `/poteto-mode` on for the whole chat | pstack's hooks do this once the user has trusted them. The command alone turns the mode on, with no key to hold, and the user does not repeat it for each new task. One `$poteto-mode` turns the mode on for the rest of the session. Each later prompt then arrives with a reminder that the mode is on, and after a compaction the hooks put back the text of `poteto-mode`, this adapter, and the playbooks the session opened. The user ends it with `$poteto-mode off`. In a plugin install both are `$pstack:poteto-mode`. |
| A playbook step that says to delegate, or to spawn an agent | Spawn it, however small the change. Codex spawns a sub-agent only when the user, `AGENTS.md`, or a skill asks for one, and the playbook step is that ask. |
| A step the Codex sandbox blocks, such as `git commit` under `workspace-write` | Skip with the line, and name the command the user must run or approve. |

## T3 Code

When the session lists `delegate_task`, T3 Code's own instructions say which provider runs a model, and they win over the rows above.

- pstack uses one Gemini model, `gemini-4-neon`. A `gemini-*` slug runs on it at the slug's effort, and never on another Gemini model.
- Fast mode follows the session. `orchestrator_capabilities` gives the session's own options in `inheritedOptions`. The session is in fast mode when they have `fastMode` with the value `true`, or `serviceTier` with a value other than `default`. Only then, turn on the fast option of each child whose model lists one, which is `fastMode: true` or `serviceTier: "priority"`. In every other case set that option off, with `fastMode: false` or `serviceTier: "default"`, and run a `-fast` slug as the same slug without `-fast`.
- When no provider can run `gemini-4-neon`, a `gemini-*` slug, and a `grok-*` slug that no provider can run, take the first model that is not Gemini from the first provider that is not Claude and can run a child, at the slug's effort. With no such provider, the rows above apply.
- `delegate_task` takes no agent type. So in a seat that T3 Code runs, the task's `worker.md` line is followed, for `poteto-agent`, by "Read `<pstack>/skills/poteto-mode/SKILL.md` in full before any work", and for `comment-sicko`, by the body of its agent file, each with absolute paths.
