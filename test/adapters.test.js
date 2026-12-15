import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { listSkills, PLUGIN_ROOT } from "../lib/install.js";

const SKILLS = path.join(PLUGIN_ROOT, "skills");
const ADAPTERS = ["claude-code", "codex", "antigravity"];
const PORT_OWNED = new Set(["kiss", "pstack-harness", "make-bot-ui", "deslop", "control-ui", "control-cli"]);

/**
 * Cursor names a skill can use, each with the text an adapter row must contain.
 * The first block mirrors TERMS in upstream's scripts/generate-pstack-harness-trees.mjs.
 * The second block is names upstream's Claude Code adapter leaves out.
 */
const TERMS = [
	{ key: "`Task`", re: /`Task`|\bTask (tool|subagent|call)/ },
	{ key: "`AskQuestion`", re: /AskQuestion/ },
	{ key: "todolist", re: /\btodo ?list\b/i },
	{ key: "generalPurpose", re: /generalPurpose/ },
	{ key: "poteto-agent", re: /poteto-agent/ },
	{ key: "comment-sicko", re: /comment-sicko/ },
	{ key: "`readonly: true`", re: /readonly: (true|false)|readonly\/Ask/ },
	{ key: '`environment: "cloud"`', re: /environment: "(cloud|local)"/ },
	{ key: "cloud_base_branch", re: /cloud_base_branch/ },
	{ key: "`run_in_background: true`", re: /run_in_background/ },
	{ key: "`resume`", re: /`resume`/ },
	{ key: "`file_attachments`", re: /file_attachments/ },
	{ key: "claude-", re: /\bclaude-[a-z]+-\d/ },
	{ key: "grok-", re: /\bgrok-\d/ },
	{ key: "gpt-", re: /\bgpt-\d/ },
	{ key: "inherit-parent", re: /inherit-parent/ },
	{ key: "pstack-models.mdc", re: /pstack-models\.mdc/ },
	{ key: ".cursor/skills/", re: /\.cursor\/skills/ },
	{ key: "~/.cursor/plugins/", re: /\.cursor\/plugins|\.cursor-plugin/ },
	{ key: ".cursor/rules/", re: /\.cursor\/rules|always-applied rule/ },
	{ key: "agent-transcripts", re: /agent-transcripts|\.cursor\/projects/ },
	{ key: "Cursor-only features", re: /Bugbot|Cursor [Aa]utomation|cursor\.(sh|com)\/automations|[Cc]loud [Aa]gent|built-in PR tool/ },

	{ key: "gemini-", re: /\bgemini-\d/ },
	{ key: "`/loop`", re: /`\/loop`|\/loop until/ },
	{ key: "`/visualize`", re: /\/visualize/ },
	{ key: "`create-skill`", re: /`create-skill`/ },
	{ key: "`cursor-team-kit`", re: /cursor-team-kit/ },
	{ key: "store", re: /root agent's store/ },
	{ key: "Custom Mode", re: /Custom Mode/ },
	{ key: "A different vendor", re: /another vendor|parent's vendor|different vendor/ },
	{ key: "image-generation tool", re: /image-generation tool/ },
];
const ROUTE_KEY = "Run another pstack skill";

function markdown(dir) {
	return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const file = path.join(dir, entry.name);
		if (entry.isDirectory()) return entry.name === "node_modules" ? [] : markdown(file);
		return entry.name.endsWith(".md") ? [file] : [];
	});
}

function cursorNamesBySkill() {
	const skills = listSkills().filter((name) => !PORT_OWNED.has(name));
	const users = new Map();
	const use = (key, skill) => users.set(key, [...(users.get(key) ?? []), skill]);
	for (const skill of skills) {
		const others = skills.filter((name) => name !== skill).join("|");
		const route = new RegExp(`the \\*\\*(?<bold>${others})\\*\\* skill|\`/(?<command>${others})\``, "g");
		const used = new Set();
		for (const file of markdown(path.join(SKILLS, skill))) {
			const text = fs.readFileSync(file, "utf8");
			for (const term of TERMS) if (term.re.test(text)) used.add(term.key);
			const bare = (line) =>
				[...line.matchAll(route)].some(({ groups }) => !line.includes(`(../${groups.bold ?? groups.command}/`));
			if (text.split("\n").some(bare)) used.add(ROUTE_KEY);
		}
		for (const key of used) use(key, skill);
	}
	return users;
}

for (const name of ADAPTERS) {
	test(`the ${name} adapter has a row for every Cursor name a skill uses`, () => {
		const adapter = fs.readFileSync(path.join(PLUGIN_ROOT, "docs", "harness", `${name}.md`), "utf8");
		const missing = [...cursorNamesBySkill()]
			.filter(([key]) => !adapter.includes(key))
			.map(([key, skills]) => `${key}, used by ${skills.join(", ")}`);
		assert.deepEqual(missing, []);
	});
}

test("every adapter has the same T3 Code section", () => {
	const [claude, ...others] = ADAPTERS.map((name) => {
		const adapter = fs.readFileSync(path.join(PLUGIN_ROOT, "docs", "harness", `${name}.md`), "utf8");
		return adapter.split(/^## /m).find((part) => part.startsWith("T3 Code\n"));
	});
	assert.match(claude ?? "", /`gemini-\*`/);
	for (const other of others) assert.equal(other, claude);
});

test("no skill or adapter names a `-fast` model slug", () => {
	const files = [...markdown(SKILLS), ...markdown(path.join(PLUGIN_ROOT, "docs"))];
	const fast = files.filter((file) => /\b(claude|gemini|gpt|grok)-[\w.-]*-fast\b/.test(fs.readFileSync(file, "utf8")));
	assert.deepEqual(
		fast.map((file) => path.relative(PLUGIN_ROOT, file)),
		[],
	);
});

test("every skill that uses a Cursor name links every adapter", () => {
	const used = new Set([...cursorNamesBySkill().values()].flat());
	const unlinked = [...used].filter((skill) => {
		const text = fs.readFileSync(path.join(SKILLS, skill, "SKILL.md"), "utf8");
		return !ADAPTERS.every((name) => text.includes(`docs/harness/${name}.md)`));
	});
	assert.deepEqual(unlinked, []);
});
