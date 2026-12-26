import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { browserPlan } from "./browser-plan.mjs";
import { publishedBase } from "./published-base.mjs";
import { pushedPaths, readReleaseChanges, releasePlan, scopedBrowserTags } from "./release-scope.mjs";

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();

export function pushedMain(input) {
  const update = input.trim().split("\n").map(line => line.split(" "))
    .find(([, , ref]) => ref === "refs/heads/main");
  return update && !/^0+$/.test(update[1]) ? update[1] : null;
}

export async function preview(head, guard) {
  if (head !== git("rev-parse", "HEAD")) throw new Error("Для прогноза откройте отправляемый коммит.");
  if (git("diff", "--name-only", head, "--", "scripts/", "tests/", "playwright.config.mjs", ".github/workflows/")) {
    throw new Error("Сохраните изменения проверок в коммите перед прогнозом.");
  }
  const repo = execFileSync("gh", ["repo", "view", "--json", "nameWithOwner", "--jq", ".nameWithOwner"], { encoding: "utf8" }).trim();
  const base = await publishedBase(repo);
  if (base) {
    try { git("cat-file", "-e", `${base}^{commit}`); }
    catch { git("fetch", "--no-tags", "--depth=1", "origin", base); }
  }
  const changes = readReleaseChanges(base, head);
  const plan = releasePlan(changes, "auto", pushedPaths(head) ?? undefined);
  console.log(`Pages ${base || "неизвестно"} → ${head}`);
  console.log(`scope=${plan.scope}  ${plan.code_checks_required ? "pnpm lint" : "редакционные проверки"}  publish_required=${plan.publish_required}`);
  console.log(`node_suite=${plan.node_suite}${plan.node_suite === "prices" ? "  (11 тестов)" : ""}`);
  if (plan.scope === "full") {
    if (!changes) console.log("Недоступно сравнение с последней публикацией.");
    else {
      const causes = [];
      scopedBrowserTags(changes, path => causes.push(path));
      console.log("За пределами узких проверок", causes[0] || changes.map(change => change.path).join(", "));
    }
  }
  if (plan.editorial_ids.length) console.log("editorial_ids", plan.editorial_ids.join(", "), "Chrome");
  if (plan.price_ids.length) console.log("price_ids", plan.price_ids.join(", "));
  if (plan.typography_pages.length) console.log("typography_pages", plan.typography_pages.join(", "));
  const { browser_count, browser_shards } = browserPlan(plan);
  if (browser_count) console.log(`Chromium + WebKit  ${browser_count} тестов, групп — ${browser_shards.length}, browser_grep=${plan.browser_grep || "*"}`);
  if (guard && plan.scope === "full" && process.env.KS_ALLOW_FULL !== "1") {
    throw new Error("Полный прогон остановлен до отправки. Проверьте причину. Для намеренного полного прогона используйте KS_ALLOW_FULL=1 git push.");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const guard = process.argv[2] === "--pre-push";
  const head = guard ? pushedMain(readFileSync(0, "utf8")) : git("rev-parse", "HEAD");
  if (head) {
    try { await preview(head, guard); }
    catch (error) {
      console.error(error.message);
      process.exitCode = 1;
    }
  }
}
