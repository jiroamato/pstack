import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { PLUGIN_ROOT } from "../lib/install.js";

/** Each harness's agent files, the adapter its `poteto-agent` sends the agent to, its poteto-mode command, and its `generalPurpose`. */
const HARNESSES = [
	{ name: "Claude Code", dir: path.join("agents", "claude"), ext: ".md", command: "/poteto-mode", general: "generalPurpose" },
	{ name: "Codex", dir: path.join("codex", "agents"), ext: ".toml", command: "$poteto-mode", general: "default" },
	{ name: "Antigravity", dir: "agents", ext: ".md", command: "/poteto-mode", general: "self" },
];

const read = ({ dir, ext }, agent) => fs.readFileSync(path.join(PLUGIN_ROOT, dir, agent + ext), "utf8").replace(/\r\n/g, "\n");

/** What the agent is told: a Markdown agent's body, or a Codex agent's `developer_instructions`. */
function instructions(harness, agent) {
	const text = read(harness, agent);
	const body = harness.ext === ".toml" ? /^developer_instructions = """\n([\s\S]*?)"""$/m.exec(text)?.[1] : text.replace(/^---\n[\s\S]*?\n---\n/, "");
	assert.ok(body, `${harness.dir}/${agent}${harness.ext} has no instructions`);
	assert.ok(harness.ext !== ".toml" || !body.includes("\\"), `${harness.dir}/${agent}${harness.ext}: Codex reads a backslash in a """ string as an escape, so its text would differ from this`);
	return body.trim();
}

/** What the parent reads when it picks an agent, with the harness's own command and `generalPurpose` swapped for shared names. */
function description(harness, agent) {
	const text = read(harness, agent);
	const value = (harness.ext === ".toml" ? /^description = "(.*)"$/m : /^description: (.*)$/m).exec(text)?.[1];
	assert.ok(value, `${harness.dir}/${agent}${harness.ext} has no description`);
	return value.replaceAll(harness.command, "<command>").replaceAll("`" + harness.general + "`", "<general>");
}

for (const agent of ["comment-sicko", "poteto-agent"]) {
	test(`${agent} has the same description in every harness`, () => {
		const [first, ...rest] = HARNESSES.map((harness) => description(harness, agent));
		for (const other of rest) assert.equal(other, first);
	});
}

test("comment-sicko tells the agent the same thing in every harness", () => {
	const [first, ...rest] = HARNESSES.map((harness) => instructions(harness, "comment-sicko"));
	for (const other of rest) assert.equal(other, first);
});

test("poteto-agent reads poteto-mode in full, stops without it, and reads its own harness's adapter", () => {
	for (const harness of HARNESSES) {
		const body = instructions(harness, "poteto-agent");
		for (const rule of [
			"Read the `poteto-mode` skill's `SKILL.md` in full before doing any work, including its inline Principles index.",
			"Use the absolute path your parent gave you.",
			"does not mean pstack is absent.",
			"If no such file exists, stop and tell your parent.",
			"Navigate to a leaf `principle-*` skill whenever you apply that principle.",
			`read the ${harness.name} adapter that poteto-mode links near its top.`,
		]) {
			assert.ok(body.includes(rule), `${harness.name} poteto-agent lacks: ${rule}`);
		}
	}
});
