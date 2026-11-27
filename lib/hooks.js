import fs from "node:fs";
import path from "node:path";

const SCRIPT = "pstack-hook.mjs";
/** The name pstack's hook takes in a settings file whose `format` is `named`. */
const NAME = "pstack";

const isRecord = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);

const isPstack = (handler) =>
	isRecord(handler) && [handler.command, ...(Array.isArray(handler.args) ? handler.args : [])].some((text) => typeof text === "string" && text.includes(SCRIPT));

/** Every handler in a named hook, whether its event lists handlers or groups of them. */
const namedHandlers = (hook) =>
	Object.values(hook).flatMap((entries) => (Array.isArray(entries) ? entries.flatMap((entry) => (isRecord(entry) && Array.isArray(entry.hooks) ? entry.hooks : [entry])) : []));

const ownsName = (settings) => isRecord(settings[NAME]) && namedHandlers(settings[NAME]).some(isPstack);

/**
 * The parsed settings file, or an empty object when it does not exist. Throws when the file is not JSON, or when
 * an entry the install changes has a shape it cannot add to, so the caller can stop before it writes anything.
 * An uninstall passes `claiming: false`, because it leaves a hook named like pstack's but not its own in place.
 */
export function readSettings(file, format = "events", { claiming = true } = {}) {
	if (!fs.existsSync(file)) return { settings: {}, indent: 2, existed: false };
	const text = fs.readFileSync(file, "utf8");
	let settings;
	try {
		settings = JSON.parse(text);
	} catch (error) {
		throw new Error(`${file} is not valid JSON (${error.message}). Fix it, then re-run.`);
	}
	if (!isRecord(settings)) throw new Error(`${file} does not hold a JSON object. Fix it, then re-run.`);
	if (format === "named") {
		if (claiming && settings[NAME] !== undefined && !ownsName(settings)) throw new Error(`${file} has a hook named "${NAME}" that pstack did not install. Rename it, then re-run.`);
		return { settings, indent: /^(\t| +)"/m.exec(text)?.[1] ?? 2, existed: true };
	}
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

/** `node` with every handler's `command` and `args` passed through `swap`. */
function swapCommands(node, swap) {
	if (Array.isArray(node)) return node.map((item) => swapCommands(item, swap));
	if (!isRecord(node)) return node;
	const swapped = Object.fromEntries(Object.entries(node).map(([key, value]) => [key, swapCommands(value, swap)]));
	if (typeof node.command === "string") swapped.command = swap(node.command);
	if (Array.isArray(node.args)) swapped.args = node.args.map((arg) => (typeof arg === "string" ? swap(arg) : arg));
	return swapped;
}

/**
 * The plugin's hooks, with `launch` in place of how the plugin's manifest starts the script: its event groups for
 * the `events` format, and its `pstack` hook for the `named` one.
 */
export function hooksFor(manifestFile, pluginLaunch, launch, format = "events") {
	const manifest = JSON.parse(fs.readFileSync(manifestFile, "utf8"));
	return swapCommands(format === "named" ? manifest[NAME] : manifest.hooks, (text) => text.replace(pluginLaunch, () => launch));
}

/**
 * Put pstack's hooks, and the env values they rely on, into a settings file. Every other setting stays.
 * Returns what uninstall needs to undo it.
 */
export function registerHooks({ file, hooks, env = {}, previous, format = "events" }) {
	const { settings, indent, existed } = readSettings(file, format);
	if (format === "named") {
		settings[NAME] = hooks;
		writeSettings(file, settings, indent);
		return { created: previous?.created ?? !existed, env: [] };
	}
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
export function unregisterHooks({ file, env = {}, recorded, format = "events" }) {
	if (!fs.existsSync(file)) return;
	const { settings, indent } = readSettings(file, format, { claiming: false });
	const before = JSON.stringify(settings);

	if (format === "named") {
		if (ownsName(settings)) delete settings[NAME];
	} else {
		if (settings.hooks) {
			const rest = withoutPstack(settings.hooks);
			if (Object.keys(rest).length > 0 || Object.keys(settings.hooks).length === 0) settings.hooks = rest;
			else delete settings.hooks;
		}
		const ours = (recorded?.env ?? []).filter((name) => settings.env?.[name] === env[name]);
		for (const name of ours) delete settings.env[name];
		if (ours.length > 0 && Object.keys(settings.env).length === 0) delete settings.env;
	}

	if (recorded?.created && Object.keys(settings).length === 0) fs.rmSync(file, { force: true });
	else if (JSON.stringify(settings) !== before) writeSettings(file, settings, indent);
}
