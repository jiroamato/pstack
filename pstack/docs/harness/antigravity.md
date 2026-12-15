# pstack in Antigravity

pstack skills use Cursor names. In Antigravity, read this file once per session, then map each Cursor name in a skill with the tables below. `<pstack>` means the folder that holds `skills/` and `docs/`, which is `~/.gemini/config/plugins/pstack/` in a plugin install, or `.agents/plugins/pstack/` for a workspace plugin. In a copied install (`npx @jiroamato/pstack`), `<pstack>/skills/` is the skills folder that holds the skill, such as `~/.gemini/config/skills/` or `.agents/skills/`, and `<pstack>/docs/` and `<pstack>/README.md` are in the `pstack/` folder beside it. `~/.gemini` means `$GEMINI_HOME` when that variable is set, as it is in T3 Code. If a Cursor field has no row, drop it and say so. Never pass a field or value the tool schema rejects.

## Tools

| Cursor | Antigravity |
| --- | --- |
| `Task` | `invoke_subagent`. Each call starts one subagent from its `Prompt`, without your history. Subagents run in the background, and each one's final report wakes you when it finishes. Start several in one turn to run them in parallel. To wait, end your turn, and keep waiting until every one you started has reported. |
| `AskQuestion` | `ask_question`, with `is_multi_select` when more than one choice can apply. When the session has none, ask in plain text, or under an autonomy grant make the call and say what you chose. |
| Open a todolist, or copy steps into the todolist tool | `update_steps`, one entry per step, and set each step's status as it starts and ends. Each call sends the whole list, which holds at most 12 steps, so fold sub-steps into their step. With no `update_steps`, keep the list in your reply and update it at each phase. |
| Run another pstack skill (`/name` or "the **name** skill") | Read `<pstack>/skills/<name>/SKILL.md` and follow it. Most pstack skills set `disable-model-invocation`, so they are not in your skill list. When you tell the user to type it, write `/<name>`. Antigravity names a plugin skill without the plugin. |
| `Grep`, `Glob` | `grep_search` and `find_by_name` when the session lists them. Otherwise `run_command` with `rg`. |
| `cursor-team-kit` skills: `deslop`, `control-ui`, `control-cli` | They ship with pstack. Read `<pstack>/skills/<name>/SKILL.md` and follow it. |
| The **swarm** skill | pstack's, at `<pstack>/skills/swarm/SKILL.md`, which fans out with `invoke_subagent`. Antigravity's own `swarm` tool and `/swarm` command are a different feature, so never call them for it. When you tell the user how to start it, say "use the pstack swarm skill", since `/swarm` can open Antigravity's own. |
| Cursor's built-in `create-skill` | Follow the Authoring a skill playbook, and check the frontmatter and links by hand. Antigravity's built-in `agy-customizations` skill documents the skill format. |

## Subagent fields

| Cursor | Antigravity |
| --- | --- |
| Every spawn | `invoke_subagent` with `TypeName`, `Role`, and `Prompt`. `Role` is a two to five word job title that tells parallel agents apart. |
| `subagent_type: generalPurpose` | `TypeName: "self"`, a copy of you with your tools and none of your history. |
| `poteto-agent`, `comment-sicko` | `TypeName: "poteto-agent"`, `TypeName: "comment-sicko"`. The plugin and a copied install both ship them, in `<pstack>/agents/` for the plugin, and in `.agents/agents/` or `~/.gemini/config/agents/` for a copied install. A `comment-sicko` brief also gives the absolute path of `<pstack>/skills/why/SKILL.md`, since it runs `/why` and its skill list hides that skill. |
| The `model:` line in `poteto-agent`'s file | It is `inherit`. Omit `Model` on each spawn, as the Models table says. |
| `readonly: true` | `TypeName: "research"`, which runs in a read-only sandbox with no network. The brief also says "do not edit files", and you check `git status` afterward. A read-only task that needs the network, such as one that runs `gh`, takes `TypeName: "self"` with the same brief. |
| `readonly: false` | `TypeName: "self"`. |
| `environment: "cloud"` | `Workspace: "branch"`, a git worktree of the workspace. Name the branch or commit the worker checks out, and have it report its worktree path and branch. Read or merge its work before you stop it, since stopping a subagent deletes its worktree. If `Workspace: "branch"` fails, such as on a long Windows path or outside git, create a worktree at a short path with `git worktree add` (or a folder under `/tmp`) and pass its path with default `Workspace`. |
| `environment: "local"` | Omit `Workspace`. |
| `cloud_base_branch: <b>` | Tell the worker to fetch `<b>` and check it out first. |
| `run_in_background: true` | Omit. Every subagent runs in the background. |
| `resume` | `send_message` to the subagent's conversation id. It wakes an idle subagent with its context intact. `manage_subagents` lists and stops subagents. |
| `file_attachments` | List the paths in the brief. |

## Models

