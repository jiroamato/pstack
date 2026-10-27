import { spawnSync } from "node:child_process";
import fs from "node:fs";

// Windows has no process groups, so this stands in for the /bin/sh janitor in statechart.ts.
// When the command's end of stdin closes, it kills the worker's process tree and removes the folders.
const [pid, ...dirs] = process.argv.slice(2);

process.stdin.resume();
process.stdin.on("end", () => {
  spawnSync("taskkill", ["/T", "/F", "/PID", pid], { stdio: "ignore", windowsHide: true });
  for (const dir of dirs)
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10 });
    } catch {}
  process.exit(0);
});
