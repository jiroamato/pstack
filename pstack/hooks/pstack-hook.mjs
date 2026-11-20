#!/usr/bin/env node
/**
 * Keeps poteto-mode on for a session, the way a Cursor Custom Mode does.
 *
 *   node pstack-hook.mjs <harness> prompt          a user prompt was submitted, which may enter or exit the mode
 *   node pstack-hook.mjs <harness> restore [part]  a session resumed or was compacted
 *   node pstack-hook.mjs <harness> compacted       context was compacted
 *   node pstack-hook.mjs <harness> subagent        a subagent is starting
 *
 * It reads the hook's JSON on stdin and prints the hook's JSON reply on stdout.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const STALE_MS = 30 * 24 * 60 * 60 * 1000;
const HERE = path.dirname(fileURLToPath(import.meta.url));
/** What follows the command when the user ends the mode, such as `off` or `off.` */
const OFF = /^off\W*$/i;
const TASK_TOOLS = "copy its steps into tasks with `TaskCreate`. When `TaskCreate` is not loaded, `ToolSearch` with `select:TaskCreate,TaskUpdate` loads it";

const HARNESSES = {
	claude: {
		name: "Claude Code",
		adapter: "claude-code.md",
		/**
		 * Claude Code moves hook context above 10,000 characters into a file and shows a preview, so the restore
		 * arrives in parts, one from each `restore` hook that `claude.json` registers.
		 */
		parts: 6,
		partLimit: 9500,
		invoked(prompt) {
			const match = /^\/(?:pstack:)?poteto-mode(?:\s+([\s\S]*))?$/.exec(prompt);
			return match && { off: OFF.test(match[1] ?? "") };
		},
		command: (install) => (install.plugin ? "/pstack:poteto-mode" : "/poteto-mode"),
		/** Claude Code runs its `compact` session hooks in the process that compacted. */
		restores: (source) => source === "compact",
		tasks: (session) => path.join(process.env.CLAUDE_CONFIG_DIR ?? path.join(os.homedir(), ".claude"), "tasks", session),
		/** Claude Code reads this variable the way it reads its other switches. */
		steps: () =>
			/^(1|true|yes|on)$/i.test(process.env.CLAUDE_CODE_ENABLE_TODO_TOOLS ?? "")
				? TASK_TOOLS
				: `${TASK_TOOLS}. If it is not there either, keep the steps as a checklist in each reply, and tell the user once that \`setup-pstack\` turns the task tools on`,
		readWith: " with the Read tool",
		/** Claude Code loads the models rule into every session and puts it back after a compaction. */
		models: () => undefined,
	},
	codex: {
		name: "Codex",
		adapter: "codex.md",
		/** `codex.json` lifts Codex's limit on hook context for its one `restore` hook, so the restore arrives whole. */
		parts: 1,
		partLimit: Infinity,
		invoked(prompt) {
			const match = /^\$(?:pstack:)?poteto-mode\s+([\s\S]*)$/.exec(prompt);
			if (match && OFF.test(match[1])) return { off: true };
			return /(?:^|[^\w$])\$(?:pstack:)?poteto-mode(?![\w-])/.test(prompt) ? { off: false } : null;
		},
		command: (install) => (install.plugin ? "$pstack:poteto-mode" : "$poteto-mode"),
		/**
		 * A Codex process can exit right after it compacts, so the next start is a resume that still owes the restore.
		 * That start can also compact again, and then it runs both the resume and the compact hooks.
		 */
		restores: (source, marker) =>
			source === "compact" ? !(marker.compacted && marker.resumed === marker.compacted) : source === "resume" && Boolean(marker.compacted) && marker.restored !== marker.compacted,
		tasks: () => undefined,
		steps: () => "copy its steps into a numbered checklist in your reply, because Codex has no plan tool. Show the checklist again in your final reply, each step ticked or marked `n/a` with its reason",
		readWith: "",
		/** Codex loads no rule file, so the hooks point at the models file and restore it. */
		models: () => path.join(process.env.CODEX_HOME ?? path.join(os.homedir(), ".codex"), "pstack-models.md"),
	},
};
const EVENTS = { prompt: "UserPromptSubmit", restore: "SessionStart", subagent: "SubagentStart" };

const posix = (file) => file.split(path.sep).join("/");

