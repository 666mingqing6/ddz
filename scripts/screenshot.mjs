// Run from the project root. Use Playwright's bundled runner, also available
// directly via npx playwright test tests/e2e (without refreshing screenshots).
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("cli.js", import.meta.resolve("playwright/package.json")));
const args = ["test", "tests/e2e/responsive.spec.mjs", `--output=test-results/t10-${Date.now()}`];
const result = spawnSync(process.execPath, [cli, ...args, ...process.argv.slice(2)], {
  stdio: "inherit",
  env: { ...process.env, T10_SCREENSHOTS: "1" },
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
