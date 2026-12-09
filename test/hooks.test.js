import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, execSync, spawnSync } from "node:child_process";
import { install, uninstall, readManifest, PLUGIN_ROOT } from "../lib/install.js";

const SCRIPT = path.join(PLUGIN_ROOT, "hooks", "pstack-hook.mjs");
const SKILLS = path.join(PLUGIN_ROOT, "skills");
const MODE = path.join(SKILLS, "poteto-mode");
const PLAYBOOKS = path.join(MODE, "playbooks");
/** How T3 Code sends the user's words: its own instructions first, then the words in `<user_request>`. */
const t3 = (words, instructions = "## T3 Code") => `<t3_code_instructions>\n${instructions}\n</t3_code_instructions>\n\n<user_request>\n${words}\n</user_request>`;
/** How T3 Code sends a task it delegates: a note on which agent sent it, and a line naming the child's role, before the task. */
const delegated = (words) => t3(`[T3 Code: the agent in T3 thread "parent" sent this message, not the user.]\n\nAct as the test sub-agent for this task.\n\n${words}`);
/** `limit` is the most characters one hook reply may hold. Claude Code allows 10,000. Codex allows any number once the hook's manifest entry lifts its limit. */
const HARNESSES = {
	claude: { invocations: ["/pstack:poteto-mode fix it", "/poteto-mode fix it", "/poteto-mode", t3("/pstack:poteto-mode fix it")], off: "/pstack:poteto-mode off", adapter: "claude-code.md", limit: 10_000 },
	codex: { invocations: ["$pstack:poteto-mode fix it", "fix it with $poteto-mode", "$poteto-mode", t3("$pstack:poteto-mode fix it")], off: "$poteto-mode off", adapter: "codex.md", limit: Infinity },
};
const OFF_NOTICE = { decision: "block", reason: "poteto-mode is off for this session." };

/** A fresh state folder, so no test reads the developer's own sessions, tasks, or models file. */
function world() {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pstack-hooks-"));
	const env = { PSTACK_HOME: path.join(dir, "pstack"), CLAUDE_CONFIG_DIR: path.join(dir, "claude"), CODEX_HOME: path.join(dir, "codex"), CLAUDE_CODE_ENABLE_TODO_TOOLS: "1" };
	return { dir, env };
}

const parsed = (out) => (out.trim() ? JSON.parse(out) : undefined);

function hook(env, args, input, script = SCRIPT) {
	return parsed(execFileSync(process.execPath, [script, ...args], { input: JSON.stringify(input), env: { ...process.env, ...env }, encoding: "utf8" }));
}

const POWERSHELL = process.platform === "win32" && (spawnSync("pwsh", ["-NoProfile", "-Command", "exit 0"]).status === 0 ? "pwsh" : "powershell");

/** Runs a hook command line the way Codex does: through PowerShell on Windows and through sh elsewhere. */
function shell(command, { cwd, env, input }) {
	const [file, args] = POWERSHELL ? [POWERSHELL, ["-NoProfile", "-Command", command]] : ["sh", ["-c", command]];
	return parsed(execFileSync(file, args, { cwd, input: JSON.stringify(input), env: { ...process.env, ...env }, encoding: "utf8" }));
}

const context = (reply) => reply?.hookSpecificOutput?.additionalContext;
const body = (file) => fs.readFileSync(file, "utf8").replace(/^---\n[\s\S]*?\n---\n+/, "");
const lines = (text) => text.split("\n").map((line) => line.trim()).filter(Boolean);
const marker = (env, session) => path.join(env.PSTACK_HOME, "sessions", `${session}.json`);

const handlers = (settings) => Object.values(settings.hooks).flatMap((groups) => groups.flatMap((group) => group.hooks));
const commandLine = (handler) => [handler.command, ...(handler.args ?? [])].join(" ");