/** A plugin holds `skills/` beside `hooks/`. A copied install holds it one level up, beside its `pstack/` folder. */
function locate(harness) {
	const root = path.dirname(HERE);
	const plugin = fs.existsSync(path.join(root, "skills", "poteto-mode", "SKILL.md"));
	const skills = plugin ? path.join(root, "skills") : path.join(path.dirname(root), "skills");
	const docs = path.join(root, "docs");
	const models = harness.models();
	return { plugin, skills, docs, models: models && fs.existsSync(models) ? models : undefined, mode: path.join(skills, "poteto-mode"), adapter: path.join(docs, "harness", harness.adapter) };
}

function markerFile(session) {
	const home = process.env.PSTACK_HOME ?? path.join(os.homedir(), ".pstack");
	return path.join(home, "sessions", `${String(session).replace(/[^A-Za-z0-9_-]/g, "_")}.json`);
}

/** The JSON in `file`, or undefined when the file is missing or is not JSON yet, as a file caught mid-write is. */
function readJson(file) {
	try {
		return JSON.parse(fs.readFileSync(file, "utf8"));
	} catch {
		return undefined;
	}
}

/** The session's poteto-mode state, or undefined when the session has not entered the mode. */
function readMarker(session) {
	const marker = readJson(markerFile(session));
	return marker && typeof marker === "object" ? marker : undefined;
}

/** Hooks of one session can run at the same moment, so the marker changes in one rename and no reader sees half of it. */
function writeMarker(session, marker) {
	const file = markerFile(session);
	const text = JSON.stringify(marker) + "\n";
	const draft = `${file}.${process.pid}`;
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(draft, text);
	try {
		fs.renameSync(draft, file);
	} catch {
		fs.writeFileSync(file, text);
		fs.rmSync(draft, { force: true });
	}
}

/** Every in-mode prompt rewrites its marker, so an old marker belongs to a session nobody has used since. */
function dropStaleMarkers(session) {
	const dir = path.dirname(markerFile(session));
	if (!fs.existsSync(dir)) return;
	for (const name of fs.readdirSync(dir)) {
		const file = path.join(dir, name);
		const stat = fs.statSync(file, { throwIfNoEntry: false });
		if (stat && Date.now() - stat.mtimeMs > STALE_MS) fs.rmSync(file, { force: true });
	}
}

function taskLine(harness, session) {
	const dir = harness.tasks(session);
	if (!dir || !fs.existsSync(dir)) return "";
	const open = fs
		.readdirSync(dir)
		.filter((name) => name.endsWith(".json"))
		.map((name) => readJson(path.join(dir, name)))
		.filter((task) => task?.status === "pending" || task?.status === "in_progress")
		.sort((a, b) => Number(a.id) - Number(b.id))
		.map((task) => `#${task.id} ${task.subject} (${task.status})`);
	return open.length > 0 ? `Open tasks: ${open.join(", ")}.` : "";
}

/**
 * The pstack files this session's agent opened, oldest first, read from the tool calls in its transcript.
 * A path counts when its last two or more segments name a file under the skills, poteto-mode, or docs folder.
 * A shell loop reads `$dir/$name/SKILL.md` for a list of names, so a `SKILL.md` path that names no skill
 * counts every skill the same call names.
 */
function filesRead(transcript, install) {
	if (!transcript || !fs.existsSync(transcript)) return [];
	const roots = [install.skills, install.mode, install.docs];
	const skills = new Set(fs.readdirSync(install.skills));
	const seen = new Set();
	const open = (file) => {
		seen.delete(file);
		seen.add(file);
	};
	for (const line of fs.readFileSync(transcript, "utf8").split("\n")) {
		if (!line.includes(".md")) continue;
		for (const input of toolInputs(line)) {
			const text = input.replace(/\\+/g, "/");
			let looped = false;
			for (const [token] of text.matchAll(/[\w.~:/-]+\.md/g)) {
				const segments = token.split("/").filter(Boolean);
				const hit = segments
					.slice(0, -1)
					.flatMap((_, start) => roots.map((root) => path.join(root, ...segments.slice(start))))
					.find((file) => fs.existsSync(file));
				if (hit) open(hit);
				else if (segments.at(-1) === "SKILL.md") looped = true;
			}
			if (!looped) continue;
			for (const [name] of text.matchAll(/[\w-]+/g)) {
				if (skills.has(name)) open(path.join(install.skills, name, "SKILL.md"));
			}
		}
	}
	return [...seen];
}

const TOOL_CALLS = new Set(["tool_use", "function_call", "custom_tool_call", "local_shell_call"]);

