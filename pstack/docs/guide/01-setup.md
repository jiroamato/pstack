# Set up pstack

In this page you install the plugin, pick which models pstack uses, and run your first task. Setup is one command plus a short conversation.

## Install the plugin

pstack installs as a plugin on Claude Code and on Codex, or copies into a skills directory with npx. Pick one.

The quick way, from a shell:

```bash
npx @jiroamato/pstack
```

It asks which agent (Claude Code or Codex) and where (this project or your home directory), then copies the skills and the two agents there. Re-run it to update, `npx @jiroamato/pstack uninstall` to remove. Installed this way the skills keep their bare names, so on Claude Code you type `/poteto-mode`.

Or as a plugin, which the tool updates for you. Claude Code, from a shell:

```bash
claude plugin marketplace add jiroamato/pstack
claude plugin install pstack@pstack-plugins
```

Codex, from a shell:

```bash
codex plugin marketplace add jiroamato/pstack
codex plugin add pstack
```

Start a new session afterwards. On Claude Code the plugin's skills are namespaced, so type `/pstack:poteto-mode`. On Codex type `$poteto-mode`. The rest of this guide writes `/poteto-mode` for both.

## Pick your models

Run:

```text
/setup-pstack
```

[`/setup-pstack`](../../skills/setup-pstack/SKILL.md) detects the models you have access to, asks for a reasoning budget, shows you each role (code delegates, judgment, the review panels), and asks what you want. Answer the questions. It writes `~/.pstack/models.md`, a small file every pstack skill reads. It has one section per harness.

On Codex the defaults run at `high` reasoning, the same as the `medium` budget. `unlimited` and `large` lift each model to `max` and `xhigh`. `small` lowers the reasoning and spends fewer tokens. On Claude Code effort is a session setting, so the budget tells you which `/effort` level to set instead of rewriting the roles.

You only override what you care about. A role with no line in the file keeps the skill's default. To restore a default, delete that role's line. A rerun of `/setup-pstack` keeps any role whose model differs from the default. When a default changes, a file written before the change still pins the old default, so delete those role lines, or delete the file, then run `/setup-pstack` again.

You might be wondering what happens if you use Auto. Set a role to `inherit-parent` or `auto` and pstack omits the subagent `model` field, so the subagent inherits your parent chat model. Both values mean the same thing, and neither is a model slug. For a panel role the value is a list, and one subagent runs per entry, so the list length sets the panel size. Setup also configures `swarm workers`, the default model for every `/swarm` worker unless a race names a model for each arm.

## Accept the verification offers, or don't

At the end of setup, `/setup-pstack` looks for a way to prove app behavior in your project, either a `verify-*` skill or an existing harness. If it finds neither, it offers once to generate one with [`/create-verification-skill`](../../skills/create-verification-skill/SKILL.md).

Say yes and it writes `verify-<app>/` into the project skills directory (`.claude/skills/` on Claude Code, `.agents/skills/` on Codex), a project-local skill that teaches agents to drive your app the way a user does. It proves the skill works once before handing it over. Say no and setup moves on. You can run `/create-verification-skill` yourself any time. [Verify and ship](./06-verify-and-ship.md#create-a-project-verification-skill) covers it in depth.

If you're new to pstack, say yes. An agent that can check its own work keeps going until the check passes. An agent that can't hands every result back to you to check by hand. Of everything in this guide, the verification skill pays off the most.

Then setup offers once to generate a formal verification skill with [`/create-formal-verification-skill`](../../skills/create-formal-verification-skill/SKILL.md), unless the project already has one. Tests check the cases someone thought to write. A formal verification skill checks one key property of your code, such as "a job never runs twice at once", in every case within a stated scope. Say yes when your code has concurrency, retries, a state machine, or a parser, where a bug is costly and tests rarely reach the case that breaks. Otherwise say no, and run it later if that changes. [Verify and ship](./06-verify-and-ship.md#prove-a-property-with-a-formal-verification-skill) covers it.

After setup, start a new chat. The models file applies to new sessions.

## Keep the cost in check

pstack spends extra tokens on subagents and review panels. That's the price of the rigor. To spend fewer:

- Rerun `/setup-pstack` and pick a smaller reasoning budget or cheaper models. A strong model in the main chat with cheaper, faster models in the code roles is a good split.
- Set a role to `auto` or `inherit-parent` so it runs on the chat's own model.
- Shorten a panel list. Each entry runs one subagent.
- Save `/poteto-mode` for work that needs rigor. A small, obvious edit doesn't.

## Run your first task

Pick something real but small, and describe it the way you'd describe it to a colleague:

```text
/poteto-mode add a --json flag to this command. text output stays byte-identical. verify both.
```

Watch the todo list. Its first items are the matched playbook's steps copied in, the Feature playbook for this prompt. If `/poteto-mode` skips a step, the step stays in the list with `skip: <reason>`, so you can see what it chose not to do.

From here you can type normal follow-ups. To keep `/poteto-mode` on for the whole session, follow the harness **keep the mode on** row in the [`pstack-harness`](../../skills/pstack-harness/SKILL.md) skill. On Claude Code, add one line to your `CLAUDE.md`: "Apply the pstack:poteto-mode skill to any non-trivial task." On Codex, add the same line with `$poteto-mode` to `AGENTS.md`. Typing the skill once attaches it to that message, and its content stays in context, but a fresh task may not re-match a playbook.

Next: [Route work through `/poteto-mode`](./02-poteto-mode.md).
