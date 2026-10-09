import readline from "node:readline/promises";

const CSI = "\x1b[";

/**
 * Arrow-key menu on a TTY, numbered prompt otherwise. Returns the chosen option's value.
 */
export async function select(title, options) {
	if (!process.stdin.isTTY || !process.stdout.isTTY) return selectByNumber(title, options);
	return selectByArrows(title, options);
}

export async function confirm(question) {
	const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
	try {
		const answer = (await rl.question(`${question} [y/N] `)).trim().toLowerCase();
		return answer === "y" || answer === "yes";
	} finally {
		rl.close();
	}
}

async function selectByNumber(title, options) {
	const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
	try {
		for (;;) {
			process.stdout.write(`${title}\n`);
			options.forEach((option, index) => process.stdout.write(`  ${index + 1}) ${option.label}\n`));
			const answer = (await rl.question(`Choose 1-${options.length}: `)).trim();
			const index = Number.parseInt(answer, 10) - 1;
			if (options[index]) return options[index].value;
		}
	} finally {
		rl.close();
	}
}

function selectByArrows(title, options) {
	const { stdin, stdout } = process;
	let cursor = 0;

	const render = (first) => {
		if (!first) stdout.write(`${CSI}${options.length}A`);
		for (const [index, option] of options.entries()) {
			const marker = index === cursor ? "❯" : " ";
			const label = index === cursor ? `${CSI}36m${option.label}${CSI}0m` : option.label;
			stdout.write(`${CSI}2K${marker} ${label}\n`);
		}
	};

	stdout.write(`${title}\n`);
	render(true);

	return new Promise((resolve) => {
		const finish = (value) => {
			stdin.setRawMode(false);
			stdin.off("data", onKey);
			stdin.pause();
			resolve(value);
		};
		const onKey = (key) => {
			const code = key.toString();
			if (code === "\x03") {
				stdout.write("\n");
				process.exit(130);
			}
			if (code === `${CSI}A` || code === "k") cursor = (cursor - 1 + options.length) % options.length;
			else if (code === `${CSI}B` || code === "j") cursor = (cursor + 1) % options.length;
			else if (code === "\r" || code === "\n") return finish(options[cursor].value);
			else return;
			render(false);
		};
		stdin.setRawMode(true);
		stdin.resume();
		stdin.on("data", onKey);
	});
}