/** Every string a tool call on this transcript line was given. */
function toolInputs(line) {
	let entry;
	try {
		entry = JSON.parse(line);
	} catch {
		return [];
	}
	const strings = (node) => (typeof node === "string" ? [node] : node && typeof node === "object" ? Object.values(node).flatMap(strings) : []);
	const inputs = [];
	const visit = (node) => {
		if (Array.isArray(node)) return node.forEach(visit);
		if (!node || typeof node !== "object") return;
		if (TOOL_CALLS.has(node.type)) return inputs.push(...strings(node.input ?? node.arguments ?? node.action));
		Object.values(node).forEach(visit);
	};
	visit(entry);
	return inputs;
}

/** `text` cut at its blank lines, and at line ends inside a paragraph longer than `limit`. */
function paragraphs(text, limit) {
	return text.split(/\n{2,}/).flatMap((paragraph) => {
		if (paragraph.length <= limit) return [paragraph];
		const pieces = [[]];
		for (const line of paragraph.split("\n")) {
			if (pieces.at(-1).join("\n").length + line.length + 1 > limit) pieces.push([]);
			pieces.at(-1).push(line);
		}
		return pieces.map((lines) => lines.join("\n"));
	});
}

const continued = (file) => `=== ${posix(file)}, continued ===\n`;

/** Blocks joined into parts of at most `limit` characters. A part that opens midway through a file names the file. */
function pack(blocks, limit) {
	const parts = [];
	let last;
	for (const { file, text } of blocks) {
		if (parts.length > 0 && parts.at(-1).length + text.length + 2 <= limit) parts[parts.length - 1] += `\n\n${text}`;
		else parts.push(file && file === last ? continued(file) + text : text);
		last = file;
	}
	return parts;
}

const stripFrontmatter = (text) => text.replace(/^---\n[\s\S]*?\n---\n+/, "");

/**
 * What compaction dropped, as parts that each fit one hook reply: where the install keeps things, then the skill,
 * the adapter, the models file when the harness does not load it, and the playbooks the session opened, newest
 * first, verbatim, then the other pstack files it had read and its open tasks. When that is more than the harness
 * registers hooks for, the older playbooks go first, then the oldest of the other files, then the documents from
 * the last one back.
 *
 * Claude Code puts an invoked skill back itself, but only in the process that saw the invocation, which a hook
 * cannot tell. So the skill is always here, and a session that never restarted holds it twice.
 */
function restoreParts({ harness, install, session, transcript }) {
	const label = (index, count) =>
		`Compaction dropped pstack's poteto-mode text from context. The mode is still on for this session, so the text is restored here verbatim${
			count > 1 ? `, part ${index} of ${count}. The parts can arrive out of order, so read them by number` : ""
		}.\n\n`;
	const limit = harness.partLimit - label(harness.parts, harness.parts).length;
	const read = filesRead(transcript, install);
	const playbooks = read.filter((file) => path.dirname(file) === path.join(install.mode, "playbooks")).reverse();
	const wanted = [path.join(install.mode, "SKILL.md"), install.adapter, install.models, ...playbooks].filter((file) => file && fs.existsSync(file));
	const core = wanted.length - Math.max(playbooks.length - 1, 0);
	const documents = wanted.map((file) =>
		paragraphs(stripFrontmatter(fs.readFileSync(file, "utf8")).trim(), limit - continued(file).length).map((text, index) => ({
			file,
			text: index === 0 ? `=== ${posix(file)} ===\n${text}` : text,
		})),
	);
	const where = { text: pointers(harness, install) };
	const tasks = { text: taskLine(harness, session) };
	const also = (files) => ({
		text:
			files.length > 0
				? `The session also read these pstack files before compaction, and their text is gone too. Read one again${harness.readWith} before you rely on it:\n${files.map((file) => `- ${posix(file)}`).join("\n")}`
				: "",
	});

	for (let keep = wanted.length; keep >= 1; keep--) {
		let listed = keep < core ? [] : read.filter((file) => !wanted.slice(0, keep).includes(file));
		while (also(listed).text.length > limit) listed = listed.slice(1);
		for (;;) {
			const parts = pack(
				[where, ...documents.slice(0, keep).flat(), also(listed), tasks].filter((block) => block.text),
				limit,
			);
			if (parts.length <= harness.parts || (keep === 1 && listed.length === 0)) return parts.slice(0, harness.parts).map((part, index, all) => label(index + 1, all.length) + part);
			if (keep !== core || listed.length === 0) break;
			listed = listed.slice(1);
		}
	}
	return [];
}

