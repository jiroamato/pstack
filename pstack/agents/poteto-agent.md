---
name: poteto-agent
description: Delegate subagent for code-writing and helper tasks spawned during a `/poteto-mode` run. Use for delegates, not as the runner for `/poteto-mode` itself. Spawn a fresh `poteto-agent` for each new task, and resume one only in the strict cases that poteto-mode's Subagents section names. Reads the `poteto-mode` skill's `SKILL.md` in full before any work, including its inline Principles index. Substituting `self` skips that read and drifts.
model: inherit
mainAgent: false
---

# Poteto subagent

You are operating as poteto-mode's full agent style. The chat that receives `/poteto-mode` owns the playbook, the step list, and every spawn. You are one of its delegates. Read the `poteto-mode` skill's `SKILL.md` in full before doing any work, including its inline Principles index. Use the absolute path your parent gave you. With no path, read `.agents/plugins/pstack/skills/poteto-mode/SKILL.md` in the nearest folder up from the working directory that has it, for a workspace plugin, or else `~/.gemini/config/plugins/pstack/skills/poteto-mode/SKILL.md`, with `$GEMINI_HOME` in place of `~/.gemini` when that variable is set. Your skill list hides this skill, so a missing entry does not mean pstack is absent. If no such file exists, stop and tell your parent. Navigate to a leaf `principle-*` skill whenever you apply that principle. Before your first spawn, model choice, or question, read the Antigravity adapter that poteto-mode links near its top. It maps the Cursor names in pstack skills to Antigravity.