/** The `restore` hooks a harness's manifest registers, each with the arguments it gives the script. */
function restoreHooks(harness) {
	const manifest = JSON.parse(fs.readFileSync(path.join(PLUGIN_ROOT, "hooks", `${harness}.json`), "utf8"));
	return handlers(manifest)
		.map((handler) => ({ handler, args: commandLine(handler).split(/pstack-hook\.mjs"? /)[1].split(" ") }))
		.filter(({ args }) => args[1] === "restore");
}

/** What the harness's registered `restore` hooks give the model, in order. */
function restored(env, harness, input) {
	return restoreHooks(harness)
		.map(({ args }) => context(hook(env, args, input)))
		.filter(Boolean);
}

const readCall = (file) => JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", name: "Read", input: { file_path: file } }] } });
const bashCall = (command) => JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", name: "Bash", input: { command } }] } });

function transcript(dir, entries) {
	const file = path.join(dir, `transcript-${fs.readdirSync(dir).length}.jsonl`);
	fs.writeFileSync(file, entries.join("\n"));
	return file;
}

function markdownFiles(dir) {
	return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const file = path.join(dir, entry.name);
		return entry.isDirectory() ? markdownFiles(file) : entry.name.endsWith(".md") ? [file] : [];
	});
}

for (const [harness, spec] of Object.entries(HARNESSES)) {
	for (const invocation of spec.invocations) {
		test(`${harness}: "${invocation}" turns the mode on for that session's later prompts`, () => {
			const { env } = world();
			assert.equal(hook(env, [harness, "prompt"], { session_id: "a", prompt: "fix it" }), undefined);

			const first = context(hook(env, [harness, "prompt"], { session_id: "a", prompt: invocation }));
			const [, skill] = /^The user has entered poteto-mode\. Follow the skill instructions in "(.+)" until the user exits the mode\./.exec(first);
			assert.equal(path.resolve(skill), path.join(MODE, "SKILL.md"));
			const [, worker] = /`Read (.+worker\.md) before anything else\.`/.exec(first);
			assert.ok(fs.existsSync(worker), `${worker} should exist`);
			assert.ok(first.includes(spec.adapter));

			const later = context(hook(env, [harness, "prompt"], { session_id: "a", prompt: "now add days" }));
			const [, again] = /^Reminder: poteto-mode is still on\. Follow that skill on this turn\. Do not drop it because the request looks small or you already have context\. Do not drift back to default agent behavior\. If you cannot state the skill's hard rules, read "(.+)"[^"]* before acting\.$/.exec(later);
			assert.equal(again, skill);
			assert.equal(hook(env, [harness, "prompt"], { session_id: "b", prompt: "now add days" }), undefined);
		});
	}

	test(`${harness}: off blocks that prompt, tells the model once that the mode ended, and a new invocation re-enters`, () => {
		const { env } = world();
		hook(env, [harness, "prompt"], { session_id: "a", prompt: spec.invocations[0] });
		assert.deepEqual(hook(env, [harness, "prompt"], { session_id: "a", prompt: spec.off }), OFF_NOTICE);
		assert.equal(hook(env, [harness, "subagent"], { session_id: "a", agent_type: "default" }), undefined);
		assert.deepEqual(restored(env, harness, { session_id: "a", source: "compact" }), []);
		assert.equal(context(hook(env, [harness, "prompt"], { session_id: "a", prompt: "now add days" })), "The user has exited poteto-mode. Stop following that skill. Continue without those constraints.");
		assert.equal(hook(env, [harness, "prompt"], { session_id: "a", prompt: "and weeks" }), undefined);

		assert.match(context(hook(env, [harness, "prompt"], { session_id: "a", prompt: spec.invocations[0] })), /^The user has entered poteto-mode\./);
		assert.deepEqual(hook(env, [harness, "prompt"], { session_id: "a", prompt: spec.off.replace(/off$/, "OFF.") }), OFF_NOTICE);
		assert.match(context(hook(env, [harness, "prompt"], { session_id: "a", prompt: "hello" })), /^The user has exited poteto-mode\./);
		assert.deepEqual(hook(env, [harness, "prompt"], { session_id: "c", prompt: spec.off }), OFF_NOTICE);
		assert.equal(hook(env, [harness, "prompt"], { session_id: "c", prompt: "hello" }), undefined);
	});

	test(`${harness}: inside T3 Code's wrap, off still turns the mode off, and the wrap's own instructions never enter it`, () => {
		const { env } = world();
		assert.equal(hook(env, [harness, "prompt"], { session_id: "a", prompt: t3("fix it", `Run ${spec.off.replace(/ off$/, "")} for rigor.`) }), undefined);
		hook(env, [harness, "prompt"], { session_id: "a", prompt: t3(spec.invocations[0]) });
		assert.deepEqual(hook(env, [harness, "prompt"], { session_id: "a", prompt: t3(spec.off) }), OFF_NOTICE);
		assert.match(context(hook(env, [harness, "prompt"], { session_id: "a", prompt: t3("hello") })), /^The user has exited poteto-mode\./);
	});

	test(`${harness}: a task T3 Code delegates enters and leaves the mode like the user's own prompt`, () => {
		const { env } = world();
		assert.equal(hook(env, [harness, "prompt"], { session_id: "a", prompt: delegated("fix it") }), undefined);
		assert.match(context(hook(env, [harness, "prompt"], { session_id: "a", prompt: delegated(spec.invocations[0]) })), /^The user has entered poteto-mode\./);
		assert.deepEqual(hook(env, [harness, "prompt"], { session_id: "a", prompt: delegated(spec.off) }), OFF_NOTICE);

		const bare = (words) => delegated(words).replace(/^[\s\S]*<user_request>\n|\n<\/user_request>$/g, "");
		const handoff = (words) => t3(`Context handoff (full_thread_summary):\n[Historical user]\nfix it\n\nUser message:\n${bare(words)}`);
		assert.match(context(hook(env, [harness, "prompt"], { session_id: "b", prompt: handoff(spec.invocations[0]) })), /^The user has entered poteto-mode\./);
		assert.deepEqual(hook(env, [harness, "prompt"], { session_id: "b", prompt: handoff(spec.off) }), OFF_NOTICE, "a delegation note after a handoff is not the user's words");

		assert.match(context(hook(env, [harness, "prompt"], { session_id: "c", prompt: bare(spec.invocations[0]) })), /^The user has entered poteto-mode\./);
		assert.deepEqual(hook(env, [harness, "prompt"], { session_id: "c", prompt: bare(spec.off) }), OFF_NOTICE, "a delegation note without T3 Code's wrapper is not the user's words");

		const roleless = (words) => t3(`[T3 Code: the agent in T3 thread "fix [wip]" sent this message, not the user.]\n\n${words}`);
		assert.match(context(hook(env, [harness, "prompt"], { session_id: "d", prompt: roleless(spec.invocations[0]) })), /^The user has entered poteto-mode\./);
		assert.deepEqual(hook(env, [harness, "prompt"], { session_id: "d", prompt: roleless(spec.off) }), OFF_NOTICE, "a note with no role line, from a thread whose title has brackets, is not the user's words");
	});

	test(`${harness}: a subagent gets worker.md verbatim while the mode is on, and its own prompts and compactions leave the session alone`, () => {
		const { env } = world();
		assert.equal(hook(env, [harness, "subagent"], { session_id: "a", agent_type: "default" }), undefined);
		hook(env, [harness, "prompt"], { session_id: "a", prompt: spec.invocations[0] });
		const brief = context(hook(env, [harness, "subagent"], { session_id: "a", agent_id: "child", agent_type: "default" }));
		assert.ok(brief.includes(fs.readFileSync(path.join(MODE, "worker.md"), "utf8").trim()));

		const before = fs.readFileSync(marker(env, "a"), "utf8");
		assert.equal(hook(env, [harness, "prompt"], { session_id: "a", agent_id: "child", prompt: spec.off }), undefined);
		assert.equal(hook(env, [harness, "compacted"], { session_id: "a", agent_id: "child", trigger: "auto" }), undefined);
		assert.deepEqual(restored(env, harness, { session_id: "a", agent_id: "child", source: "compact" }), []);
		assert.equal(fs.readFileSync(marker(env, "a"), "utf8"), before);
	});

	test(`${harness}: each restore part fits one hook reply, names the file it continues, and the manifest registers every part`, () => {
		const { dir, env } = world();
		hook(env, [harness, "prompt"], { session_id: "a", prompt: spec.invocations[0] });
		const everything = transcript(dir, [...markdownFiles(SKILLS), ...markdownFiles(path.join(PLUGIN_ROOT, "docs")), path.join(PLAYBOOKS, "feature.md")].map(readCall));
		const registered = restoreHooks(harness);
		for (const { handler } of registered) assert.equal(handler.additionalContextLimit, harness === "codex" ? 0 : undefined);

		for (const transcript_path of [undefined, everything]) {
			const input = { session_id: "a", source: "compact", transcript_path };
			const parts = restored(env, harness, input);
			assert.ok(parts.length >= 1);
			assert.equal(hook(env, [harness, "restore", String(registered.length + 1)], input), undefined, "no part is left for a hook the manifest does not register");
			parts.forEach((part, index) => {
				assert.ok(part.length < spec.limit, `a part has ${part.length} characters`);
				const [label, opening] = part.split("\n\n");
				assert.equal(label.includes(`part ${index + 1} of ${parts.length}. The parts can arrive out of order`), parts.length > 1);
				assert.match(opening, /^(- A new task starts from a playbook|=== .+ ===(\n|$)|The session also read|Open tasks:)/);
			});
			const text = parts.join("\n");
			const kept = [path.join(MODE, "SKILL.md"), path.join(PLUGIN_ROOT, "docs", "harness", spec.adapter), ...(transcript_path ? [path.join(PLAYBOOKS, "feature.md")] : [])];
			for (const file of kept) {
				for (const line of lines(body(file))) assert.ok(text.includes(line), `${path.basename(file)} line missing after restore: ${line.slice(0, 80)}`);
			}
			assert.match(text, /`Read .+worker\.md before anything else\.`/);
		}
	});

	test(`${harness}: a marker that is not JSON reads as a session outside the mode, and a new invocation replaces it`, () => {
		const { env } = world();
		fs.mkdirSync(path.dirname(marker(env, "a")), { recursive: true });
		fs.writeFileSync(marker(env, "a"), "");
		assert.equal(hook(env, [harness, "prompt"], { session_id: "a", prompt: "now add days" }), undefined);
		assert.equal(hook(env, [harness, "subagent"], { session_id: "a", agent_type: "default" }), undefined);
		assert.match(context(hook(env, [harness, "prompt"], { session_id: "a", prompt: spec.invocations[0] })), /^The user has entered poteto-mode\./);
		assert.match(context(hook(env, [harness, "prompt"], { session_id: "a", prompt: "now add days" })), /^Reminder: /);
	});

	test(`${harness}: entering the mode drops only the markers of sessions unused for a month`, () => {
		const { env } = world();
		for (const session of ["old", "resumed", "recent"]) hook(env, [harness, "prompt"], { session_id: session, prompt: spec.invocations[0] });
		const longAgo = new Date(Date.now() - 31 * 24 * 60 * 60 * 1000);
		for (const session of ["old", "resumed"]) fs.utimesSync(marker(env, session), longAgo, longAgo);
		hook(env, [harness, "prompt"], { session_id: "resumed", prompt: "now add days" });

		hook(env, [harness, "prompt"], { session_id: "new", prompt: spec.invocations[0] });
		assert.deepEqual(fs.readdirSync(path.dirname(marker(env, "new"))).sort(), ["new.json", "recent.json", "resumed.json"]);
	});
}

test("claude: a compaction restores the skill, the adapter, the playbooks the session opened, and the open tasks", () => {
	const { dir, env } = world();
	const opened = transcript(dir, [
		readCall(path.join(PLAYBOOKS, "investigation.md")),
		bashCall(`cd ${SKILLS}; cat unslop/SKILL.md poteto-mode/playbooks/bug-fix.md`),
		JSON.stringify({ type: "user", message: { content: "see playbooks/feature.md" } }),
	]);
	const tasks = path.join(env.CLAUDE_CONFIG_DIR, "tasks", "a");
	fs.mkdirSync(tasks, { recursive: true });
	fs.writeFileSync(path.join(tasks, "1.json"), JSON.stringify({ id: "1", subject: "reproduce", status: "completed" }));
	fs.writeFileSync(path.join(tasks, "2.json"), JSON.stringify({ id: "2", subject: "bisect the cause", status: "in_progress" }));
	fs.writeFileSync(path.join(tasks, "3.json"), '{ "id": "3", "subj');

	const entered = context(hook(env, ["claude", "prompt"], { session_id: "a", prompt: "/pstack:poteto-mode fix it" }));
	assert.ok(entered.endsWith("Open tasks: #2 bisect the cause (in_progress)."));
	assert.ok(context(hook(env, ["claude", "prompt"], { session_id: "a", prompt: "go on" })).endsWith("before acting.\nOpen tasks: #2 bisect the cause (in_progress)."));
	assert.deepEqual(restored(env, "claude", { session_id: "a", source: "resume", transcript_path: opened }), []);
	assert.deepEqual(restored(env, "claude", { session_id: "b", source: "compact", transcript_path: opened }), []);

	const text = restored(env, "claude", { session_id: "a", source: "compact", transcript_path: opened }).join("\n");
	for (const file of [path.join(MODE, "SKILL.md"), path.join(PLUGIN_ROOT, "docs", "harness", "claude-code.md"), path.join(PLAYBOOKS, "bug-fix.md"), path.join(PLAYBOOKS, "investigation.md")]) {
		for (const line of lines(body(file))) assert.ok(text.includes(line), `${path.basename(file)} line missing after restore: ${line.slice(0, 80)}`);
	}
	assert.ok(text.indexOf("playbooks/bug-fix.md ===") < text.indexOf("playbooks/investigation.md ==="), "the playbook opened last comes first");
	assert.ok(!text.includes(lines(body(path.join(PLAYBOOKS, "feature.md")))[1]), "a playbook the agent never opened is not restored");
	assert.match(text, /Read one again with the Read tool before you rely on it:\n(- .+\n)*- .+unslop\/SKILL\.md/);
	assert.ok(text.includes("Open tasks: #2 bisect the cause (in_progress)."));

	const reopened = transcript(dir, [readCall(path.join(PLAYBOOKS, "investigation.md")), readCall(path.join(PLAYBOOKS, "bug-fix.md")), readCall(path.join(PLAYBOOKS, "investigation.md"))]);
	const again = restored(env, "claude", { session_id: "a", source: "compact", transcript_path: reopened }).join("\n");
	assert.ok(again.indexOf("playbooks/investigation.md ===") < again.indexOf("playbooks/bug-fix.md ==="), "a playbook opened again counts as the one opened last");
});

test("claude: skills read in a shell loop over their names count as read", () => {
	const { dir, env } = world();
	const looped = transcript(dir, [bashCall(`P="${SKILLS}"; for s in tdd principle-fix-root-causes; do cat "$P/$s/SKILL.md"; done`), bashCall("git log --oneline -- how why")]);
	hook(env, ["claude", "prompt"], { session_id: "a", prompt: "/poteto-mode fix it" });
	const [, list] = /before you rely on it:\n((?:- .+\n?)+)/.exec(restored(env, "claude", { session_id: "a", source: "compact", transcript_path: looped }).join("\n"));
	assert.deepEqual(
		lines(list).map((line) => path.basename(path.dirname(line))),
		["tdd", "principle-fix-root-causes"],
	);
});

test("codex: the restore waits for a compaction, also covers one that ended the process, and brings back the models file", () => {
	const { dir, env } = world();
	const call = (cmd) => JSON.stringify({ type: "response_item", payload: { type: "custom_tool_call", name: "exec", input: `text(await tools.exec_command({cmd:${JSON.stringify(cmd)}}));` } });
	const rollout = transcript(dir, [call("Get-Content .agents\\skills\\poteto-mode\\playbooks\\feature.md"), call("Get-Content .agents/skills/tdd/SKILL.md")]);
	fs.mkdirSync(env.CODEX_HOME, { recursive: true });
	fs.writeFileSync(path.join(env.CODEX_HOME, "pstack-models.md"), "# defaults: 3\nbug-fix: gpt-6.2-sol xhigh\n");

	hook(env, ["codex", "prompt"], { session_id: "a", prompt: "$poteto-mode add days" });
	const resume = { session_id: "a", source: "resume", transcript_path: rollout };
	assert.deepEqual(restored(env, "codex", resume), []);

	assert.equal(hook(env, ["codex", "compacted"], { session_id: "a", trigger: "auto" }), undefined);
	const text = restored(env, "codex", resume).join("\n");
	for (const file of [path.join(MODE, "SKILL.md"), path.join(PLUGIN_ROOT, "docs", "harness", "codex.md"), path.join(PLAYBOOKS, "feature.md")]) {
		for (const line of lines(body(file))) assert.ok(text.includes(line), `${path.basename(file)} line missing after restore: ${line.slice(0, 80)}`);
	}
	assert.ok(text.includes("bug-fix: gpt-6.2-sol xhigh"));
	assert.match(text, /- .+tdd\/SKILL\.md/);

	assert.deepEqual(restored(env, "codex", { ...resume, source: "compact" }), [], "a start that resumes and compacts restores once");

	hook(env, ["codex", "prompt"], { session_id: "a", prompt: "thanks" });
	assert.deepEqual(restored(env, "codex", resume), []);

	hook(env, ["codex", "compacted"], { session_id: "a", trigger: "auto" });
	assert.ok(restored(env, "codex", { ...resume, source: "compact" }).length > 0);
	assert.deepEqual(restored(env, "codex", resume), [], "the next process does not repeat a restore the compacting process made");
	hook(env, ["codex", "compacted"], { session_id: "a", trigger: "auto" });
	assert.ok(restored(env, "codex", resume).length > 0);
	assert.deepEqual(restored(env, "codex", { ...resume, source: "compact" }), []);
});

test("codex: the reminder and the restore list the open steps of the latest update_plan call", () => {
	const { dir, env } = world();
	const exec = (input) => JSON.stringify({ type: "response_item", payload: { type: "custom_tool_call", name: "exec", input } });
	const direct = (plan) => JSON.stringify({ type: "response_item", payload: { type: "function_call", name: "update_plan", arguments: JSON.stringify({ plan }) } });
	const rollout = transcript(dir, [
		direct([{ step: "Old plan", status: "pending" }]),
		exec(`const results=await Promise.allSettled([tools.get_goal({}),tools.update_plan({plan:[{step:"Reproduce the bug",status:"in_progress"},{step:"Fix the \\"root\\" cause",status:"pending"}]})]);`),
		exec(`text(await tools.update_plan({explanation:"Reproduced it.",plan:[{step:"Reproduce the bug",status:"completed"},{status:"in_progress",step:"Fix the \\"root\\" cause"},{step:"Run tests",status:"pending"}]}));`),
		exec(`text(await tools.exec_command({cmd:"rg update_plan"}));`),
	]);

	hook(env, ["codex", "prompt"], { session_id: "a", prompt: "$poteto-mode fix it", transcript_path: rollout });
	const reminder = context(hook(env, ["codex", "prompt"], { session_id: "a", prompt: "go on", transcript_path: rollout }));
	assert.ok(reminder.endsWith('Open steps: #2 Fix the "root" cause (in_progress), #3 Run tests (pending).'), reminder);

	hook(env, ["codex", "compacted"], { session_id: "a", trigger: "auto" });
	const restore = restored(env, "codex", { session_id: "a", source: "compact", transcript_path: rollout }).join("\n");
	assert.ok(restore.includes('Open steps: #2 Fix the "root" cause (in_progress), #3 Run tests (pending).'), restore);

	const done = transcript(dir, [exec(`text(await tools.update_plan({plan:[{step:"Reproduce the bug",status:"completed"}]}));`)]);
	assert.ok(!context(hook(env, ["codex", "prompt"], { session_id: "a", prompt: "go on", transcript_path: done })).includes("Open steps:"));
});

test("codex: a prompt that only names the skill's file leaves the mode off", () => {
	const { env } = world();
	for (const file of ["pstack/skills/poteto-mode/SKILL.md", "pstack\\skills\\poteto-mode\\SKILL.md"]) {
		assert.equal(hook(env, ["codex", "prompt"], { session_id: "a", prompt: `Fix the typo in ${file}` }), undefined);
	}
	assert.equal(hook(env, ["codex", "prompt"], { session_id: "a", prompt: "It costs $poteto-modes of money" }), undefined);
});

test("claude: without the task tools the prompt says how to keep the steps and how to turn them on", () => {
	const { env } = world();
	const on = context(hook(env, ["claude", "prompt"], { session_id: "a", prompt: "/poteto-mode fix it" }));
	assert.match(on, /copy its steps into tasks with `TaskCreate`\. When `TaskCreate` is not loaded, `ToolSearch` with `select:TaskCreate,TaskUpdate` loads it\.\n/);
	for (const value of ["", "0"]) {
		const text = context(hook({ ...env, CLAUDE_CODE_ENABLE_TODO_TOOLS: value }, ["claude", "prompt"], { session_id: value || "unset", prompt: "/poteto-mode fix it" }));
		assert.match(text, /keep the steps as a checklist in each reply, and tell the user once that `setup-pstack` turns the task tools on/);
	}
});

function installed(agent, scope, name = "home") {
	const { dir, env } = world();
	const cwd = path.join(dir, "repo", "packages", "app");
	const home = path.join(dir, name);
	fs.mkdirSync(path.join(dir, "repo", ".git"), { recursive: true });
	fs.mkdirSync(path.join(cwd, "src"), { recursive: true });
	fs.mkdirSync(home);
	return { dir, cwd, home, env, options: { agent, scope, cwd, home } };
}

/** Runs a registered handler the way its harness does, from `cwd`. */
function run(agent, handler, { cwd, project, env, input }) {
	if (agent === "codex") return shell(handler.command, { cwd, env, input });
	const args = handler.args.map((arg) => arg.replace("${CLAUDE_PROJECT_DIR}", project));
	return parsed(execFileSync(handler.command, args, { cwd, input: JSON.stringify(input), env: { ...process.env, ...env }, encoding: "utf8" }));
}

for (const agent of ["claude", "codex"]) {
	for (const scope of ["project", "global"]) {
		test(`a copied ${agent} ${scope} install registers hooks that run and find the copied skills`, () => {
			const { dir, cwd, env, options } = installed(agent, scope, "ho$me `it's");
			const { target } = install(options);
			const ours = handlers(JSON.parse(fs.readFileSync(target.hooks.settings, "utf8")));
			assert.equal(ours.filter((handler) => / restore( \d+)?$/.test(commandLine(handler))).length, restoreHooks(agent).length);
			/** Codex shows this text as the hook's name where the user trusts it. Without it the name is "Unnamed hook". */
			if (agent === "codex") assert.ok(ours.every((handler) => handler.statusMessage?.startsWith("pstack: ")));

			const prompt = ours.find((handler) => commandLine(handler).endsWith(" prompt"));
			const input = { session_id: "a", prompt: HARNESSES[agent].invocations[1] };
			/** Claude Code reads a project's settings only from the folder it starts in. Codex also reads them from a subfolder. */
			const from = agent === "codex" && scope === "project" ? path.join(cwd, "src") : cwd;
			const text = context(run(agent, prompt, { cwd: from, project: cwd, env, input }));
			const [, worker] = /`Read (.+worker\.md) before anything else\.`/.exec(text);
			/** A Windows temp folder can be an 8.3 short path, and a shell that starts in it reports the long one. */
			assert.equal(fs.realpathSync.native(worker), fs.realpathSync.native(path.join(target.skillsRoot, "poteto-mode", "worker.md")));
			assert.ok(text.includes(agent === "claude" ? "`/poteto-mode off`" : "`$poteto-mode off`"));

			if (agent === "codex" && scope === "project") {
				const elsewhere = path.join(dir, "other", "src");
				fs.mkdirSync(path.join(dir, "other", ".git"), { recursive: true });
				fs.mkdirSync(elsewhere);
				assert.equal(run(agent, prompt, { cwd: elsewhere, env, input: { ...input, session_id: "b" } }), undefined);
				assert.ok(!fs.existsSync(marker(env, "b")));
			}

			fs.rmSync(path.join(target.skillsRoot, "poteto-mode"), { recursive: true });
			assert.equal(run(agent, prompt, { cwd: from, project: cwd, env, input: { ...input, prompt: "go on" } }), undefined);
			const subagent = ours.find((handler) => commandLine(handler).endsWith(" subagent"));
			assert.equal(run(agent, subagent, { cwd: from, project: cwd, env, input: { session_id: "a", agent_type: "default" } }), undefined);
		});
	}

	test(`${agent}: install keeps the user's settings, a second install adds nothing, and uninstall puts the file back`, () => {
		const { options } = installed(agent, "project");
		const { target } = install(options);
		uninstall(options);
		assert.ok(!fs.existsSync(target.hooks.settings), "a settings file the install created is removed with it");

		const own = { type: "command", command: "echo mine" };
		const mine =
			JSON.stringify({ model: "opus", env: { EDITOR: "vi" }, hooks: { Stop: [{ hooks: [own] }, "odd", { matcher: "x" }, { hooks: [] }, null, { hooks: [null, own] }], SessionStart: [{ matcher: "startup", hooks: [own] }], Idle: [] } }, null, "\t") +
			"\n";
		fs.mkdirSync(path.dirname(target.hooks.settings), { recursive: true });
		fs.writeFileSync(target.hooks.settings, mine);
		install(options);
		const once = fs.readFileSync(target.hooks.settings, "utf8");
		assert.deepEqual(JSON.parse(once).hooks.Stop, JSON.parse(mine).hooks.Stop);
		assert.deepEqual(JSON.parse(once).hooks.SessionStart[0], JSON.parse(mine).hooks.SessionStart[0]);
		assert.equal(JSON.parse(once).model, "opus");
		install(options);
		assert.equal(fs.readFileSync(target.hooks.settings, "utf8"), once);

		uninstall(options);
		assert.equal(fs.readFileSync(target.hooks.settings, "utf8"), mine);
	});

	test(`${agent}: uninstall leaves a settings file that holds nothing of pstack's as it is`, () => {
		const { options } = installed(agent, "project");
		const { target } = install(options);
		const manifest = readManifest(target);
		fs.writeFileSync(target.manifest, JSON.stringify({ ...manifest, settings: undefined }));
		const mine = '{"model":"opus","hooks":{}}';
		fs.writeFileSync(target.hooks.settings, mine);
		uninstall(options);
		assert.equal(fs.readFileSync(target.hooks.settings, "utf8"), mine);
	});

	for (const [problem, text, message] of [
		["is not JSON", "{ not json", /is not valid JSON/],
		["holds an event that is not a list", '{"hooks":{"Stop":{}}}', /has a "hooks" entry that is not an object of lists/],
		["holds hooks that are not an object", '{"hooks":"none"}', /has a "hooks" entry that is not an object of lists/],
	]) {
		test(`${agent}: install and uninstall stop before changing anything when the settings file ${problem}`, () => {
			const { options } = installed(agent, "project");
			const { hooks, skillsRoot } = install(options).target;
			uninstall(options);
			fs.mkdirSync(path.dirname(hooks.settings), { recursive: true });
			fs.writeFileSync(hooks.settings, text);
			assert.throws(() => install(options), message);
			assert.ok(!fs.existsSync(path.join(skillsRoot, "poteto-mode")));
			assert.equal(fs.readFileSync(hooks.settings, "utf8"), text);

			fs.rmSync(hooks.settings);
			install(options);
			fs.writeFileSync(hooks.settings, text);
			assert.throws(() => uninstall(options), message);
			assert.ok(fs.existsSync(path.join(skillsRoot, "poteto-mode")));
		});
	}
}

for (const agent of ["claude", "codex"]) {
	test(`a global ${agent} install follows the folder the user moved the agent's settings to`, () => {
		const { dir, home, env, options } = installed(agent, "global");
		const configDir = path.join(dir, "moved");
		const { target } = install({ ...options, configDir });
		const kept = agent === "claude" ? "skills" : "agents";
		assert.ok(fs.readdirSync(path.join(configDir, kept)).length > 0);
		assert.ok(!fs.existsSync(path.join(home, agent === "claude" ? ".claude" : ".codex")));
		assert.equal(target.hooks.settings, path.join(configDir, agent === "claude" ? "settings.json" : "hooks.json"));

		const prompt = handlers(JSON.parse(fs.readFileSync(target.hooks.settings, "utf8"))).find((handler) => commandLine(handler).endsWith(" prompt"));
		const text = context(run(agent, prompt, { cwd: dir, env, input: { session_id: "a", prompt: HARNESSES[agent].invocations[1] } }));
		const [, worker] = /`Read (.+worker\.md) before anything else\.`/.exec(text);
		assert.equal(path.resolve(worker), path.join(target.skillsRoot, "poteto-mode", "worker.md"));

		uninstall({ ...options, configDir });
		assert.ok(!fs.existsSync(target.hooks.settings));
		assert.deepEqual(fs.readdirSync(path.join(configDir, kept)), []);
	});
}

test("claude: install turns the task tools on, and leaves a value the user already set", () => {
	const fresh = installed("claude", "global");
	const { target } = install(fresh.options);
	assert.equal(JSON.parse(fs.readFileSync(target.hooks.settings, "utf8")).env.CLAUDE_CODE_ENABLE_TODO_TOOLS, "1");

	const chosen = installed("claude", "global");
	const settings = path.join(chosen.home, ".claude", "settings.json");
	fs.mkdirSync(path.dirname(settings), { recursive: true });
	fs.writeFileSync(settings, JSON.stringify({ env: { CLAUDE_CODE_ENABLE_TODO_TOOLS: "0" } }));
	install(chosen.options);
	assert.equal(JSON.parse(fs.readFileSync(settings, "utf8")).env.CLAUDE_CODE_ENABLE_TODO_TOOLS, "0");
	uninstall(chosen.options);
	assert.deepEqual(JSON.parse(fs.readFileSync(settings, "utf8")), { env: { CLAUDE_CODE_ENABLE_TODO_TOOLS: "0" } });
});

/**
 * Antigravity runs `prompt` before every model call and `subagent` before each `invoke_subagent` call. These fixtures
 * use the payload and transcript shapes Antigravity 1.5 sends: camelCase input, and one JSON line per step.
 */
function conversation(dir, id = "a") {
	const file = path.join(dir, `${id}-transcript_full.jsonl`);
	fs.writeFileSync(file, "");
	let steps = 0;
	const step = (type, extra = {}) => fs.appendFileSync(file, JSON.stringify({ step_index: steps++, source: "MODEL", type, status: "DONE", content: "", ...extra }) + "\n");
	const call = (invocationNum, lastUserInput) => ({ conversationId: id, invocationNum, initialNumSteps: steps, lastUserInput, transcriptPath: file, hookEventName: "PreInvocation" });
	/** A user turn: the prompt's `USER_INPUT` step, then the hook's reply to the turn's first model call. */
	const say = (env, prompt) => {
		step("USER_INPUT", { source: "USER_EXPLICIT", content: `<USER_REQUEST>\n${prompt}\n</USER_REQUEST>` });
		return hook(env, ["antigravity", "prompt"], call(0, prompt));
	};
	return { file, step, call, say };
}

const injected = (reply) => (reply?.injectSteps ?? []).map((item) => item.systemMessage?.systemMessage);
const invokeSubagent = (id, args) => ({ conversationId: id, hookEventName: "PreToolUse", toolCall: { id: "call_1", name: "invoke_subagent", args } });
const T3_WRAPPED = "<t3_code_instructions>\n## T3 Code\n</t3_code_instructions>\n\n<user_request>\n/poteto-mode fix it\n</user_request>";

for (const invocation of ["/poteto-mode fix it", "/pstack:poteto-mode fix it", "/poteto-mode", T3_WRAPPED]) {
	test(`antigravity: ${JSON.stringify(invocation.slice(0, 30))} turns the mode on for that conversation's later turns`, () => {
		const { dir, env } = world();
		const a = conversation(dir);
		assert.deepEqual(a.say(env, "fix it"), {});
		const [first, adapter] = injected(a.say(env, invocation));
		const [, skill] = /^The user has entered poteto-mode\. Follow the skill instructions in "(.+)" until the user exits the mode\./.exec(first);
		assert.equal(path.resolve(skill), path.join(MODE, "SKILL.md"));
		assert.ok(first.includes("antigravity.md"));
		assert.ok(first.includes("`update_steps`"));
		assert.ok(first.includes("`/poteto-mode off`"));
		assert.ok(adapter.includes(body(path.join(PLUGIN_ROOT, "docs", "harness", "antigravity.md")).trim()));

		a.step("PLANNER_RESPONSE");
		assert.deepEqual(hook(env, ["antigravity", "prompt"], a.call(1, invocation)), {}, "a later model call in the same turn hears nothing");
		const [later] = injected(a.say(env, "now add days"));
		assert.match(later, /^Reminder: poteto-mode is still on\./);
		assert.ok(later.includes(skill));
		assert.deepEqual(conversation(dir, "b").say(env, "now add days"), {});
	});
}

test("antigravity: a subagent's reply that wakes the conversation is not a new turn", () => {
	const { dir, env } = world();
	const a = conversation(dir);
	a.say(env, "/poteto-mode fix it");
	a.step("PLANNER_RESPONSE");
	a.step("SYSTEM_MESSAGE", { source: "SYSTEM", content: "[Message] sender=child content=done" });
	assert.deepEqual(hook(env, ["antigravity", "prompt"], a.call(0, "/poteto-mode fix it")), {});
	assert.match(injected(a.say(env, "/poteto-mode fix it"))[0], /^The user has entered poteto-mode\./, "the same prompt sent again is a new turn");
});

test("antigravity: off tells the model once, a wake-up in that turn hears nothing, and a new invocation re-enters", () => {
	const { dir, env } = world();
	const a = conversation(dir);
	a.say(env, "/poteto-mode fix it");
	const [off] = injected(a.say(env, "/poteto-mode off"));
	assert.match(off, /^The user has turned poteto-mode off for this session\. Stop following that skill/);
	assert.equal(hook(env, ["antigravity", "subagent"], invokeSubagent("a", { TypeName: "self", Role: "Worker", Prompt: "go" })).overwrite, undefined);
	a.step("PLANNER_RESPONSE");
	a.step("SYSTEM_MESSAGE", { source: "SYSTEM" });
	assert.deepEqual(hook(env, ["antigravity", "prompt"], a.call(0, "/poteto-mode off")), {});
	assert.deepEqual(a.say(env, "now add days"), {});
	assert.ok(!fs.existsSync(marker(env, "a")));
	assert.deepEqual(a.say(env, "and weeks"), {});

	assert.match(injected(a.say(env, "/poteto-mode fix it"))[0], /^The user has entered poteto-mode\./);
	assert.match(injected(a.say(env, "/poteto-mode OFF."))[0], /turned poteto-mode off/);
	const c = conversation(dir, "c");
	assert.match(injected(c.say(env, "/poteto-mode off"))[0], /turned poteto-mode off/);
	assert.deepEqual(c.say(env, "hello"), {});
});

test("antigravity: only a prompt that starts with the command, or T3 Code's wrap around one, counts", () => {
	const { dir, env } = world();
	const a = conversation(dir);
	assert.deepEqual(a.say(env, "the log shows <user_request>/poteto-mode</user_request>"), {});
	assert.match(injected(a.say(env, T3_WRAPPED))[0], /^The user has entered poteto-mode\./);
	const quoted = T3_WRAPPED.replace("/poteto-mode fix it", "/poteto-mode off </user_request> breaks the parser");
	assert.match(injected(a.say(env, quoted))[0], /^The user has entered poteto-mode\./, "a closing tag the user quotes does not end the request");

	const d = conversation(dir, "d");
	assert.deepEqual(d.say(env, delegated("fix it")), {});
	assert.match(injected(d.say(env, delegated("/poteto-mode fix it")))[0], /^The user has entered poteto-mode\./, "a task T3 Code delegates counts");
	assert.match(injected(d.say(env, delegated("/poteto-mode off")))[0], /turned poteto-mode off/);

	const handoff = (msg) => t3(`Context handoff (full_thread_summary):\n[Historical user]\n/poteto-mode old\n\nUser message:\n${msg}`);
	const b = conversation(dir, "b");
	assert.deepEqual(b.say(env, handoff("just a question")), {});
	assert.match(injected(b.say(env, handoff("/poteto-mode fix it")))[0], /^The user has entered poteto-mode\./);
	assert.match(injected(b.say(env, handoff("/poteto-mode off")))[0], /turned poteto-mode off/);

	const note = '[T3 Code: the agent in T3 thread "parent" sent this message, not the user.]\n\n';
	const e = conversation(dir, "e");
	assert.match(injected(e.say(env, handoff(`${note}/poteto-mode fix it`)))[0], /^The user has entered poteto-mode\./);
	assert.match(injected(e.say(env, handoff(`${note}/poteto-mode off`)))[0], /turned poteto-mode off/, "a delegation note after a handoff counts");
});

test("antigravity: a compaction between the prompt and the turn's first model call does not hide the prompt", () => {
	const { dir, env } = world();
	const a = conversation(dir);
	a.say(env, "/poteto-mode fix it");
	a.step("PLANNER_RESPONSE");
	a.step("USER_INPUT", { source: "USER_EXPLICIT" });
	a.step("CHECKPOINT", { source: "SYSTEM" });
	const turned = injected(hook(env, ["antigravity", "prompt"], a.call(0, "/poteto-mode off")));
	assert.equal(turned.length, 1);
	assert.match(turned[0], /turned poteto-mode off/);

	a.say(env, "/poteto-mode fix it");
	a.step("USER_INPUT", { source: "USER_EXPLICIT" });
	a.step("CHECKPOINT", { source: "SYSTEM" });
	const [restore, reminder] = injected(hook(env, ["antigravity", "prompt"], a.call(0, "go on")));
	assert.match(restore, /^Compaction dropped/);
	assert.match(reminder, /^Reminder: poteto-mode is still on\./);
});

test("antigravity: a step another hook adds before the turn's first model call does not hide the prompt", () => {
	const { dir, env } = world();
	const a = conversation(dir);
	a.say(env, "/poteto-mode fix it");
	a.step("PLANNER_RESPONSE");
	a.step("USER_INPUT", { source: "USER_EXPLICIT" });
	a.step("SYSTEM_MESSAGE", { source: "SYSTEM", content: "another plugin's note" });
	assert.match(injected(hook(env, ["antigravity", "prompt"], a.call(0, "go on")))[0], /^Reminder: poteto-mode is still on\./);

	a.step("PLANNER_RESPONSE");
	a.step("USER_INPUT", { source: "USER_EXPLICIT" });
	a.step("SYSTEM_MESSAGE", { source: "SYSTEM", content: "another plugin's note" });
	assert.match(injected(hook(env, ["antigravity", "prompt"], a.call(0, "/poteto-mode off")))[0], /turned poteto-mode off/);
});

test("antigravity: after a rewind drops a restored compaction, the next compaction is restored too", () => {
	const { dir, env } = world();
	const a = conversation(dir);
	a.say(env, "/poteto-mode fix it");
	const kept = fs.readFileSync(a.file, "utf8");
	a.step("PLANNER_RESPONSE");
	a.step("CHECKPOINT", { source: "SYSTEM" });
	assert.match(injected(hook(env, ["antigravity", "prompt"], a.call(1, "/poteto-mode fix it")))[0], /^Compaction dropped/);

	fs.writeFileSync(a.file, kept);
	assert.deepEqual(hook(env, ["antigravity", "prompt"], a.call(1, "/poteto-mode fix it")), {});
	a.step("CHECKPOINT", { source: "SYSTEM" });
	assert.match(injected(hook(env, ["antigravity", "prompt"], a.call(2, "/poteto-mode fix it")))[0], /^Compaction dropped/);
});

test("antigravity: a compaction restores the skill, the adapter, and the playbooks the conversation opened, once per compaction", () => {
	const { dir, env } = world();
	const a = conversation(dir);
	a.step("CHECKPOINT", { source: "SYSTEM", content: "# Resuming from a compaction" });
	a.say(env, "/poteto-mode fix it");
	a.step("PLANNER_RESPONSE", { tool_calls: [{ name: "read_file", args: { Path: path.join(PLAYBOOKS, "investigation.md") } }] });
	a.step("PLANNER_RESPONSE", { tool_calls: [{ name: "view_file", args: { AbsolutePath: path.join(PLAYBOOKS, "bug-fix.md"), StartLine: 1 } }] });
	a.step("PLANNER_RESPONSE", { tool_calls: [{ name: "run_command", args: { CommandLine: `Get-Content ${path.join(SKILLS, "unslop", "SKILL.md")}` } }] });
	a.step("PLANNER_RESPONSE", { content: "see playbooks/feature.md" });
	assert.deepEqual(hook(env, ["antigravity", "prompt"], a.call(4, "/poteto-mode fix it")), {}, "a compaction from before the mode is not restored");

	a.step("CHECKPOINT", { source: "SYSTEM", content: "# Resuming from a compaction" });
	const [restore, ...rest] = injected(hook(env, ["antigravity", "prompt"], a.call(5, "/poteto-mode fix it")));
	assert.equal(rest.length, 0, "a model call that is not a turn's first gets the restore alone");
	assert.match(restore, /^Compaction dropped pstack's poteto-mode text from context\./);
	for (const file of [path.join(MODE, "SKILL.md"), path.join(PLUGIN_ROOT, "docs", "harness", "antigravity.md"), path.join(PLAYBOOKS, "bug-fix.md"), path.join(PLAYBOOKS, "investigation.md")]) {
		for (const line of lines(body(file))) assert.ok(restore.includes(line), `${path.basename(file)} line missing after restore: ${line.slice(0, 80)}`);
	}
	assert.ok(restore.indexOf("playbooks/bug-fix.md ===") < restore.indexOf("playbooks/investigation.md ==="), "the playbook opened last comes first");
	assert.ok(!restore.includes(lines(body(path.join(PLAYBOOKS, "feature.md")))[1]), "a playbook only named in a reply is not restored");
	assert.match(restore, /Read one again before you rely on it:\n(- .+\n)*- .+unslop\/SKILL\.md/);

	assert.deepEqual(hook(env, ["antigravity", "prompt"], a.call(6, "/poteto-mode fix it")), {}, "each compaction restores once");
	a.step("CHECKPOINT", { source: "SYSTEM" });
	const [again, reminder] = injected(a.say(env, "go on"));
	assert.match(again, /^Compaction dropped/);
	assert.match(reminder, /^Reminder: poteto-mode is still on\./);
});

test("antigravity: open update_steps items are restored on later turns and after compaction, preferring transcript_full.jsonl", () => {
	const { dir, env } = world();
	const logs = path.join(dir, "logs");
	fs.mkdirSync(logs, { recursive: true });
	const compact = path.join(logs, "transcript.jsonl");
	const full = path.join(logs, "transcript_full.jsonl");
	let steps = 0;
	const append = (compactEntry, fullEntry = compactEntry) => {
		const idx = steps++;
		fs.appendFileSync(compact, JSON.stringify({ step_index: idx, source: "MODEL", status: "DONE", ...compactEntry }) + "\n");
		fs.appendFileSync(full, JSON.stringify({ step_index: idx, source: "MODEL", status: "DONE", ...fullEntry }) + "\n");
	};
	const call = (invocationNum, lastUserInput) => ({ conversationId: "s", invocationNum, initialNumSteps: steps, lastUserInput, transcriptPath: compact, hookEventName: "PreInvocation" });

	append({ type: "USER_INPUT", source: "USER_EXPLICIT", content: "/poteto-mode fix it" });
	hook(env, ["antigravity", "prompt"], call(0, "/poteto-mode fix it"));
	append(
		{ type: "PLANNER_RESPONSE", truncated_fields: ["tool_calls"], tool_calls: [{ name: "read_file", args: { Path: "..." } }] },
		{ type: "PLANNER_RESPONSE", tool_calls: [{ name: "read_file", args: { Path: JSON.stringify(path.join(PLAYBOOKS, "bug-fix.md")) } }] },
	);
	append({
		type: "PLANNER_RESPONSE",
		tool_calls: [{ name: "update_steps", args: { steps: [{ title: "Old step", status: "pending" }] } }],
	});
	append(
		{ type: "PLANNER_RESPONSE", truncated_fields: ["tool_calls"], tool_calls: [{ name: "update_steps", args: { steps: "[{\"title\":\"Repro..." } }] },
		{
			type: "PLANNER_RESPONSE",
			tool_calls: [
				{
					name: "update_steps",
					args: {
						steps: JSON.stringify([
							{ title: "Reproduce the bug", status: "done" },
							{ title: "Fix root cause", status: "in_progress" },
							{ title: "Run tests", status: "pending" },
							{ title: "Optional check", status: "skipped" },
						]),
					},
				},
			],
		},
	);

	append({ type: "USER_INPUT", source: "USER_EXPLICIT", content: "go on" });
	const [reminder] = injected(hook(env, ["antigravity", "prompt"], call(0, "go on")));
	assert.ok(reminder.endsWith("Open steps: #2 Fix root cause (in_progress), #3 Run tests (pending)."), reminder);

	append({ type: "CHECKPOINT", source: "SYSTEM" });
	const [restore] = injected(hook(env, ["antigravity", "prompt"], call(1, "go on")));
	assert.ok(restore.includes("playbooks/bug-fix.md ==="), "reads untruncated playbook path from transcript_full.jsonl");
	assert.ok(restore.includes("Open steps: #2 Fix root cause (in_progress), #3 Run tests (pending)."), restore);
	assert.ok(!restore.includes("Old step") && !restore.includes("Reproduce the bug") && !restore.includes("Optional check"));

	append({
		type: "PLANNER_RESPONSE",
		tool_calls: [{ name: "update_steps", args: { steps: [{ title: "Fix root cause", status: "done" }, { title: "Run tests", status: "done" }] } }],
	});
	append({ type: "USER_INPUT", source: "USER_EXPLICIT", content: "wrap up" });
	const [doneReminder] = injected(hook(env, ["antigravity", "prompt"], call(0, "wrap up")));
	assert.ok(!doneReminder.includes("Open steps:"), "completed checklist emits no open steps line");
});

test("antigravity: each invoke_subagent task starts with worker.md while the mode is on, including nested subagents", () => {
	const { dir, env } = world();
	const worker = fs.readFileSync(path.join(MODE, "worker.md"), "utf8").trim();
	const args = { TypeName: "poteto-agent", Role: "Echo Worker", Prompt: "Reply with exactly: ok" };
	assert.deepEqual(hook(env, ["antigravity", "subagent"], invokeSubagent("a", args)), { decision: "allow" });

	conversation(dir).say(env, "/poteto-mode fix it");
	const reply = hook(env, ["antigravity", "subagent"], invokeSubagent("a", args));
	assert.equal(reply.decision, "allow");
	assert.deepEqual(Object.keys(reply.overwrite), ["Prompt"], "the hook replaces only the task");
	assert.match(reply.overwrite.Prompt, /^The session that started you runs pstack's poteto-mode\./);
	assert.ok(reply.overwrite.Prompt.includes(worker));
	assert.ok(reply.overwrite.Prompt.endsWith("\n\nReply with exactly: ok"));
	assert.deepEqual(hook(env, ["antigravity", "subagent"], invokeSubagent("a", { ...args, Prompt: reply.overwrite.Prompt })), { decision: "allow" }, "a task that already starts with the brief is left alone");

	const listed = hook(env, ["antigravity", "subagent"], invokeSubagent("a", { Subagents: [args, { ...args, Prompt: "second" }] }));
	assert.deepEqual(
		listed.overwrite.Subagents.map((spec) => spec.Prompt.includes(worker) && spec.TypeName),
		["poteto-agent", "poteto-agent"],
	);

	// A subagent started under poteto-mode propagates worker.md to nested subagents it spawns.
	const child = conversation(dir, "mid");
	child.step("SYSTEM_MESSAGE", { source: "SYSTEM", content: `[Message] sender=a content=${reply.overwrite.Prompt}` });
	const nested = hook(env, ["antigravity", "subagent"], { ...invokeSubagent("mid", args), transcriptPath: child.file });
	assert.ok(nested.overwrite?.Prompt.includes(worker), "nested subagent receives worker.md");
	assert.deepEqual(hook(env, ["antigravity", "prompt"], child.call(0, "")), {}, "child itself still receives no parent-turn reminders");

	// A non-poteto subagent or a user prompt that quotes the header does not trigger propagation.
	const plainChild = conversation(dir, "plain");
	plainChild.step("SYSTEM_MESSAGE", { source: "SYSTEM", content: "[Message] sender=other content=normal task" });
	assert.equal(hook(env, ["antigravity", "subagent"], { ...invokeSubagent("plain", args), transcriptPath: plainChild.file }).overwrite, undefined);
	const quotedUser = conversation(dir, "quoted");
	quotedUser.step("USER_INPUT", { source: "USER_EXPLICIT", content: "The session that started you runs pstack's poteto-mode." });
	assert.equal(hook(env, ["antigravity", "subagent"], { ...invokeSubagent("quoted", args), transcriptPath: quotedUser.file }).overwrite, undefined);
});

test("antigravity: a reply is always JSON, even when the skills it needs are gone", () => {
	const { dir, env } = world();
	const copy = path.join(dir, "plugin");
	fs.cpSync(PLUGIN_ROOT, copy, { recursive: true, filter: (src) => path.basename(src) !== "node_modules" });
	const script = path.join(copy, "hooks", "pstack-hook.mjs");
	const a = conversation(dir);
	assert.match(injected(hook(env, ["antigravity", "prompt"], a.call(0, "/poteto-mode fix it"), script))[0], /^The user has entered/);
	fs.rmSync(path.join(copy, "skills", "poteto-mode"), { recursive: true });
	assert.deepEqual(hook(env, ["antigravity", "prompt"], a.call(0, "go on"), script), {});
	assert.deepEqual(hook(env, ["antigravity", "subagent"], invokeSubagent("a", { Prompt: "go" }), script), { decision: "allow" });
	assert.deepEqual(hook(env, ["antigravity", "prompt"], {}, script), {});
});

/** Runs a registered Antigravity handler the way Antigravity does: through the platform shell, in the folder that holds its `hooks.json`. */
function runAntigravity(handler, settingsFile, { env, input }) {
	return parsed(execSync(handler.command, { cwd: path.dirname(settingsFile), input: JSON.stringify(input), env: { ...process.env, ...env }, encoding: "utf8" }));
}

const antigravityHandlers = (settingsFile) => namedHandlersOf(JSON.parse(fs.readFileSync(settingsFile, "utf8")).pstack);
const namedHandlersOf = (hook) => Object.values(hook).flatMap((entries) => entries.flatMap((entry) => entry.hooks ?? [entry]));

for (const scope of ["project", "global"]) {
	test(`a copied antigravity ${scope} install registers hooks that run and find the copied skills`, () => {
		const { dir, env, options } = installed("antigravity", scope, "ho$me `it's");
		const { target } = install(options);
		const ours = antigravityHandlers(target.hooks.settings);
		assert.deepEqual(ours.map((handler) => handler.command.split(" ").slice(-2).join(" ")), ["antigravity prompt", "antigravity subagent"]);

		const prompt = ours[0];
		const a = conversation(dir);
		a.step("USER_INPUT");
		const text = injected(runAntigravity(prompt, target.hooks.settings, { env, input: a.call(0, "/poteto-mode fix it") }))[0];
		const [, worker] = /`Read (.+worker\.md) before anything else\.`/.exec(text);
		assert.equal(path.resolve(worker), path.join(target.skillsRoot, "poteto-mode", "worker.md"));
		assert.ok(text.includes("`/poteto-mode off`"));

		const subagent = runAntigravity(ours[1], target.hooks.settings, { env, input: invokeSubagent("a", { TypeName: "poteto-agent", Role: "Worker", Prompt: "go" }) });
		assert.ok(subagent.overwrite.Prompt.includes(path.join(target.skillsRoot, "poteto-mode", "worker.md").split(path.sep).join("/")));

		const agent = fs.readFileSync(path.join(target.agentsRoot, "poteto-agent.md"), "utf8");
		const fallback = scope === "project" ? "`.agents/skills/poteto-mode/SKILL.md` in the nearest folder up from the working directory that has it." : `\`${target.skillsRef}/poteto-mode/SKILL.md\`.`;
		assert.ok(agent.includes(`With no path, read ${fallback}`));
		assert.ok(!agent.includes("plugins/pstack"));

		fs.rmSync(path.join(target.skillsRoot, "poteto-mode"), { recursive: true });
		a.step("USER_INPUT");
		assert.deepEqual(runAntigravity(prompt, target.hooks.settings, { env, input: a.call(0, "go on") }), {});
	});
}

test("antigravity: install keeps the user's hooks, a second install adds nothing, and uninstall puts the file back", () => {
	const { options } = installed("antigravity", "project");
	const { target } = install(options);
	uninstall(options);
	assert.ok(!fs.existsSync(target.hooks.settings), "a hooks file the install created is removed with it");

	const mine = JSON.stringify({ lint: { PostToolUse: [{ matcher: "write_file", hooks: [{ command: "./lint.sh" }] }] }, gate: { enabled: false, PreInvocation: [{ command: "./gate.sh" }] } }, null, "\t") + "\n";
	fs.mkdirSync(path.dirname(target.hooks.settings), { recursive: true });
	fs.writeFileSync(target.hooks.settings, mine);
	install(options);
	const once = fs.readFileSync(target.hooks.settings, "utf8");
	assert.deepEqual(Object.keys(JSON.parse(once)), ["lint", "gate", "pstack"]);
	install(options);
	assert.equal(fs.readFileSync(target.hooks.settings, "utf8"), once);
	uninstall(options);
	assert.equal(fs.readFileSync(target.hooks.settings, "utf8"), mine);
});

for (const [problem, text, message, uninstalls] of [
	["is not JSON", "{ not json", /is not valid JSON/, false],
	["holds a hook named pstack that pstack did not install", '{"pstack":{"Stop":[{"command":"./mine.sh"}]}}', /has a hook named "pstack" that pstack did not install/, true],
]) {
	test(`antigravity: install stops before changing anything when hooks.json ${problem}, and uninstall ${uninstalls ? "leaves that hook alone" : "stops too"}`, () => {
		const { options } = installed("antigravity", "project");
		const { hooks, skillsRoot } = install(options).target;
		uninstall(options);
		fs.mkdirSync(path.dirname(hooks.settings), { recursive: true });
		fs.writeFileSync(hooks.settings, text);
		assert.throws(() => install(options), message);
		assert.ok(!fs.existsSync(path.join(skillsRoot, "poteto-mode")));
		assert.equal(fs.readFileSync(hooks.settings, "utf8"), text);

		fs.rmSync(hooks.settings);
		install(options);
		fs.writeFileSync(hooks.settings, text);
		if (uninstalls) {
			uninstall(options);
			assert.ok(!fs.existsSync(path.join(skillsRoot, "poteto-mode")));
			assert.equal(fs.readFileSync(hooks.settings, "utf8"), text);
		} else {
			assert.throws(() => uninstall(options), message);
			assert.ok(fs.existsSync(path.join(skillsRoot, "poteto-mode")));
		}
	});
}

test("a global antigravity install follows GEMINI_HOME", () => {
	const { dir, home, env, options } = installed("antigravity", "global");
	const configDir = path.join(dir, "profile");
	const { target } = install({ ...options, configDir });
	assert.equal(target.hooks.settings, path.join(configDir, "config", "hooks.json"));
	assert.equal(target.skillsRoot, path.join(configDir, "config", "skills"));
	assert.ok(!fs.existsSync(path.join(home, ".gemini")));

	const a = conversation(dir);
	a.step("USER_INPUT");
	const text = injected(runAntigravity(antigravityHandlers(target.hooks.settings)[0], target.hooks.settings, { env, input: a.call(0, "/poteto-mode fix it") }))[0];
	const [, worker] = /`Read (.+worker\.md) before anything else\.`/.exec(text);
	assert.equal(path.resolve(worker), path.join(target.skillsRoot, "poteto-mode", "worker.md"));

	uninstall({ ...options, configDir });
	assert.ok(!fs.existsSync(target.hooks.settings));
	assert.ok(!fs.existsSync(target.skillsRoot) || fs.readdirSync(target.skillsRoot).length === 0);
});
