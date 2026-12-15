# pstack in Claude Code

pstack skills use Cursor names. In Claude Code, read this file once per session, then map each Cursor name in a skill with the tables below. `<pstack>` means the folder that holds `skills/` and `docs/`. `~/.claude` means `$CLAUDE_CONFIG_DIR` when that variable is set. If a Cursor field has no row, drop it and say so. Never pass a field or value the tool schema rejects.

## Tools

| Cursor | Claude Code |
| --- | --- |
| `Task` | `Agent` |
| `AskQuestion` | `AskUserQuestion`. When the session has none, as in `-p` mode, ask in plain text, or under an autonomy grant make the call and say what you chose. |
| Open a todolist, or copy steps into the todolist tool | `TaskCreate` for each step, then `TaskUpdate` as each one starts and ends. Load them with `ToolSearch` when they are deferred. With no task tools, use `TodoWrite` if the session offers it. With neither, keep the list in your reply and update it at each phase. |
| Run another pstack skill (`/name` or "the **name** skill") | `Read` `<pstack>/skills/<name>/SKILL.md` and follow it. The `Skill` tool refuses most pstack skills. When you tell the user to type it, write `/pstack:<name>`. |
| `Grep`, `Glob` | `Bash` with `rg` when the session has no `Grep` or `Glob`. |

## Subagent fields

| Cursor | Claude Code |
| --- | --- |
| `subagent_type: generalPurpose` | `subagent_type: "general-purpose"` |
| `poteto-agent`, `comment-sicko` | `pstack:poteto-agent`, `pstack:comment-sicko`. Their files are in `<pstack>/agents/claude/` in a plugin install, and in `.claude/agents/` or `~/.claude/agents/` in a copied install. A `comment-sicko` brief also gives the absolute path of `<pstack>/skills/why/SKILL.md`, since it runs `/why` and its skill list hides that skill. |
| The `model:` line in `poteto-agent`'s file | It is `inherit`, so the agent runs on the session model unless the spawn passes one. Pass `model` and `effort` on every `Agent` call that spawns `pstack:poteto-agent`, mapped with the Models table. |
| `readonly: true` | `subagent_type: "Explore"` for a seat that explores and explains, as in `how`. A seat that judges or reviews, such as the arena judge, takes `general-purpose`, since `Explore` reads excerpts to locate code and does not review it. Either way the brief also says "do not edit files", since `Explore` keeps `Bash`, and you check `git status` afterward. |
| `readonly: false` | `general-purpose`. It keeps the session's MCP servers. |
| `environment: "cloud"` | `isolation: "worktree"`. Name the branch or commit the worker checks out. |
| `environment: "local"` | Omit. |
| `cloud_base_branch: <b>` | Tell the worker to fetch `<b>` and check it out first. |
| `run_in_background: true` | Omit. Subagents run in the background by default and notify you when they finish. |
| `resume` | `SendMessage` to the agent's id or name, which keeps its context. Load it with `ToolSearch` when it is deferred. With no `SendMessage`, spawn a new agent and paste the earlier result into its brief. |
| `file_attachments` | List the paths in the brief. |

## Models

