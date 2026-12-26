import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";

// Only called after lint has already checked generated pages and catalog.
const suite = process.env.NODE_SUITE;
if (!["prices", "all"].includes(suite)) throw new Error("Unknown Node.js suite");
const focused = suite === "prices";
if (focused) {
  const ids = JSON.parse(process.env.PRICE_IDS || "[]");
  if (!Array.isArray(ids) || !ids.length) throw new Error("Missing changed product IDs");
}
const marker = "@prices ";
const files = readdirSync("tests").filter(name => name.endsWith(".test.mjs") && name !== "generated.test.mjs")
  .map(name => "tests/" + name)
  .filter(path => !focused || readFileSync(path, "utf8").includes(marker));
if (!files.length) throw new Error("No test files found");
const args = ["--test", "--test-reporter=tap"];
if (focused) args.push("--test-name-pattern=^" + marker);
const result = spawnSync(process.execPath, [...args, ...files], { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
if (result.error) throw result.error;
process.stdout.write(result.stdout);
process.stderr.write(result.stderr);
if (result.status !== 0) process.exit(result.status ?? 1);
if (focused && (!/^# tests 11$/m.test(result.stdout) || !/^# pass 11$/m.test(result.stdout))) {
  throw new Error("Expected exactly 11 successful price tests");
}
