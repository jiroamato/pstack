import os from "node:os";
import path from "node:path";

export const AGENTS = {
	claude: {
		label: "Claude Code",
		skillsDir: [".claude", "skills"],
		agentsDir: [".claude", "agents"],
		agentSource: "agents",
		agentExt: ".md",
	},
	codex: {
		label: "Codex",
		skillsDir: [".agents", "skills"],
		agentsDir: [".codex", "agents"],
		agentSource: path.join("codex", "agents"),
		agentExt: ".toml",
	},
};

export const SCOPES = {
	project: { label: "This project", describe: (root) => root },
	global: { label: "Global (your home directory)", describe: () => "~" },
};

export function resolveTarget({ agent, scope, cwd = process.cwd(), home = os.homedir() }) {
	const spec = AGENTS[agent];
	const root = scope === "global" ? home : cwd;
	const skillsRoot = path.join(root, ...spec.skillsDir);
	const agentsRoot = path.join(root, ...spec.agentsDir);
	const displayRoot = scope === "global" ? "~" : ".";
	return {
		agent,
		scope,
		root,
		skillsRoot,
		agentsRoot,
		docsRoot: path.join(root, spec.skillsDir[0], "pstack"),
		manifest: path.join(root, spec.skillsDir[0], "pstack.json"),
		skillsRef: [displayRoot, ...spec.skillsDir].join("/"),
		agentSource: spec.agentSource,
		agentExt: spec.agentExt,
	};
}
