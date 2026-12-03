import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hooksFor, readSettings, registerHooks, unregisterHooks } from "./hooks.js";
import { AGENTS, resolveTarget } from "./targets.js";

const PACKAGE_ROOT = fileURLToPath(new URL("..", import.meta.url));
export const PLUGIN_ROOT = path.join(PACKAGE_ROOT, "pstack");
const PACKAGE = JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, "package.json"), "utf8"));
export const VERSION = PACKAGE.version;
const LINK = /\]\(([^)\s]+)\)/g;
const HOOK_SCRIPT = "hooks/pstack-hook.mjs";

export function listSkills(pluginRoot = PLUGIN_ROOT) {
	const dir = path.join(pluginRoot, "skills");
	return fs
		.readdirSync(dir, { withFileTypes: true })
		.filter((entry) => entry.isDirectory() && fs.existsSync(path.join(dir, entry.name, "SKILL.md")))
		.map((entry) => entry.name)
		.sort();
}

/** Plugin files outside `skills/` that a copied install keeps in its `pstack/` folder, as paths relative to the plugin root. */
export function listDocs(pluginRoot = PLUGIN_ROOT) {
	const docs = path.join(pluginRoot, "docs");
	const files = fs.existsSync(docs) ? walk(docs).map((file) => toPosix(path.relative(pluginRoot, file))) : [];
	return ["README.md", HOOK_SCRIPT, ...files].filter((rel) => fs.existsSync(path.join(pluginRoot, ...rel.split("/"))));
}

function walk(dir) {
	return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const file = path.join(dir, entry.name);
		if (entry.name === "node_modules") return [];
		return entry.isDirectory() ? walk(file) : entry.isFile() ? [file] : [];
	});
}

const toPosix = (file) => file.split(path.sep).join("/");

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

/** Where the other agents install at the same scope. */
function peers(target) {
	const { scope, root, configDirs } = target;
	const where = scope === "global" ? { home: root } : { cwd: root };
	return Object.keys(AGENTS)
		.filter((agent) => agent !== target.agent)
		.map((agent) => resolveTarget({ agent, scope, ...where, configDirs }));
}

/** The folder a path leads to through any links, or the path itself while it does not exist. */
function realFolder(dir) {
	try {
		return fs.realpathSync.native(dir);
	} catch {
		return path.resolve(dir);
	}
}

/** Another agent's skills folder that is this one's through a link, as `~/.claude/skills` linked to `~/.agents/skills` is. */
function linkedPeers(target) {
	return peers(target).filter((other) => other.skillsRoot !== target.skillsRoot && realFolder(other.skillsRoot) === realFolder(target.skillsRoot));
}

/**
 * The other agents' installs that use the same skills folder: a Codex and an Antigravity project install do, and so
 * do two installs when one skills folder links to the other. Each install keeps the skills another one still lists,
 * and the docs folder too when that is also one folder, as it is for the project installs.
 */
function sharedInstalls(target) {
	return peers(target)
		.filter((other) => realFolder(other.skillsRoot) === realFolder(target.skillsRoot))
		.map((other) => ({ other, manifest: readManifest(other) }))
		.filter(({ manifest }) => manifest)
		.map(({ other, manifest }) => ({
			agent: other.agent,
			skills: manifest.skills,
			docs: Boolean(manifest.docs) && realFolder(other.docsRoot) === realFolder(target.docsRoot),
		}));
}

/**
 * Skills, agents, and the pstack docs folder already present at the target that no pstack
 * manifest claims. Overwriting those would clobber the user's own files of the same name,
 * and an uninstall would then delete them. No other install shares this one's agents folder,
 * but `setup-pstack` copies a Codex plugin's agents into it, and a copy names pstack on its first line.
 */
const PSTACK_AGENT = /^# Installed (?:into \S+ by the setup-pstack skill|by npx @jiroamato\/pstack)\./;

export function findConflicts(target, skills = listSkills(), agents = listAgents(target)) {
	const own = readManifest(target);
	const shared = sharedInstalls(target);
	const owned = new Set([...(own?.skills ?? []), ...shared.flatMap((other) => other.skills)]);
	const conflicts = skills.filter((name) => !owned.has(name) && fs.existsSync(path.join(target.skillsRoot, name)));
	const ownedAgents = new Set(own?.agents ?? []);
	for (const name of agents) {
		const file = path.join(target.agentsRoot, name + target.agentExt);
		if (!ownedAgents.has(name) && fs.existsSync(file) && !PSTACK_AGENT.test(fs.readFileSync(file, "utf8"))) conflicts.push(toPosix(path.relative(target.root, file)));
	}
	if (!own?.docs && !shared.some((other) => other.docs) && fs.existsSync(target.docsRoot)) conflicts.push(toPosix(path.relative(target.root, target.docsRoot)));
	return conflicts;
}