| Cursor | Claude Code |
| --- | --- |
| `claude-<family>-<version>-<effort>[-fast]`, such as `claude-opus-5-5-xhigh` | `model: "opus"` and `effort: "xhigh"`. `model` takes only `opus`, `sonnet`, `haiku`, `fable`. Drop `-fast`. `Agent` has no fast option, so pass nothing for fast mode. In T3 Code, see [T3 Code](#t3-code). |
| A `gemini-*` or other non-Claude slug | Omit `model` so the agent runs on the session model, and say so. |
| `auto` or `inherit-parent` | Omit `model`. `poteto-agent` already runs on the session model, so where a skill says to spawn `generalPurpose` for these values, still spawn `poteto-agent`. |
| The `pstack-models.mdc` rule, `~/.cursor/rules/pstack-models.mdc` | `~/.claude/rules/pstack-models.md`. Claude Code loads it into every new session, so its role lines are already in context. If they are not, read the file. If the file or the role's line is missing, use the skill's default slug. |
| A role value `<model> <effort>`, such as `opus high` | `model: "opus"` and `effort: "high"`. |

## setup-pstack

Claude Code loads every `.md` file in `~/.claude/rules/` into each new session, so `setup-pstack` writes its rule there. Follow its steps with these changes:

- Detect. The detected models are the `model` values that the `Agent` tool schema lists, each with an effort from its `effort` values. Write a real model as `<model> <effort>`, such as `opus xhigh`. The effort is the last token, so the budget step works as written.
- Load. If `~/.claude/rules/pstack-models.md` is missing and `~/.pstack/models.md` exists, an older version of this port wrote it. Read its `## claude-code` section as the current choices, and tell the user the old file can be deleted.
- Defaults. Map each default slug with the rows above: `claude-opus-5-5-xhigh` is `opus xhigh`, `claude-opus-5-5-high` is `opus high`, `claude-fable-5-2-high` is `fable high`, and `gemini-4-neon-xhigh` is `inherit-parent`.
- T3 Code. When the session lists `delegate_task`, the detected models also include the models that `orchestrator_capabilities` lists for other providers, except Gemini models other than `gemini-4-neon`. Write one as `<model> <effort>`, such as `gpt-6.2-sol xhigh`. The default for `gemini-4-neon-xhigh` is then the model that [T3 Code](#t3-code) gives it, not `inherit-parent`.
- Write. Write `~/.claude/rules/pstack-models.md` with no frontmatter, then the comment lines, the `# defaults: 3` line, the `# budget` line, and one line per role from step 5. Overwrite the whole file. Never put the role lines in `CLAUDE.md` or `AGENTS.md`.

## Paths

| Cursor | Claude Code |
| --- | --- |
| `.cursor/skills/`, `~/.cursor/skills/` | `.claude/skills/`, `~/.claude/skills/` |
| `~/.cursor/plugins/`, `.cursor-plugin/plugin.json` | `~/.claude/plugins/`, `.claude-plugin/plugin.json` |
| `.cursor/rules/*.mdc`, always-applied rules | `CLAUDE.md`, or `AGENTS.md` when no `CLAUDE.md` exists. Claude Code never reads `.mdc` files. The model rule is the exception. See Models. |
| `https://github.com/cursor/plugins/blob/main/pstack/<path>` | `<pstack>/<path>` when that file exists. The plugin ships the skills, `docs/guide/`, and `README.md`. Read the local copy and never fetch it. Give the user the URL when they need a link. |
| Transcripts in `~/.cursor/projects/<slug>/agent-transcripts/` | `~/.claude/projects/<slug>/<session>.jsonl`. The slug is the workspace path with each `/` and `.` changed to `-`, so `/Users/you/proj` is `-Users-you-proj`. The newest `.jsonl` directly in that folder is the current session. Its `<session>/subagents/` folder holds subagent transcripts. Read only this workspace's folder. |

## Cursor-only features

Claude Code has no Cursor Automations, Bugbot, Cursor cloud agents, or built-in PR tool. When a step needs one, put one line in your reply, `Skipped in Claude Code: <step>. <reason>.`, then go on to the next step. Do not stop, ask, or retry. When a later step needs what the skipped step made, such as a URL or a key, leave a placeholder and name it in the line.

| Cursor | Claude Code |
| --- | --- |
| Cursor Automations: routines, `update_state` routine calls, `api2.cursor.sh/automations` webhooks, routine wakes, and `SendToUser` secret requests | Skip with the line. |
| Bugbot | Bugbot comments on a GitHub PR are ordinary review threads, so triage them with the forge command that the step gives. Skip a step that starts, waits for, or configures Bugbot when the PR has no Bugbot check or comment. |
| Cursor cloud agents | `environment: "cloud"` maps to a worktree, as in Subagent fields. Skip a step that needs the cloud agent itself, such as its dashboard status or its own machine. |
| A built-in PR tool | Use the forge command that the step gives, such as `gh pr create`. That is not a skip, so write no line. |

## This port

Rows that [jiroamato/pstack](https://github.com/jiroamato/pstack) adds for names the tables above do not cover.

| Cursor | Claude Code |
| --- | --- |
| `cursor-team-kit` skills: `deslop`, `control-ui`, `control-cli` | They ship with pstack. Read `<pstack>/skills/<name>/SKILL.md` and follow it, as for any pstack skill. |
| Cursor's built-in `create-skill` | The `skill-creator` skill when the session lists it. Otherwise follow the Authoring a skill playbook and check the frontmatter and links by hand. |
| The agent's store, "the root agent's store (path in the system prompt)" | `~/.pstack/store/<slug>/`, one folder per run or program, where `<slug>` names the work. Create it on first use. Workers on this machine can read it. |
| `/loop`, `/loop until X`, `/loop 1h` | When a step tells you to drive work under `/loop`, keep the turn alive instead. Run the check in a background `Bash` call or with `Monitor`, and go on when it reports. For a wait that outlives the turn, use `ScheduleWakeup` or `CronCreate` when the session lists them. When you tell the user to type it, write `/loop <prompt>`, or `/goal <condition>` for "until X". |
| `/visualize`, a chart | Draw a Mermaid diagram, or render the chart to an SVG or PNG with a script and give its absolute path. In T3 Code, render it with `html_preview`, then `html_render`. |
| The image-generation tool | An image-generation tool or skill when the session lists one. Otherwise draw the picture as an SVG or a Mermaid diagram and give its absolute path. |
| A Custom Mode, Option+Enter or Alt+Enter, keeping `/poteto-mode` on for the whole chat | pstack's hooks do this. The command alone turns the mode on, with no key to hold, and the user does not repeat it for each new task. One `/pstack:poteto-mode` turns the mode on for the rest of the session. Each later prompt then arrives with a reminder that the mode is on, and after a compaction the hooks put back the text of `poteto-mode`, this adapter, and the playbooks the session opened. The user ends it with `/pstack:poteto-mode off`. Never start the session as `poteto-agent`. |
| A playbook step that says to delegate, or to spawn an agent | Spawn it, however small the change. The `Agent` tool's own advice to do small work yourself is for a session with no playbook. |
| `.cursor/worktrees/` | `.claude/worktrees/<name>/` for `isolation: "worktree"` agents. `git worktree list` is the source of truth. |
| The `make-bot-ui` webhook routine and Grok Bot | This port's `make-bot-ui` wakes a Claude Code session over a channel. Follow it as written. No skip line. |
| Transcript slugs on Windows | Every character other than a letter or digit becomes `-`, so `C:\Users\you\proj` is `C--Users-you-proj`. |
| A different vendor, "never from the parent's vendor" | Every `Agent` model is Claude, so no seat is from another vendor. Treat `opus`, `sonnet`, `haiku`, `fable`, and `mythos` as the families, run the first entry from another family, and say the vendor check did not run. In T3 Code another vendor can run. See [T3 Code](#t3-code). |
| `setup-pstack`, task tools | Claude Code leaves `TaskCreate` and `TaskUpdate` out on its newer models unless `CLAUDE_CODE_ENABLE_TODO_TOOLS` is `1`. After the Write step, read `~/.claude/settings.json`. If `env.CLAUDE_CODE_ENABLE_TODO_TOOLS` is missing, add it with the value `"1"`, keep every other key, and tell the user it applies to new sessions. A copied install already set it. |
| A copied install (`npx @jiroamato/pstack`) | `<pstack>/skills/` is the skills folder that holds this skill, such as `~/.claude/skills/`. `<pstack>/docs/` and `<pstack>/README.md` are in the `pstack/` folder beside it, such as `~/.claude/pstack/docs/`. Names are bare: `/poteto-mode`, `poteto-agent`, `comment-sicko`. |
| Install steps: `/add-plugin pstack`, Customize in the sidebar, `cursor/plugins` and `pstack@cursor-plugins`, and the note that other tools may not run the workflow skills | This port is [jiroamato/pstack](https://github.com/jiroamato/pstack). It installs with `npx @jiroamato/pstack install`, or as a plugin: `claude plugin marketplace add jiroamato/pstack`, then `claude plugin install pstack@pstack-plugins`, in Claude Code, `codex plugin marketplace add jiroamato/pstack`, then `codex plugin add pstack@pstack-plugins`, in Codex, and `agy plugin install https://github.com/jiroamato/pstack` in Antigravity. Its workflow skills, models, and the always-on mode run in all three through these adapters. |

## T3 Code

When the session lists `delegate_task`, T3 Code's own instructions say which provider runs a model, and they win over the rows above.

- pstack uses one Gemini model, `gemini-4-neon`. A `gemini-*` slug runs on it at the slug's effort, and never on another Gemini model.
- Fast mode follows the session. `orchestrator_capabilities` gives the session's own options in `inheritedOptions`. The session is in fast mode when they have `fastMode` with the value `true`, or `serviceTier` with a value other than `default`. Only then, turn on the fast option of each child whose model lists one, which is `fastMode: true` or `serviceTier: "priority"`. In every other case set that option off, with `fastMode: false` or `serviceTier: "default"`, and run a `-fast` slug as the same slug without `-fast`.
- When no provider can run `gemini-4-neon`, a `gemini-*` slug, and a `grok-*` slug that no provider can run, take the first model that is not Gemini from the first provider that is not Claude and can run a child, at the slug's effort. With no such provider, the rows above apply.
- `delegate_task` takes no agent type. So in a seat that T3 Code runs, the task's `worker.md` line is followed, for `poteto-agent`, by "Read `<pstack>/skills/poteto-mode/SKILL.md` in full before any work", and for `comment-sicko`, by the body of its agent file, each with absolute paths.
