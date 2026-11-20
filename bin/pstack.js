#!/usr/bin/env node
import { parseArgs } from "node:util";
import { AGENTS, SCOPES, resolveTarget } from "../lib/targets.js";
import { install, uninstall, findConflicts, VERSION } from "../lib/install.js";
import { select, confirm } from "../lib/prompt.js";

const USAGE = `pstack ${VERSION}

Usage:
  npx @jiroamato/pstack [install] [options]
  npx @jiroamato/pstack uninstall [options]

Options:
  --agent <claude|codex>     which harness to install for
  --scope <project|global>   this project (cwd) or your home directory
  --force                    overwrite same-named skills or a pstack folder that pstack did not install
  --help                     show this text

With no options the command asks. Re-running install upgrades in place.`;

function fail(message) {
	process.stderr.write(`pstack: ${message}\n`);
	process.exit(1);
}

async function main() {
	const { values, positionals } = parseArgs({
		allowPositionals: true,
		options: {
			agent: { type: "string" },
			scope: { type: "string" },
			force: { type: "boolean", default: false },
			help: { type: "boolean", default: false },
		},
	});
	if (values.help) return console.log(USAGE);

	const command = positionals[0] ?? "install";
	if (!["install", "uninstall"].includes(command)) fail(`unknown command "${command}"\n\n${USAGE}`);
	if (values.agent && !AGENTS[values.agent]) fail(`--agent must be one of: ${Object.keys(AGENTS).join(", ")}`);
	if (values.scope && !SCOPES[values.scope]) fail(`--scope must be one of: ${Object.keys(SCOPES).join(", ")}`);

	const interactive = process.stdin.isTTY;
	if ((!values.agent || !values.scope) && !interactive) fail("pass --agent and --scope when stdin is not a terminal");

	const agent =
		values.agent ??
		(await select(
			`Which agent should pstack be ${command}ed for?`,
			Object.entries(AGENTS).map(([value, spec]) => ({ value, label: spec.label })),
		));
	const scope =
		values.scope ??
		(await select(
			`Where should it be ${command}ed?`,
			Object.entries(SCOPES).map(([value, spec]) => ({ value, label: `${spec.label} (${spec.describe(process.cwd())})` })),
		));

	if (command === "uninstall") {
		const removed = uninstall({ agent, scope });
		if (!removed) return console.log(`Nothing to remove: no pstack install found for ${AGENTS[agent].label} (${scope}).`);
		return console.log(`Removed ${removed.skills.length} skills and ${removed.agents.length} agents from ${removed.target.skillsRef}.`);
	}

	let force = values.force;
	const conflicts = force ? [] : findConflicts(resolveTarget({ agent, scope }));
	if (conflicts.length > 0) {
		console.log(`These already exist and were not installed by pstack: ${conflicts.join(", ")}`);
		if (!interactive || !(await confirm("Overwrite them?"))) fail("aborted. Re-run with --force to overwrite.");
		force = true;
	}

	const result = install({ agent, scope, force });
	const verb = result.upgraded ? "Updated" : "Installed";
	console.log(`${verb} pstack ${VERSION} for ${AGENTS[agent].label}: ${result.skills.length} skills in ${result.target.skillsRef}, ${result.agents.length} agents next to them.`);
	console.log(agent === "claude" ? nextStepsClaude() : nextStepsCodex());
}

function nextStepsClaude() {
	return `
Next, in a new Claude Code session:
  /setup-pstack        pick models once
  /poteto-mode <task>  start any rigorous task

Skills are not namespaced here, so type /poteto-mode, not /pstack:poteto-mode.`;
}

function nextStepsCodex() {
	return `
Next, in a new Codex session:
  $setup-pstack        pick models once
  $poteto-mode <task>  start any rigorous task`;
}

main().catch((error) => fail(error.message));
