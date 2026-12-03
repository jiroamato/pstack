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
  --agent <claude|codex|antigravity>  which harness to install for
  --scope <project|global>            this project (cwd) or your home directory
  --force                             overwrite same-named skills, agents, or a pstack folder that pstack did not install
  --help                              show this text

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

	/** Each agent's folder when the user moved it, so the install also finds the other agents' installs there. */
	const configDirs = Object.fromEntries(Object.entries(AGENTS).map(([name, spec]) => [name, process.env[spec.configEnv] || undefined]));
	if (command === "uninstall") {
		const removed = uninstall({ agent, scope, configDirs });
		if (!removed) return console.log(`Nothing to remove: no pstack install found for ${AGENTS[agent].label} (${scope}).`);
		const kept = removed.kept > 0 ? ` Kept ${removed.kept} skills there that the ${removed.keptFor.join(" and ")} install also uses.` : "";
		return console.log(`Removed ${removed.skills.length} skills and ${removed.agents.length} agents from ${removed.target.skillsRef}.${kept}`);
	}

	let force = values.force;
	const conflicts = force ? [] : findConflicts(resolveTarget({ agent, scope, configDirs }));
	if (conflicts.length > 0) {
		console.log(`These already exist and were not installed by pstack: ${conflicts.join(", ")}`);
		if (!interactive || !(await confirm("Overwrite them?"))) fail("aborted. Re-run with --force to overwrite.");
		force = true;
	}

	const result = install({ agent, scope, force, configDirs });
	const verb = result.upgraded ? "Updated" : "Installed";
	console.log(`${verb} pstack ${VERSION} for ${AGENTS[agent].label}: ${result.skills.length} skills in ${result.target.skillsRef}, ${result.agents.length} agents next to them.`);
	if (result.hooks) console.log(`Hooks in ${result.target.hooks.settingsRef} keep poteto-mode on through later turns and compaction.`);
	for (const other of result.linkedWithout) {
		const label = AGENTS[other.agent].label;
		console.log(`
${result.target.skillsRef} is the same folder as ${other.skillsRef}, where ${label} reads skills too.
Install pstack for ${label} as well, so ${label} gets the hooks and agents these skills use:
  npx @jiroamato/pstack --agent ${other.agent} --scope ${scope}`);
	}
	console.log(NEXT_STEPS[agent](scope));
}

function nextStepsClaude(scope) {
	const where = scope === "project" ? " started in this folder, because Claude Code loads these hooks only from the folder it starts in" : "";
	return `
Next, in a new Claude Code session${where}:
  /setup-pstack        pick models once
  /poteto-mode <task>  start any rigorous task, and keep the mode on for the session
  /poteto-mode off     end the mode

Skills are not namespaced here, so type /poteto-mode, not /pstack:poteto-mode.`;
}

function nextStepsAntigravity(scope) {
	const where = scope === "project" ? " in this project" : "";
	return `
Next, start a new Antigravity conversation${where}. Then:
  /setup-pstack        pick models once
  /poteto-mode <task>  start any rigorous task, and keep the mode on for the conversation
  /poteto-mode off     end the mode`;
}

function nextStepsCodex(scope) {
	const start =
		scope === "project"
			? `Next, start a new Codex session in this project. Trust the project when it asks, since Codex
ignores the hooks of a project it does not trust (codex exec --trust saves the trust). Codex
then asks you to review the pstack hooks, now and after each update. Choose "Trust all and
continue", or run /hooks later. Then:`
			: `Next, start a new Codex session. It asks you to review the pstack hooks, now and after each
update. Choose "Trust all and continue", or run /hooks later. Then:`;
	return `
${start}
  $setup-pstack        pick models once
  $poteto-mode <task>  start any rigorous task, and keep the mode on for the session
  $poteto-mode off     end the mode`;
}

const NEXT_STEPS = { claude: nextStepsClaude, codex: nextStepsCodex, antigravity: nextStepsAntigravity };

main().catch((error) => fail(error.message));