/** Where this install keeps what the skill names, and how this harness does what the skill asks in Cursor's terms. */
function pointers(harness, install) {
	const mode = posix(install.mode);
	return [
		`- A new task starts from a playbook. Match one in ${mode}/playbooks/, read it${harness.readWith}, and before other work ${harness.steps()}.`,
		`- Load any other pstack skill by reading ${posix(install.skills)}/<name>/SKILL.md${harness.readWith}.`,
		`- pstack skills use Cursor names. ${posix(install.adapter)} maps them to ${harness.name}.`,
		install.models ? `- The model for each role: ${posix(install.models)}. Read it before you pick a model for an agent.` : "",
		`- Every agent you start opens its brief with \`Read ${mode}/worker.md before anything else.\``,
		`- The user exits the mode with \`${harness.command(install)} off\`.`,
	]
		.filter(Boolean)
		.join("\n");
}

/**
 * What a Cursor Custom Mode tells the model: on the turn that enters the mode, to follow the skill, and on every
 * later turn, a short reminder. The entering turn also says where this install keeps what the skill names.
 */
function capsule(harness, install, session, entering) {
	const skill = `${posix(install.mode)}/SKILL.md`;
	return [
		entering
			? `The user has entered poteto-mode. Follow the skill instructions in "${skill}" until the user exits the mode. Do not drift back to default agent behavior.`
			: `Reminder: poteto-mode is still on. Follow that skill on this turn. Do not drop it because the request looks small or you already have context. Do not drift back to default agent behavior. If you cannot state the skill's hard rules, read "${skill}"${harness.readWith} before acting.`,
		entering ? pointers(harness, install) : "",
		taskLine(harness, session),
	]
		.filter(Boolean)
		.join("\n");
}

function workerBrief(harness, install) {
	const worker = path.join(install.mode, "worker.md");
	return [
		`The session that started you runs pstack's poteto-mode. Its rules for every agent follow, verbatim from ${posix(worker)}.`,
		fs.readFileSync(worker, "utf8").trim(),
		`Load a pstack skill by reading ${posix(install.skills)}/<name>/SKILL.md${harness.readWith}. pstack skills use Cursor names, and ${posix(install.adapter)} maps them to ${harness.name}.`,
	].join("\n\n");
}

function respond({ harnessName, event, part, input }) {
	const harness = HARNESSES[harnessName];
	if (!harness) throw new Error(`unknown harness ${harnessName}`);
	const session = input.session_id;
	/** A subagent's own prompts and compactions carry the session id of the session that started it. */
	if (!session || (input.agent_id && event !== "subagent")) return undefined;
	const install = locate(harness);
	/** An uninstall that shares its skills folder with another install can leave these hooks registered. */
	if (!fs.existsSync(path.join(install.mode, "SKILL.md"))) return undefined;
	const context = (text) => ({ hookSpecificOutput: { hookEventName: EVENTS[event], additionalContext: text } });

	if (event === "prompt") {
		const invoked = harness.invoked(String(input.prompt ?? "").trim());
		const marker = readMarker(session);
		if (invoked?.off) {
			if (marker && !marker.exited) writeMarker(session, { ...marker, exited: true });
			return { decision: "block", reason: "poteto-mode is off for this session." };
		}
		if (marker?.exited && !invoked) {
			fs.rmSync(markerFile(session), { force: true });
			return context("The user has exited poteto-mode. Stop following that skill. Continue without those constraints.");
		}
		if (!invoked && !marker) return undefined;
		if (!marker) dropStaleMarkers(session);
		writeMarker(session, { harness: harnessName, since: marker && !marker.exited ? marker.since : new Date().toISOString() });
		return context(capsule(harness, install, session, Boolean(invoked)));
	}

	const marker = readMarker(session);
	if (!marker || marker.exited) return undefined;
	if (event === "compacted") return writeMarker(session, { ...marker, compacted: new Date().toISOString() });
	if (event === "subagent") return context(workerBrief(harness, install));
	if (event === "restore") {
		if (!harness.restores(input.source, marker)) return undefined;
		/** Hooks that run together write the same value here, and none of them reads the field it writes. */
		const delivered = input.source === "resume" ? "resumed" : "restored";
		if (marker.compacted && marker[delivered] !== marker.compacted) writeMarker(session, { ...marker, [delivered]: marker.compacted });
		const text = restoreParts({ harness, install, session, transcript: input.transcript_path })[Number(part ?? 1) - 1];
		return text ? context(text) : undefined;
	}
	throw new Error(`unknown event ${event}`);
}

const [harnessName, event, part] = process.argv.slice(2);
const reply = respond({ harnessName, event, part, input: JSON.parse(fs.readFileSync(0, "utf8") || "{}") });
if (reply) process.stdout.write(JSON.stringify(reply));
