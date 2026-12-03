import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { install, uninstall, listSkills, findConflicts, VERSION } from "../lib/install.js";
import { resolveTarget } from "../lib/targets.js";

const BIN = fileURLToPath(new URL("../bin/pstack.js", import.meta.url));

function sandbox() {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pstack-"));
	const cwd = path.join(dir, "project");
	const home = path.join(dir, "home");
	fs.mkdirSync(cwd);
	fs.mkdirSync(home);
	return { cwd, home };
}

test("installs skills and agents for Claude Code in a project", () => {
	const { cwd, home } = sandbox();
	const result = install({ agent: "claude", scope: "project", cwd, home });

	assert.equal(result.skills.length, listSkills().length);
	assert.ok(result.skills.includes("poteto-mode"));
	assert.ok(fs.existsSync(path.join(cwd, ".claude", "skills", "poteto-mode", "SKILL.md")));
	assert.ok(fs.existsSync(path.join(cwd, ".claude", "skills", "poteto-mode", "playbooks", "feature.md")));
	assert.deepEqual(result.agents, ["comment-sicko", "poteto-agent"]);

	const agent = fs.readFileSync(path.join(cwd, ".claude", "agents", "poteto-agent.md"), "utf8");
	assert.ok(!agent.includes("CLAUDE_PLUGIN_ROOT"));
	assert.ok(agent.includes("./.claude/skills/poteto-mode/SKILL.md"));

	const manifest = JSON.parse(fs.readFileSync(path.join(cwd, ".claude", "pstack.json"), "utf8"));
	assert.equal(manifest.version, VERSION);
	assert.equal(manifest.agent, "claude");
	assert.equal(manifest.scope, "project");
	assert.ok(!fs.existsSync(path.join(home, ".claude")));
});

test("installs skills and agents for Codex globally", () => {
	const { cwd, home } = sandbox();
	install({ agent: "codex", scope: "global", cwd, home });

	assert.ok(fs.existsSync(path.join(home, ".agents", "skills", "tdd", "SKILL.md")));
	assert.ok(fs.existsSync(path.join(home, ".agents", "skills", "tdd", "agents", "openai.yaml")));
	const agent = fs.readFileSync(path.join(home, ".codex", "agents", "poteto-agent.toml"), "utf8");
	assert.ok(agent.startsWith("# Installed by npx @jiroamato/pstack"));
	assert.ok(agent.includes("poteto-mode path: ~/.agents/skills/poteto-mode/SKILL.md"));
	assert.ok(!/^model/m.test(agent), "a model in the agent file would override what each spawn passes");
	assert.ok(fs.existsSync(path.join(home, ".codex", "agents", "comment-sicko.toml")));
	assert.ok(!fs.existsSync(path.join(cwd, ".agents")));
});

test("re-running upgrades in place and drops skills the package no longer ships", () => {
	const { cwd, home } = sandbox();
	install({ agent: "claude", scope: "project", cwd, home });
	const target = resolveTarget({ agent: "claude", scope: "project", cwd, home });
	const manifest = target.manifest;

	const stale = path.join(target.skillsRoot, "retired-skill");
	fs.mkdirSync(stale);
	fs.writeFileSync(path.join(stale, "SKILL.md"), "old");
	const recorded = JSON.parse(fs.readFileSync(manifest, "utf8"));
	recorded.skills.push("retired-skill");
	fs.writeFileSync(manifest, JSON.stringify(recorded));
	fs.writeFileSync(path.join(target.skillsRoot, "tdd", "SKILL.md"), "edited locally");

	const result = install({ agent: "claude", scope: "project", cwd, home });
	assert.equal(result.upgraded, true);
	assert.ok(!fs.existsSync(stale));
	assert.notEqual(fs.readFileSync(path.join(target.skillsRoot, "tdd", "SKILL.md"), "utf8"), "edited locally");
});

