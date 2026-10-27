import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveTarget } from "./targets.js";

const PACKAGE_ROOT = fileURLToPath(new URL("..", import.meta.url));
export const PLUGIN_ROOT = path.join(PACKAGE_ROOT, "pstack");
export const VERSION = JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, "package.json"), "utf8")).version;

export function listSkills(pluginRoot = PLUGIN_ROOT) {
	const dir = path.join(pluginRoot, "skills");
	return fs
		.readdirSync(dir, { withFileTypes: true })
		.filter((entry) => entry.isDirectory() && fs.existsSync(path.join(dir, entry.name, "SKILL.md")))
		.map((entry) => entry.name)
		.sort();
}

export function listAgents(target, pluginRoot = PLUGIN_ROOT) {
	return fs
		.readdirSync(path.join(pluginRoot, target.agentSource))
		.filter((name) => name.endsWith(target.agentExt))
		.map((name) => name.slice(0, -target.agentExt.length))
		.sort();
}

/**
 * mkdir -p that explains itself when a file sits where the directory should be,
 * such as a git symlink checked out on Windows without core.symlinks.
 */
function ensureDir(dir) {
	let stat;
	try {
		stat = fs.statSync(dir);
	} catch {
		fs.mkdirSync(dir, { recursive: true });
		return;
	}
	if (stat.isDirectory()) return;
	const text = fs.readFileSync(dir, "utf8").trim();
	const hint = /^[^\n]{1,200}$/.test(text) && !text.includes("\0") ? ` It is a file containing "${text}".` : "";
	throw new Error(`${dir} exists but is not a directory.${hint} Move it aside, or make it a real directory or symlink, then re-run.`);
}

/**
 * npm drops execute bits when the package is packed on Windows, so mark every
 * file that starts with a shebang executable again.
 */
function markScriptsExecutable(dir) {
	for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
		const file = path.join(dir, entry.name);
		if (entry.isDirectory()) markScriptsExecutable(file);
		if (!entry.isFile()) continue;
		const head = Buffer.alloc(2);
		const fd = fs.openSync(file, "r");
		try {
			fs.readSync(fd, head, 0, 2, 0);
		} finally {
			fs.closeSync(fd);
		}
		if (head.toString("latin1") === "#!") fs.chmodSync(file, fs.statSync(file).mode | 0o755);
	}
}

export function readManifest(target) {
	if (!fs.existsSync(target.manifest)) return null;
	return JSON.parse(fs.readFileSync(target.manifest, "utf8"));
}

/**
 * Skill names already present at the target that no pstack manifest claims.
 * Overwriting those would clobber the user's own skill of the same name.
 */
export function findConflicts(target, skills = listSkills()) {
	const owned = new Set(readManifest(target)?.skills ?? []);
	return skills.filter((name) => !owned.has(name) && fs.existsSync(path.join(target.skillsRoot, name)));
}

function rewriteAgent(text, target) {
	const skillPath = (skill) => `${target.skillsRef}/${skill}/SKILL.md`;
	if (target.agent === "claude") {
		return text.replaceAll("${CLAUDE_PLUGIN_ROOT}/skills/", `${target.skillsRef}/`);
	}
	return text
		.replace(/^# Installed into .*\n(#.*\n)*/, `# Installed by npx @jiroamato/pstack. setup-pstack fills in model and effort.\n`)
		.replace("<setup-pstack fills this in>\n", `${skillPath("poteto-mode")}\n`);
}

export function install(options) {
	const target = resolveTarget(options);
	const pluginRoot = options.pluginRoot ?? PLUGIN_ROOT;
	const skills = listSkills(pluginRoot);
	const agents = listAgents(target, pluginRoot);

	const conflicts = findConflicts(target, skills);
	if (conflicts.length > 0 && !options.force) {
		const error = new Error(`existing skills not installed by pstack: ${conflicts.join(", ")}`);
		error.conflicts = conflicts;
		throw error;
	}

	const previous = readManifest(target);
	for (const name of previous?.skills ?? []) {
		if (!skills.includes(name)) fs.rmSync(path.join(target.skillsRoot, name), { recursive: true, force: true });
	}
	for (const name of previous?.agents ?? []) {
		if (!agents.includes(name)) fs.rmSync(path.join(target.agentsRoot, name + target.agentExt), { force: true });
	}

	ensureDir(target.skillsRoot);
	ensureDir(target.agentsRoot);
	for (const name of skills) {
		const dest = path.join(target.skillsRoot, name);
		fs.rmSync(dest, { recursive: true, force: true });
		fs.cpSync(path.join(pluginRoot, "skills", name), dest, { recursive: true });
		markScriptsExecutable(dest);
	}

	for (const name of agents) {
		const file = name + target.agentExt;
		const text = fs.readFileSync(path.join(pluginRoot, target.agentSource, file), "utf8");
		fs.writeFileSync(path.join(target.agentsRoot, file), rewriteAgent(text, target));
	}

	const manifest = { version: VERSION, agent: target.agent, scope: target.scope, skills, agents };
	fs.writeFileSync(target.manifest, JSON.stringify(manifest, null, "\t") + "\n");
	return { target, skills, agents, upgraded: Boolean(previous) };
}

export function uninstall(options) {
	const target = resolveTarget(options);
	const manifest = readManifest(target);
	if (!manifest) return null;
	for (const name of manifest.skills) {
		fs.rmSync(path.join(target.skillsRoot, name), { recursive: true, force: true });
	}
	for (const name of manifest.agents) {
		fs.rmSync(path.join(target.agentsRoot, name + target.agentExt), { force: true });
	}
	fs.rmSync(target.manifest, { force: true });
	return { target, ...manifest };
}
