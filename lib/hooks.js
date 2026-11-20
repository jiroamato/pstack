import fs from "node:fs";
import path from "node:path";

const SCRIPT = "pstack-hook.mjs";

const isRecord = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);

const isPstack = (handler) =>
	isRecord(handler) && [handler.command, ...(Array.isArray(handler.args) ? handler.args : [])].some((text) => typeof text === "string" && text.includes(SCRIPT));

/**
 * The parsed settings file, or an empty object when it does not exist. Throws when the file is not JSON, or when
 * its `hooks` or `env` entry has a shape the install cannot add to, so the caller can stop before it writes anything.
 */
export function readSettings(file) {
	if (!fs.existsSync(file)) return { settings: {}, indent: 2, existed: false };
	const text = fs.readFileSync(file, "utf8");
	let settings;
	try {
		settings = JSON.parse(text);
	} catch (error) {
		throw new Error(`${file} is not valid JSON (${error.message}). Fix it, then re-run.`);
	}
	if (!isRecord(settings)) throw new Error(`${file} does not hold a JSON object. Fix it, then re-run.`);
	const { hooks, env } = settings;
	if (hooks !== undefined && !(isRecord(hooks) && Object.values(hooks).every(Array.isArray))) {
		throw new Error(`${file} has a "hooks" entry that is not an object of lists. Fix it, then re-run.`);
	}
	if (env !== undefined && !isRecord(env)) throw new Error(`${file} has an "env" entry that is not an object. Fix it, then re-run.`);
	return { settings, indent: /^(\t| +)"/m.exec(text)?.[1] ?? 2, existed: true };
}

function writeSettings(file, settings, indent) {
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(file, JSON.stringify(settings, null, indent) + "\n");
}

/** `hooks` with every pstack handler taken out, and each group and event that held nothing else. The user's own entries stay as they are. */
function withoutPstack(hooks) {
	const kept = {};
	for (const [event, groups] of Object.entries(hooks)) {
		const rest = groups.flatMap((group) => {
			if (!isRecord(group) || !Array.isArray(group.hooks) || !group.hooks.some(isPstack)) return [group];
			const others = group.hooks.filter((handler) => !isPstack(handler));
			return others.length > 0 ? [{ ...group, hooks: others }] : [];
		});
		if (rest.length > 0 || groups.length === 0) kept[event] = rest;
	}
	return kept;
}

/** The plugin's hook groups, with `launch` in place of how the plugin's manifest starts the script. */
export function hooksFor(manifestFile, pluginLaunch, launch) {
	const swap = (text) => text.replace(pluginLaunch, () => launch);
	const { hooks } = JSON.parse(fs.readFileSync(manifestFile, "utf8"));
	for (const groups of Object.values(hooks)) {
		for (const group of groups) {
			group.hooks = group.hooks.map((handler) => ({ ...handler, command: swap(handler.command), ...(handler.args && { args: handler.args.map(swap) }) }));
		}
	}
	return hooks;
}

/**
 * Put pstack's hooks, and the env values they rely on, into a settings file. Every other setting stays.
 * Returns what uninstall needs to undo it.
 */
export function registerHooks({ file, hooks, env = {}, previous }) {
	const { settings, indent, existed } = readSettings(file);
	settings.hooks = withoutPstack(settings.hooks ?? {});
	for (const [event, groups] of Object.entries(hooks)) settings.hooks[event] = [...(settings.hooks[event] ?? []), ...groups];

	const added = new Set(previous?.env ?? []);
	for (const [name, value] of Object.entries(env)) {
		settings.env ??= {};
		if (settings.env[name] === undefined) {
			settings.env[name] = value;
			added.add(name);
		}
	}
	writeSettings(file, settings, indent);
	return { created: previous?.created ?? !existed, env: [...added].filter((name) => settings.env?.[name] === env[name]) };
}

/** Take pstack's hooks and the env values the install added out of a settings file. A file that holds neither is not rewritten. */
export function unregisterHooks({ file, env = {}, recorded }) {
	if (!fs.existsSync(file)) return;
	const { settings, indent } = readSettings(file);
	const before = JSON.stringify(settings);

	if (settings.hooks) {
		const rest = withoutPstack(settings.hooks);
		if (Object.keys(rest).length > 0 || Object.keys(settings.hooks).length === 0) settings.hooks = rest;
		else delete settings.hooks;
	}
	const ours = (recorded?.env ?? []).filter((name) => settings.env?.[name] === env[name]);
	for (const name of ours) delete settings.env[name];
	if (ours.length > 0 && Object.keys(settings.env).length === 0) delete settings.env;

	if (recorded?.created && Object.keys(settings).length === 0) fs.rmSync(file, { force: true });
	else if (JSON.stringify(settings) !== before) writeSettings(file, settings, indent);
}