test("marks shebang scripts executable even when the package lost the bit", { skip: process.platform === "win32" && "Windows has no execute bit" }, () => {
	const { cwd, home } = sandbox();
	const pluginRoot = path.join(path.dirname(cwd), "plugin");
	const scripts = path.join(pluginRoot, "skills", "demo", "scripts");
	fs.mkdirSync(scripts, { recursive: true });
	fs.mkdirSync(path.join(pluginRoot, "agents", "claude"), { recursive: true });
	fs.writeFileSync(path.join(pluginRoot, "skills", "demo", "SKILL.md"), "demo");
	fs.writeFileSync(path.join(scripts, "run"), "#!/bin/sh\necho ok\n", { mode: 0o644 });
	fs.writeFileSync(path.join(scripts, "data.txt"), "not a script\n", { mode: 0o644 });

	const { target } = install({ agent: "claude", scope: "project", cwd, home, pluginRoot });
	const installed = path.join(target.skillsRoot, "demo", "scripts");
	assert.equal(execFileSync(path.join(installed, "run"), { encoding: "utf8" }), "ok\n");
	assert.equal(fs.statSync(path.join(installed, "data.txt")).mode & 0o111, 0);
});

test("refuses to overwrite a same-named skill it did not install unless forced", () => {
	const { cwd, home } = sandbox();
	const own = path.join(cwd, ".claude", "skills", "tdd");
	fs.mkdirSync(own, { recursive: true });
	fs.writeFileSync(path.join(own, "SKILL.md"), "mine");

	assert.deepEqual(findConflicts(resolveTarget({ agent: "claude", scope: "project", cwd, home })), ["tdd"]);
	assert.throws(() => install({ agent: "claude", scope: "project", cwd, home }), /not installed by pstack: tdd/);
	assert.equal(fs.readFileSync(path.join(own, "SKILL.md"), "utf8"), "mine");

	install({ agent: "claude", scope: "project", cwd, home, force: true });
	assert.notEqual(fs.readFileSync(path.join(own, "SKILL.md"), "utf8"), "mine");
});

for (const [agent, file] of [
	["claude", ".claude/agents/comment-sicko.md"],
	["codex", ".codex/agents/comment-sicko.toml"],
	["antigravity", ".agents/agents/comment-sicko.md"],
]) {
	test(`${agent}: refuses to overwrite a same-named agent it did not install, and a re-install keeps its own`, () => {
		const { cwd, home } = sandbox();
		const own = path.join(cwd, ...file.split("/"));
		fs.mkdirSync(path.dirname(own), { recursive: true });
		fs.writeFileSync(own, "mine");

		assert.deepEqual(findConflicts(resolveTarget({ agent, scope: "project", cwd, home })), [file]);
		assert.throws(() => install({ agent, scope: "project", cwd, home }), /not installed by pstack: .*comment-sicko/);
		assert.equal(fs.readFileSync(own, "utf8"), "mine");

		fs.rmSync(own);
		install({ agent, scope: "project", cwd, home });
		assert.deepEqual(findConflicts(resolveTarget({ agent, scope: "project", cwd, home })), []);
	});
}

test("codex: takes over the agents setup-pstack copied from a plugin install", () => {
	const { cwd, home } = sandbox();
	const agents = path.join(home, ".codex", "agents");
	fs.mkdirSync(agents, { recursive: true });
	for (const name of ["comment-sicko", "poteto-agent"]) {
		fs.copyFileSync(path.join(import.meta.dirname, "..", "pstack", "codex", "agents", `${name}.toml`), path.join(agents, `${name}.toml`));
	}

	assert.deepEqual(findConflicts(resolveTarget({ agent: "codex", scope: "global", cwd, home })), []);
	install({ agent: "codex", scope: "global", cwd, home });
	assert.ok(fs.readFileSync(path.join(agents, "poteto-agent.toml"), "utf8").startsWith("# Installed by npx @jiroamato/pstack."));
});