/** Where a plugin file lands in this install, or undefined when the install leaves it out. */
function installedPath(rel, target) {
	if (rel.startsWith("skills/")) return path.join(target.skillsRoot, ...rel.slice("skills/".length).split("/"));
	if (rel === "README.md" || rel === HOOK_SCRIPT || rel.startsWith("docs/")) return path.join(target.docsRoot, ...rel.split("/"));
	return undefined;
}

/**
 * Skills link to each other, to `docs/`, and to the README with paths relative to the
 * plugin root. A copied install splits those folders, so re-point each link at the copy,
 * or at GitHub when the install leaves the file out.
 */
function rewriteLinks(text, rel, target, pluginRoot) {
	const from = path.dirname(installedPath(rel, target));
	return text.replace(LINK, (link, href) => {
		if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith("#") || href.startsWith("/")) return link;
		const cut = href.search(/[#?]/);
		const file = cut === -1 ? href : href.slice(0, cut);
		const suffix = cut === -1 ? "" : href.slice(cut);
		const linked = path.posix.normalize(path.posix.join(path.posix.dirname(rel), file)).replace(/\/$/, "");
		if (!file || linked.startsWith("..") || !fs.existsSync(path.join(pluginRoot, linked))) return link;
		const to = installedPath(linked, target);
		if (!to) {
			const kind = fs.statSync(path.join(pluginRoot, linked)).isDirectory() ? "tree" : "blob";
			return `](${PACKAGE.homepage}/${kind}/main/pstack/${linked}${suffix})`;
		}
		const relative = toPosix(path.relative(from, to)) || ".";
		return `](${relative}${file.endsWith("/") ? "/" : ""}${suffix})`;
	});
}

function rewriteInstalledLinks(target, pluginRoot, files) {
	for (const rel of files.filter((file) => file.endsWith(".md"))) {
		const dest = installedPath(rel, target);
		fs.writeFileSync(dest, rewriteLinks(fs.readFileSync(dest, "utf8"), rel, target, pluginRoot));
	}
}

/** Where Antigravity's `poteto-agent` looks for `poteto-mode` in a plugin install. A copied install names its own copy. */
const ANTIGRAVITY_PLUGIN_MODE =
	"`.agents/plugins/pstack/skills/poteto-mode/SKILL.md` in the nearest folder up from the working directory that has it, for a workspace plugin, or else `~/.gemini/config/plugins/pstack/skills/poteto-mode/SKILL.md`, with `$GEMINI_HOME` in place of `~/.gemini` when that variable is set.";

function rewriteAgent(text, target) {
	const skillPath = (skill) => `${target.skillsRef}/${skill}/SKILL.md`;
	if (target.agent === "claude") {
		return text.replaceAll("${CLAUDE_PLUGIN_ROOT}/skills/", `${target.skillsRef}/`);
	}
	/** Codex and Antigravity run from any subfolder of a project, so a project install's path says to walk up to it. */
	const project = target.scope === "project";
	const modeFile = project ? skillPath("poteto-mode").replace(/^\.\//, "") : skillPath("poteto-mode");
	const nearest = project ? " in the nearest folder up from the working directory that has it" : "";
	if (target.agent === "antigravity") {
		return text.replace(ANTIGRAVITY_PLUGIN_MODE, () => `\`${modeFile}\`${nearest}.`);
	}
	return text
		.replace(/^# Installed into .*\n(#.*\n)*/, `# Installed by npx @jiroamato/pstack.\n`)
		.replace("<setup-pstack fills this in>\n", `${modeFile}${nearest}\n`);
}

export function install(options) {
	const target = resolveTarget(options);
	const pluginRoot = options.pluginRoot ?? PLUGIN_ROOT;
	const skills = listSkills(pluginRoot);
	const docs = listDocs(pluginRoot);
	const agents = listAgents(target, pluginRoot);

	const conflicts = findConflicts(target, skills, agents);
	if (conflicts.length > 0 && !options.force) {
		const error = new Error(`already present and not installed by pstack: ${conflicts.join(", ")}`);
		error.conflicts = conflicts;
		throw error;
	}

	const hooks = target.hooks && docs.includes(HOOK_SCRIPT) ? target.hooks : undefined;
	if (hooks) readSettings(hooks.settings, hooks.format);

	const previous = readManifest(target);
	const shared = new Set(sharedInstalls(target).flatMap((other) => other.skills));
	for (const name of previous?.skills ?? []) {
		if (!skills.includes(name) && !shared.has(name)) fs.rmSync(path.join(target.skillsRoot, name), { recursive: true, force: true });
	}
	for (const name of previous?.agents ?? []) {
		if (!agents.includes(name)) fs.rmSync(path.join(target.agentsRoot, name + target.agentExt), { force: true });
	}

	ensureDir(target.skillsRoot);
	ensureDir(target.agentsRoot);
	for (const name of skills) {
		const dest = path.join(target.skillsRoot, name);
		fs.rmSync(dest, { recursive: true, force: true });
		fs.cpSync(path.join(pluginRoot, "skills", name), dest, { recursive: true, filter: (src) => path.basename(src) !== "node_modules" });
		markScriptsExecutable(dest);
	}

	fs.rmSync(target.docsRoot, { recursive: true, force: true });
	for (const rel of docs) {
		const dest = installedPath(rel, target);
		ensureDir(path.dirname(dest));
		fs.copyFileSync(path.join(pluginRoot, ...rel.split("/")), dest);
	}
	if (docs.length > 0) markScriptsExecutable(target.docsRoot);

	const skillFiles = skills.flatMap((name) =>
		walk(path.join(pluginRoot, "skills", name)).map((file) => toPosix(path.relative(pluginRoot, file))),
	);
	rewriteInstalledLinks(target, pluginRoot, [...skillFiles, ...docs]);

	for (const name of agents) {
		const file = name + target.agentExt;
		const text = fs.readFileSync(path.join(pluginRoot, target.agentSource, file), "utf8");
		fs.writeFileSync(path.join(target.agentsRoot, file), rewriteAgent(text, target));
	}

	const settings = hooks
		? registerHooks({
				file: hooks.settings,
				hooks: hooksFor(path.join(pluginRoot, hooks.manifest), hooks.plugin, hooks.launch, hooks.format),
				env: hooks.env,
				previous: previous?.settings,
				format: hooks.format,
			})
		: undefined;

	const manifest = { version: VERSION, agent: target.agent, scope: target.scope, skills, agents, docs: docs.length > 0, settings };
	fs.writeFileSync(target.manifest, JSON.stringify(manifest, null, "\t") + "\n");
	/** Another agent that reads these skills through a link, and has no install of its own for their hooks and agents. */
	const linkedWithout = linkedPeers(target).filter((other) => !readManifest(other));
	return { target, skills, agents, hooks: Boolean(hooks), upgraded: Boolean(previous), linkedWithout };
}

const isEmptyDir = (dir) => fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory() && fs.readdirSync(dir).length === 0;

export function uninstall(options) {
	const target = resolveTarget(options);
	const manifest = readManifest(target);
	if (!manifest) return null;
	if (target.hooks) unregisterHooks({ file: target.hooks.settings, env: target.hooks.env, recorded: manifest.settings, format: target.hooks.format });
	const others = sharedInstalls(target);
	const shared = new Set(others.flatMap((other) => other.skills));
	const skills = manifest.skills.filter((skill) => !shared.has(skill));
	for (const name of skills) {
		fs.rmSync(path.join(target.skillsRoot, name), { recursive: true, force: true });
	}
	for (const name of manifest.agents) {
		fs.rmSync(path.join(target.agentsRoot, name + target.agentExt), { force: true });
	}
	if (manifest.docs && !others.some((other) => other.docs)) fs.rmSync(target.docsRoot, { recursive: true, force: true });
	fs.rmSync(target.manifest, { force: true });
	/** The folders the install made for its files, and the one that holds them, such as `.agents/`, when nothing else is left in them. */
	const inside = (dir) => {
		const rel = path.relative(target.root, dir);
		return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
	};
	/** A link the user made stays, and so does a skills folder that another agent's skills folder links to. */
	const linked = (dir) => fs.lstatSync(dir, { throwIfNoEntry: false })?.isSymbolicLink() || (dir === target.skillsRoot && linkedPeers(target).length > 0);
	for (const dir of [target.skillsRoot, target.agentsRoot].flatMap((dir) => [dir, path.dirname(dir)])) {
		if (inside(dir) && !linked(dir) && isEmptyDir(dir)) fs.rmdirSync(dir);
	}
	const keptFor = others.filter((other) => other.skills.length > 0).map((other) => AGENTS[other.agent]?.label ?? other.agent);
	return { target, ...manifest, skills, kept: manifest.skills.length - skills.length, keptFor };
}
