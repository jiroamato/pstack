import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { install, PLUGIN_ROOT } from "../lib/install.js";

const LINK = /\]\(([^)\s]+)\)/g;
const CLAUDE_ADAPTER = "](../../docs/harness/claude-code.md)";
const CODEX_ADAPTER = "](../../docs/harness/codex.md)";
const ANTIGRAVITY_ADAPTER = "](../../docs/harness/antigravity.md)";

function markdownFiles(dir) {
	return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const file = path.join(dir, entry.name);
		if (entry.isDirectory()) return entry.name === "node_modules" ? [] : markdownFiles(file);
		return entry.name.endsWith(".md") ? [file] : [];
	});
}

function brokenLinks(dirs) {
	const broken = [];
	for (const file of dirs.flatMap(markdownFiles)) {
		for (const [, href] of fs.readFileSync(file, "utf8").matchAll(LINK)) {
			if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith("#") || href.startsWith("/")) continue;
			const target = href.replace(/[#?].*/, "");
			if (/\.(png|jpe?g|gif|svg)$/i.test(target)) continue;
			if (target && !fs.existsSync(path.resolve(path.dirname(file), target))) broken.push(`${file}: ${href}`);
		}
	}
	return broken;
}

test("every relative link in the plugin resolves", () => {
	assert.deepEqual(brokenLinks([PLUGIN_ROOT]), []);
});

test("every skill that names one adapter names all three", () => {
	const skills = path.join(PLUGIN_ROOT, "skills");
	const missing = fs
		.readdirSync(skills)
		.map((name) => path.join(skills, name, "SKILL.md"))
		.filter((file) => fs.existsSync(file))
		.filter((file) => {
			const text = fs.readFileSync(file, "utf8");
			const named = [CLAUDE_ADAPTER, CODEX_ADAPTER, ANTIGRAVITY_ADAPTER].map((adapter) => text.includes(adapter));
			return named.some(Boolean) && !named.every(Boolean);
		});
	assert.deepEqual(missing, []);
});

for (const agent of ["claude", "codex", "antigravity"]) {
	test(`a copied ${agent} install resolves every relative link`, () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pstack-links-"));
		const { target } = install({ agent, scope: "global", cwd: dir, home: dir });
		const mode = fs.readFileSync(path.join(target.skillsRoot, "poteto-mode", "SKILL.md"), "utf8");
		for (const adapter of ["claude-code", "codex", "antigravity"]) {
			assert.ok(fs.existsSync(path.join(target.docsRoot, "docs", "harness", `${adapter}.md`)));
			assert.ok(mode.includes(`](../../pstack/docs/harness/${adapter}.md)`));
		}
		assert.deepEqual(brokenLinks([target.skillsRoot, target.docsRoot]), []);
	});
}