test("explains a file sitting where the skills directory should be, before touching anything", () => {
	const { cwd, home } = sandbox();
	fs.mkdirSync(path.join(cwd, ".claude"));
	fs.writeFileSync(path.join(cwd, ".claude", "skills"), "../.agents/skills");

	assert.throws(
		() => install({ agent: "claude", scope: "project", cwd, home }),
		/\.claude[\\/]skills exists but is not a directory\. It is a file containing "\.\.\/\.agents\/skills"\./,
	);
	assert.ok(!fs.existsSync(path.join(cwd, ".claude", "agents")));
	assert.ok(!fs.existsSync(path.join(cwd, ".claude", "pstack.json")));
});

test("uninstall removes exactly what the manifest lists and leaves the user's files", () => {
	const { cwd, home } = sandbox();
	const mine = path.join(cwd, ".claude", "skills", "my-skill");
	fs.mkdirSync(mine, { recursive: true });
	fs.writeFileSync(path.join(mine, "SKILL.md"), "mine");
	fs.mkdirSync(path.join(cwd, ".claude", "agents"), { recursive: true });
	fs.writeFileSync(path.join(cwd, ".claude", "agents", "my-agent.md"), "mine");

	install({ agent: "claude", scope: "project", cwd, home });
	const removed = uninstall({ agent: "claude", scope: "project", cwd, home });
	assert.equal(removed.skills.length, listSkills().length);
	assert.ok(!fs.existsSync(path.join(cwd, ".claude", "skills", "poteto-mode")));
	assert.ok(!fs.existsSync(path.join(cwd, ".claude", "agents", "poteto-agent.md")));
	assert.ok(!fs.existsSync(path.join(cwd, ".claude", "pstack.json")));
	assert.ok(fs.existsSync(path.join(mine, "SKILL.md")));
	assert.ok(fs.existsSync(path.join(cwd, ".claude", "agents", "my-agent.md")));
	assert.equal(uninstall({ agent: "claude", scope: "project", cwd, home }), null);
});

test("the CLI runs non-interactively with flags", () => {
	const { cwd, home } = sandbox();
	const env = { ...process.env, HOME: home, USERPROFILE: home };
	const out = execFileSync(process.execPath, [BIN, "--agent", "codex", "--scope", "project"], { cwd, env, encoding: "utf8" });
	assert.match(out, /Installed pstack .* for Codex/);
	assert.ok(fs.existsSync(path.join(cwd, ".agents", "skills", "poteto-mode", "SKILL.md")));
	assert.ok(fs.existsSync(path.join(cwd, ".codex", "agents", "poteto-agent.toml")));

	const again = execFileSync(process.execPath, [BIN, "--agent", "codex", "--scope", "project"], { cwd, env, encoding: "utf8" });
	assert.match(again, /Updated pstack/);

	const gone = execFileSync(process.execPath, [BIN, "uninstall", "--agent", "codex", "--scope", "project"], { cwd, env, encoding: "utf8" });
	assert.match(gone, /Removed \d+ skills and 2 agents/);
	assert.ok(!fs.existsSync(path.join(cwd, ".agents", "skills", "poteto-mode")));
});

test("the CLI fails fast without flags when stdin is not a terminal", () => {
	const { cwd, home } = sandbox();
	assert.throws(
		() => execFileSync(process.execPath, [BIN], { cwd, env: { ...process.env, HOME: home, USERPROFILE: home }, encoding: "utf8", stdio: "pipe" }),
		/pass --agent and --scope/,
	);
});

test("installs the docs folder beside the skills and uninstall removes it", () => {
	const { cwd, home } = sandbox();
	const { target } = install({ agent: "claude", scope: "project", cwd, home });
	assert.equal(target.docsRoot, path.join(cwd, ".claude", "pstack"));
	assert.ok(fs.existsSync(path.join(target.docsRoot, "README.md")));
	assert.ok(fs.existsSync(path.join(target.docsRoot, "docs", "harness", "claude-code.md")));
	assert.equal(JSON.parse(fs.readFileSync(target.manifest, "utf8")).docs, true);

	uninstall({ agent: "claude", scope: "project", cwd, home });
	assert.ok(!fs.existsSync(target.docsRoot));
});