| Cursor | Antigravity |
| --- | --- |
| A `claude-*`, `gpt-*`, or `grok-*` slug | `invoke_subagent` takes no model name. Omit `Model` so the agent runs on the session model, and say so. In T3 Code another provider can run it. See [T3 Code](#t3-code). |
| A `gemini-*` slug | pstack uses one Gemini model, Gemini 4 Neon, and expects the session to run on it, as an Antigravity Ultra session can. Omit `Model` so the agent runs on the session model. When the session runs another model, say which model ran. Never pass `pro`, `flash`, or `flash_lite`. Antigravity's server picks the Gemini model behind each tier. |
| The effort or `-fast` in a slug, such as the `xhigh` in `claude-opus-5-5-xhigh` | Drop it. `invoke_subagent` takes no effort and no fast option. In T3 Code, see [T3 Code](#t3-code). |
| `auto` or `inherit-parent` | Omit `Model`, which means `inherit`. `poteto-agent` already runs on the session model, so where a skill says to spawn `generalPurpose` for these values, still spawn `TypeName: "poteto-agent"`. |
| A role value `<model> <effort>`, such as `gemini-4-neon xhigh` | Map `<model>` with the rows above, and drop the effort. |
| The `pstack-models.mdc` rule, `~/.cursor/rules/pstack-models.mdc` | `~/.gemini/config/rules/pstack-models.md`. Antigravity rereads it before every turn, so its role lines are already in context. If they are not, read the file. If the file or the role's line is missing, use the skill's default slug. |
| "A different vendor", "never from the parent's vendor" | Every seat runs on the session model, so no seat is from another vendor. Run the judge on the session model and say the vendor check did not run. In T3 Code another vendor can run. See [T3 Code](#t3-code). |

## setup-pstack

Antigravity rereads every rule in `~/.gemini/config/rules/` before each turn, so `setup-pstack` writes its rule there. Follow its steps with these changes:

- Detect. `invoke_subagent` takes no model name, so every role runs on the session model. The detected model is `gemini-4-neon`, at `low`, `medium`, `high`, or `xhigh`. Write it as `gemini-4-neon <effort>`. The effort is the last token, so the budget step works as written. Outside T3 Code every seat runs at the session's effort, so tell the user that the budget changes only the seats T3 Code runs.
- Defaults. Map each default slug with the Models rows: a `claude-*` default is `inherit-parent`, and `gemini-4-neon-xhigh` is `gemini-4-neon xhigh`.
- T3 Code. When the session lists `delegate_task`, the detected models also include the models that `orchestrator_capabilities` lists for other providers, except Gemini models other than `gemini-4-neon`. Write one as `<model> <effort>`, such as `claude-opus-5-5 xhigh`. A default slug keeps its own model when a provider can run it.
- Write. Write `~/.gemini/config/rules/pstack-models.md`. Open it with this frontmatter in place of Cursor's, then the comment lines, the `# defaults: 3` line, the `# budget` line, and one line per role from step 5. Overwrite the whole file. Never put the role lines in `AGENTS.md` or `GEMINI.md`.

  ```
  ---
  trigger: always_on
  description: pstack per-role model choices (overrides skill defaults)
  ---
  ```

- Agents. The plugin ships `poteto-agent` and `comment-sicko`, and a copied install put them in `.agents/agents/` or `~/.gemini/config/agents/`, so there is nothing to copy.

## Paths

| Cursor | Antigravity |
| --- | --- |
| `.cursor/skills/`, `~/.cursor/skills/` | `.agents/skills/`, `~/.gemini/config/skills/`. Use `~/.gemini/config/skills/` for personal skills so the App, CLI, and IDE all find them; the CLI also reads `~/.gemini/antigravity-cli/skills/` and `~/.gemini/skills/`, not `~/.agents/skills/`. Antigravity finds a skill only directly inside `skills/`, so a new skill goes in `skills/<name>/`, never in a category folder. |
| `~/.cursor/plugins/`, `.cursor-plugin/plugin.json` | `~/.gemini/config/plugins/`, `.antigravity-plugin/plugin.json`. A plugin's skills sit under `~/.gemini/config/plugins/<name>/` or `.agents/plugins/<name>/`, so a step about `plugins/cache/` means those folders. |
| `.cursor/rules/*.mdc`, always-applied rules | `AGENTS.md` or `GEMINI.md`, or a `rules/*.md` file with `trigger: always_on` in `.agents/` or `~/.gemini/config/`. Antigravity never reads `.mdc` files. |
| `https://github.com/cursor/plugins/blob/main/pstack/<path>` | `<pstack>/<path>` when that file exists. Read the local copy and never fetch it. Give the user the URL when they need a link. |
| Transcripts in `~/.cursor/projects/<slug>/agent-transcripts/` | `~/.gemini/antigravity-cli/brain/<conversation-id>/.system_generated/logs/transcript.jsonl` for the CLI, with `antigravity/` in place of `antigravity-cli/` for the app and `antigravity-ide/` for the IDE. T3 Code keeps them under `antigravity-acp/` in its own Antigravity folder. Each line is one step with a `type`, such as `USER_INPUT` or `PLANNER_RESPONSE`, and `transcript_full.jsonl` beside it holds what the compact file truncates. To find this workspace's conversations, search the transcripts for its path with `rg --hidden`, since `.system_generated/` is hidden. On Windows, double each backslash in the path, as the JSON escapes it. |
| `.cursor/worktrees/` | `git worktree list` is the source of truth. A `Workspace: "branch"` subagent works in its own copy. |
| The agent's store, "the root agent's store (path in the system prompt)" | `~/.pstack/store/<slug>/`, one folder per run or program, where `<slug>` names the work. Create it on first use. |
| Install steps: `/add-plugin pstack`, Customize in the sidebar, `cursor/plugins` and `pstack@cursor-plugins`, and the note that other tools may not run the workflow skills | This port is [jiroamato/pstack](https://github.com/jiroamato/pstack). It installs with `npx @jiroamato/pstack install`, or as a plugin: `claude plugin marketplace add jiroamato/pstack`, then `claude plugin install pstack@pstack-plugins`, in Claude Code, `codex plugin marketplace add jiroamato/pstack`, then `codex plugin add pstack@pstack-plugins`, in Codex, and `agy plugin install https://github.com/jiroamato/pstack` in Antigravity. Its workflow skills, models, and the always-on mode run in all three through these adapters. |

## Cursor-only features

Antigravity has no Cursor Automations, Bugbot, Cursor cloud agents, or built-in PR tool. When a step needs one, put one line in your reply, `Skipped in Antigravity: <step>. <reason>.`, then go on to the next step. Do not stop, ask, or retry. When a later step needs what the skipped step made, such as a URL or a key, leave a placeholder and name it in the line.

| Cursor | Antigravity |
| --- | --- |
| Cursor Automations: routines, `update_state` routine calls, `api2.cursor.sh/automations` webhooks, routine wakes, and `SendToUser` secret requests | Skip with the line. This port's `make-bot-ui` wakes a ChatGPT Dot through Slack instead. Follow it as written. |
| Bugbot | Bugbot comments on a GitHub PR are ordinary review threads, so triage them with the forge command that the step gives. Skip a step that starts, waits for, or configures Bugbot when the PR has no Bugbot check or comment. |
| Cursor cloud agents | `environment: "cloud"` maps to `Workspace: "branch"`, as in Subagent fields. Skip a step that needs the cloud agent itself. |
| A built-in PR tool | Use the forge command that the step gives, such as `gh pr create`. That is not a skip, so write no line. |
| `/loop`, `/loop until X`, `/loop 1h` | When a step tells you to drive work under `/loop`, set a timer with `schedule` and end the turn: a delay with a condition for "until X", or a cron expression for a repeat such as `1h`. It wakes this conversation when it fires. Never wait with a shell sleep. A watcher that blocks, such as `watch-pr`, can run in the background through `run_command`. When you tell the user to type it, write `/goal <condition>` for "until X", and `/schedule` for a repeat. |
| `/visualize`, a chart | Draw a Mermaid diagram, or render the chart to an SVG or PNG with a script and give its absolute path. In T3 Code, render it with `html_preview`, then `html_render`. |
| The image-generation tool | `generate_image` when the session lists it, or `invoke_subagent` with `TypeName: "image-generator"`. |
| A Custom Mode, Option+Enter or Alt+Enter, keeping `/poteto-mode` on for the whole chat | pstack's hooks do this. The command alone turns the mode on, with no key to hold, and the user does not repeat it for each new task. One `/poteto-mode` turns the mode on for the rest of the conversation. Each later prompt arrives with a reminder that the mode is on and any open `update_steps` items, after a compaction the hooks put back the text of `poteto-mode`, this adapter, the playbooks the conversation opened, and its open steps, and each `invoke_subagent` prompt (including nested subagents) starts with `worker.md`. The user ends it with `/poteto-mode off`. Never start a conversation as `poteto-agent`. |
| A playbook step that says to delegate, or to spawn an agent | Spawn it, however small the change. |

## T3 Code

When the session lists `delegate_task`, T3 Code's own instructions say which provider runs a model, and they win over the rows above.

- pstack uses one Gemini model, `gemini-4-neon`. A `gemini-*` slug runs on it at the slug's effort, and never on another Gemini model.
- Fast mode follows the session. `orchestrator_capabilities` gives the session's own options in `inheritedOptions`. The session is in fast mode when they have `fastMode` with the value `true`, or `serviceTier` with a value other than `default`. Only then, turn on the fast option of each child whose model lists one, which is `fastMode: true` or `serviceTier: "priority"`. In every other case set that option off, with `fastMode: false` or `serviceTier: "default"`, and run a `-fast` slug as the same slug without `-fast`.
- When no provider can run `gemini-4-neon`, a `gemini-*` slug, and a `grok-*` slug that no provider can run, take the first model that is not Gemini from the first provider that is not Claude and can run a child, at the slug's effort. With no such provider, the rows above apply.
- `delegate_task` takes no agent type. So in a seat that T3 Code runs, the task's `worker.md` line is followed, for `poteto-agent`, by "Read `<pstack>/skills/poteto-mode/SKILL.md` in full before any work", and for `comment-sicko`, by the body of its agent file, each with absolute paths.
