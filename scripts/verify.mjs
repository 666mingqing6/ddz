#!/usr/bin/env node
// Project verification runner used by the lead engineer and CI-like checks.
import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const steps = [];

function run(name, cmd, args, opts = {}) {
  process.stdout.write(`\n=== ${name}: ${cmd} ${args.join(" ")} ===\n`);
  const res = spawnSync(cmd, args, { cwd: root, stdio: "inherit", shell: process.platform === "win32", ...opts });
  steps.push({ name, code: res.status ?? 1 });
  return res.status === 0;
}

run("typecheck", "npx", ["tsc", "-p", "tsconfig.json", "--noEmit"]);
run("typecheck:worker", "npx", ["tsc", "-p", "tsconfig.worker.json", "--noEmit"]);

if (existsSync(path.join(root, "tests"))) {
  run("unit-tests", "npx", ["vitest", "run", "--passWithNoTests"]);
}

if (existsSync(path.join(root, "web", "vite.config.ts"))) {
  run("build", "npx", ["vite", "build", "--config", "web/vite.config.ts"]);
}

const failed = steps.filter((s) => s.code !== 0);
console.log("\n=== verify summary ===");
for (const s of steps) console.log(`${s.code === 0 ? "PASS" : "FAIL"}  ${s.name}`);
process.exit(failed.length ? 1 : 0);
