import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { install, uninstall, readManifest, PLUGIN_ROOT } from "../lib/install.js";

const SCRIPT = path.join(PLUGIN_ROOT, "hooks", "pstack-hook.mjs");
const SKILLS = path.join(PLUGIN_ROOT, "skills");
const MODE = path.join(SKILLS, "poteto-mode");
const PLAYBOOKS = path.join(MODE, "playbooks");
/** `limit` is the most characters one hook reply may hold. Claude Code allows 10,000. Codex allows any number once the hook's manifest entry lifts its limit. */
const HARNESSES = {
	claude: { invocations: ["/pstack:poteto-mode fix it", "/poteto-mode fix it", "/poteto-mode"], off: "/pstack:poteto-mode off", adapter: "claude-code.md", limit: 10_000 },
	codex: { invocations: ["$pstack:poteto-mode fix it", "fix it with $poteto-mode", "$poteto-mode"], off: "$poteto-mode off", adapter: "codex.md", limit: Infinity },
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
	fs.writeFileSync(path.join(env.CODEX_HOME, "pstack-models.md"), "# defaults: 3\nbug-fix: gpt-6.1-sol xhigh\n");

	hook(env, ["codex", "prompt"], { session_id: "a", prompt: "$poteto-mode add days" });
	const resume = { session_id: "a", source: "resume", transcript_path: rollout };
	assert.deepEqual(restored(env, "codex", resume), []);

	assert.equal(hook(env, ["codex", "compacted"], { session_id: "a", trigger: "auto" }), undefined);
	const text = restored(env, "codex", resume).join("\n");
	for (const file of [path.join(MODE, "SKILL.md"), path.join(PLUGIN_ROOT, "docs", "harness", "codex.md"), path.join(PLAYBOOKS, "feature.md")]) {
		for (const line of lines(body(file))) assert.ok(text.includes(line), `${path.basename(file)} line missing after restore: ${line.slice(0, 80)}`);
	}
	assert.ok(text.includes("bug-fix: gpt-6.1-sol xhigh"));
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
			assert.equal(path.resolve(worker), path.join(target.skillsRoot, "poteto-mode", "worker.md"));
			assert.ok(fs.existsSync(worker));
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