test("refuses to overwrite a pstack folder it did not install unless forced", () => {
	const { cwd, home } = sandbox();
	const own = path.join(cwd, ".agents", "pstack");
	fs.mkdirSync(own, { recursive: true });
	fs.writeFileSync(path.join(own, "notes.md"), "mine");

	assert.deepEqual(findConflicts(resolveTarget({ agent: "codex", scope: "project", cwd, home })), [".agents/pstack"]);
	assert.throws(() => install({ agent: "codex", scope: "project", cwd, home }), /not installed by pstack: \.agents\/pstack/);
	assert.ok(fs.existsSync(path.join(own, "notes.md")));
});

test("installs skills, agents, and hooks for Antigravity in a project, and globally under ~/.gemini/config", () => {
	const { cwd, home } = sandbox();
	const project = install({ agent: "antigravity", scope: "project", cwd, home });
	assert.deepEqual(project.agents, ["comment-sicko", "poteto-agent"]);
	for (const file of ["skills/poteto-mode/SKILL.md", "agents/poteto-agent.md", "pstack/hooks/pstack-hook.mjs", "hooks.json", "pstack-antigravity.json"]) {
		assert.ok(fs.existsSync(path.join(cwd, ".agents", ...file.split("/"))), file);
	}
	const agent = fs.readFileSync(path.join(cwd, ".agents", "agents", "poteto-agent.md"), "utf8");
	assert.match(agent, /^---\nname: poteto-agent\n[\s\S]*\nmainAgent: false\n---\n/);
	assert.ok(agent.includes("With no path, read `.agents/skills/poteto-mode/SKILL.md` in the nearest folder up from the working directory that has it."));
	assert.ok(!fs.existsSync(path.join(home, ".gemini")));

	const global = install({ agent: "antigravity", scope: "global", cwd, home });
	assert.equal(global.target.skillsRef, "~/.gemini/config/skills");
	for (const file of ["skills/tdd/SKILL.md", "agents/comment-sicko.md", "pstack/docs/harness/antigravity.md", "hooks.json", "pstack-antigravity.json"]) {
		assert.ok(fs.existsSync(path.join(home, ".gemini", "config", ...file.split("/"))), file);
	}
	const sicko = fs.readFileSync(path.join(home, ".gemini", "config", "agents", "comment-sicko.md"), "utf8");
	assert.ok(!/^tools:/m.test(sicko), "a tool name the running Antigravity does not know can hang the subagent");
});

test("a Codex and an Antigravity project install share .agents/skills, and each uninstall keeps what the other uses", () => {
	const { cwd, home } = sandbox();
	install({ agent: "codex", scope: "project", cwd, home });
	const antigravity = resolveTarget({ agent: "antigravity", scope: "project", cwd, home });
	assert.deepEqual(findConflicts(antigravity), []);
	install({ agent: "antigravity", scope: "project", cwd, home });
	const skills = path.join(cwd, ".agents", "skills");

	const codex = uninstall({ agent: "codex", scope: "project", cwd, home });
	assert.deepEqual(codex.skills, []);
	assert.equal(codex.kept, listSkills().length);
	assert.deepEqual(codex.keptFor, ["Antigravity"]);
	assert.ok(fs.existsSync(path.join(skills, "poteto-mode", "SKILL.md")));
	assert.ok(fs.existsSync(path.join(cwd, ".agents", "pstack", "hooks", "pstack-hook.mjs")));
	assert.ok(!fs.existsSync(path.join(cwd, ".codex")));

	uninstall({ agent: "antigravity", scope: "project", cwd, home });
	assert.ok(!fs.existsSync(path.join(cwd, ".agents")), "nothing is left once both are gone");
});

/** A home whose `~/.claude/skills` links to `~/.agents/skills`, so Claude Code and Codex read one skills folder. */
function linkedHome() {
	const { cwd, home } = sandbox();
	fs.mkdirSync(path.join(home, ".agents", "skills"), { recursive: true });
	fs.mkdirSync(path.join(home, ".claude"));
	fs.symlinkSync(path.join(home, ".agents", "skills"), path.join(home, ".claude", "skills"), "junction");
	return { cwd, home };
}

