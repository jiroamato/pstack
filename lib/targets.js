import os from "node:os";
import path from "node:path";

/** One argument for the shell Codex runs a hook command in: PowerShell on Windows, sh elsewhere. */
const shellQuote = (text) => `'${text.replaceAll("'", process.platform === "win32" ? "''" : "'\\''")}'`;

/**
 * Codex gives a hook command no project folder and runs it in the session's working directory. So a project
 * install's command finds its script the way Codex finds the skills: the nearest copy at or above that
 * directory, up to the repository root. Where no copy exists, such as a worktree without the install, it does nothing.
 * The text has no `"`, `$`, or backtick, so PowerShell, sh, and cmd all hand it to node unchanged.
 */
const nearest = (script) =>
	`node -e "const fs=require('fs'),path=require('path');for(let d=process.cwd(),p;;d=p){const f=path.join(d,'${script}');if(fs.existsSync(f)){process.argv.splice(1,0,f);import(require('url').pathToFileURL(f));break}if(fs.existsSync(path.join(d,'.git'))||(p=path.dirname(d))===d)break}"`;

/**
 * `configDir` is the agent's own folder, and `configEnv` the variable a user sets to move it out of the home directory.
 * A folder is a list of path segments, or one list per scope when the scopes lay out differently.
 * `hooks.plugin` is how the plugin's manifest starts the hook script. A copied install starts it with
 * `hooks.global(file)` for the script's absolute path, or `hooks.project(file)` for its path from the project root.
 * `hooks.format` is the shape of the settings file: `events` maps each event to its hook groups under `hooks`, and
 * `named` maps a hook's name to its events, so pstack owns the one named `pstack`.
 */
export const AGENTS = {
	claude: {
		label: "Claude Code",
		configDir: ".claude",
		configEnv: "CLAUDE_CONFIG_DIR",
		skillsDir: [".claude", "skills"],
		agentsDir: [".claude", "agents"],
		agentSource: path.join("agents", "claude"),
		agentExt: ".md",
		manifestName: "pstack.json",
		hooks: {
			format: "events",
			manifest: path.join("hooks", "claude.json"),
			settings: [".claude", "settings.json"],
			plugin: "${CLAUDE_PLUGIN_ROOT}/hooks/pstack-hook.mjs",
			global: (file) => file,
			project: (file) => `\${CLAUDE_PROJECT_DIR}/${file}`,
			env: { CLAUDE_CODE_ENABLE_TODO_TOOLS: "1" },
		},
	},
	codex: {
		label: "Codex",
		configDir: ".codex",
		configEnv: "CODEX_HOME",
		skillsDir: [".agents", "skills"],
		agentsDir: [".codex", "agents"],
		agentSource: path.join("codex", "agents"),
		agentExt: ".toml",
		manifestName: "pstack.json",
		hooks: {
			format: "events",
			manifest: path.join("hooks", "codex.json"),
			settings: [".codex", "hooks.json"],
			plugin: 'node "${PLUGIN_ROOT}/hooks/pstack-hook.mjs"',
			global: (file) => `node ${shellQuote(file)}`,
			project: nearest,
		},
	},
	/**
	 * A project install shares `.agents/skills/` with Codex, so it keeps its own manifest there. Antigravity runs a
	 * hook command in the folder that holds its `hooks.json`, which is also the folder that holds `pstack/`.
	 */
	antigravity: {
		label: "Antigravity",
		configDir: ".gemini",
		configEnv: "GEMINI_HOME",
		skillsDir: { project: [".agents", "skills"], global: [".gemini", "config", "skills"] },
		agentsDir: { project: [".agents", "agents"], global: [".gemini", "config", "agents"] },
		agentSource: "agents",
		agentExt: ".md",
		manifestName: "pstack-antigravity.json",
		hooks: {
			format: "named",
			manifest: "hooks.json",
			settings: { project: [".agents", "hooks.json"], global: [".gemini", "config", "hooks.json"] },
			plugin: "./hooks/pstack-hook.mjs",
			global: () => "./pstack/hooks/pstack-hook.mjs",
			project: () => "./pstack/hooks/pstack-hook.mjs",
		},
	},
};

export const SCOPES = {
	project: { label: "This project", describe: (root) => root },
	global: { label: "Global (your home directory)", describe: () => "~" },
};

const toPosix = (file) => file.split(path.sep).join("/");

/**
 * `configDir` is where the user moved the agent's own folder, and it applies to a global install. `configDirs` maps each
 * agent to its moved folder, so the install can find the other agents' installs too.
 */
export function resolveTarget({ agent, scope, cwd = process.cwd(), home = os.homedir(), configDirs = {}, configDir = configDirs[agent] }) {
	const spec = AGENTS[agent];
	const root = scope === "global" ? home : cwd;
	const displayRoot = scope === "global" ? "~" : ".";
	const pick = (dir) => (Array.isArray(dir) ? dir : dir[scope]);
	const moved = (dir) => scope === "global" && configDir && dir[0] === spec.configDir;
	const place = (dir) => (moved(dir) ? path.resolve(configDir, ...dir.slice(1)) : path.join(root, ...dir));
	const show = (dir) => (moved(dir) ? toPosix(place(dir)) : [displayRoot, ...dir].join("/"));
	const skillsDir = pick(spec.skillsDir);
	const parent = skillsDir.slice(0, -1);
	const docs = [...parent, "pstack"];
	const script = [...docs, "hooks", "pstack-hook.mjs"];
	const settings = spec.hooks && pick(spec.hooks.settings);
	return {
		agent,
		scope,
		root,
		configDirs,
		skillsRoot: place(skillsDir),
		agentsRoot: place(pick(spec.agentsDir)),
		docsRoot: place(docs),
		manifest: place([...parent, spec.manifestName]),
		skillsRef: show(skillsDir),
		agentSource: spec.agentSource,
		agentExt: spec.agentExt,
		hooks: spec.hooks && {
			format: spec.hooks.format,
			manifest: spec.hooks.manifest,
			settings: place(settings),
			settingsRef: show(settings),
			plugin: spec.hooks.plugin,
			launch: scope === "global" ? spec.hooks.global(toPosix(place(script))) : spec.hooks.project(script.join("/")),
			env: spec.hooks.env ?? {},
		},
	};
}
