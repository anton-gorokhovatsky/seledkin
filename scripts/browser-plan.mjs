import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { printPlan } from "./release-scope.mjs";

// Count the same suite that each runner will execute, including generated
// tests for product IDs and typography pages. Fail before uploading an empty gate.
export function browserPlan({ scope, browser_grep, typography_pages = [], price_ids = [] }) {
  if (!["full", "scoped", "typography", "browser-check"].includes(scope)) return { browser_shards: [] };
  if (scope !== "full" && !browser_grep) throw new Error("Missing browser selector");
  const args = ["node_modules/@playwright/test/cli.js", "test", "--list", "--reporter=list"];
  if (browser_grep) args.push("--grep", browser_grep);
  const listing = execFileSync(process.execPath, args, {
    encoding: "utf8", env: { ...process.env, FORCE_COLOR: "0",
      TYPOGRAPHY_PAGES: JSON.stringify(typography_pages), PRICE_IDS: JSON.stringify(price_ids) },
  });
  const total = Number(listing.match(/^Total: (\d+) tests? in /m)?.[1]);
  if (!total) throw new Error("Empty Playwright plan");
  const words = new Set(listing.split(/\s+/));
  for (const tag of browser_grep.split("|").filter(Boolean)) {
    if (!words.has(tag)) throw new Error(`No Playwright tests found for ${tag}`);
  }
  return { browser_count: total, browser_shards: shardsFor(total, scope) };
}

export function shardsFor(total, scope) {
  const count = Math.min(8, total, Math.max(scope === "browser-check" ? 2 : 1, Math.ceil(total / 24)));
  return Array.from({ length: count }, (_, i) => `${i + 1}/${count}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  printPlan(browserPlan({
    scope: process.env.RELEASE_SCOPE, browser_grep: process.env.BROWSER_GREP,
    typography_pages: JSON.parse(process.env.TYPOGRAPHY_PAGES || "[]"),
    price_ids: JSON.parse(process.env.PRICE_IDS || "[]"),
  }));
}