for (const last of ["claude", "codex"]) {
	test(`global installs share a skills folder linked to another, and each uninstall keeps what the other uses (${last} last)`, () => {
		const { cwd, home } = linkedHome();
		install({ agent: "claude", scope: "global", cwd, home });
		assert.deepEqual(findConflicts(resolveTarget({ agent: "codex", scope: "global", cwd, home })), []);
		install({ agent: "codex", scope: "global", cwd, home });
		const link = path.join(home, ".claude", "skills");
		const folder = path.join(home, ".agents", "skills");
		const docs = { claude: path.join(home, ".claude", "pstack"), codex: path.join(home, ".agents", "pstack") };
		assert.ok(fs.existsSync(docs.claude) && fs.existsSync(docs.codex), "each install keeps its own docs folder");

		const first = last === "claude" ? "codex" : "claude";
		const removed = uninstall({ agent: first, scope: "global", cwd, home });
		assert.deepEqual(removed.skills, []);
		assert.equal(removed.kept, listSkills().length);
		assert.deepEqual(removed.keptFor, [last === "claude" ? "Claude Code" : "Codex"]);
		assert.ok(fs.existsSync(path.join(link, "poteto-mode", "SKILL.md")));
		assert.ok(!fs.existsSync(docs[first]), "the docs folders are separate, so the first uninstall removes its own");
		assert.ok(fs.existsSync(path.join(docs[last], "hooks", "pstack-hook.mjs")));

		uninstall({ agent: last, scope: "global", cwd, home });
		assert.deepEqual(fs.readdirSync(folder), []);
		assert.ok(fs.lstatSync(link).isSymbolicLink(), "the user's link stays");
		assert.equal(fs.realpathSync.native(link), fs.realpathSync.native(folder), "and still leads to its folder");
	});
}

test("the CLI says when a global install's skills folder is another agent's too, until that agent has its own install", () => {
	const { cwd, home } = linkedHome();
	const env = { ...process.env, HOME: home, USERPROFILE: home };
	for (const key of ["CLAUDE_CONFIG_DIR", "CODEX_HOME", "GEMINI_HOME"]) delete env[key];
	const cli = (...args) => execFileSync(process.execPath, [BIN, ...args, "--scope", "global"], { cwd, env, encoding: "utf8" });
	const note = "~/.claude/skills is the same folder as ~/.agents/skills, where Codex reads skills too.\nInstall pstack for Codex as well";
	assert.ok(cli("--agent", "claude").includes(note));
	assert.match(cli("--agent", "codex"), /Installed pstack .* for Codex/);
	assert.ok(!cli("--agent", "claude").includes(note));
	assert.match(cli("uninstall", "--agent", "codex"), /Kept \d+ skills there that the Claude Code install also uses/);
});

test("every plugin manifest carries the package's version", () => {
	const root = fileURLToPath(new URL("../pstack", import.meta.url));
	for (const manifest of [".claude-plugin/plugin.json", ".codex-plugin/plugin.json", ".antigravity-plugin/plugin.json"]) {
		assert.equal(JSON.parse(fs.readFileSync(path.join(root, manifest), "utf8")).version, VERSION, manifest);
	}
});

test("the CLI installs and uninstalls for Antigravity", () => {
	const { cwd, home } = sandbox();
	const env = { ...process.env, HOME: home, USERPROFILE: home };
	delete env.GEMINI_HOME;
	const out = execFileSync(process.execPath, [BIN, "--agent", "antigravity", "--scope", "global"], { cwd, env, encoding: "utf8" });
	assert.match(out, /Installed pstack .* for Antigravity: \d+ skills in ~\/\.gemini\/config\/skills/);
	assert.match(out, /\/poteto-mode <task>/);
	const gone = execFileSync(process.execPath, [BIN, "uninstall", "--agent", "antigravity", "--scope", "global"], { cwd, env, encoding: "utf8" });
	assert.match(gone, /Removed \d+ skills and 2 agents/);
	assert.ok(!fs.existsSync(path.join(home, ".gemini", "config")), "the folders the install made go with it");
});
