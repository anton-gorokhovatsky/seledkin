import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { browserPlan, shardsFor } from "../scripts/browser-plan.mjs";
import { pushedMain } from "../scripts/preview-release.mjs";
import { releasePlan, scopedBrowserTags } from "../scripts/release-scope.mjs";

const price = amount => `${amount} ₽ за 250 г`;
const row = amount => `  item("roe", "pack", "Икра", "${amount} ₽/0,250 кг", "Банка", {"priceSource":{"line":${amount}}}),\n`;
const card = amount => `<article class="catalog-product" id="product-roe" tabindex="-1" data-product-id="roe">
  <strong>${price(amount)}</strong><a href="https://t.me/shop?text=${encodeURIComponent(price(amount))}">T</a>
  <a href="https://wa.me/shop?text=${encodeURIComponent(price(amount))}">W</a></article>`;
const linked = amount => `<article class="meal-product"><h3><a href="../../catalog/?product=roe#product-roe">Икра</a></h3><strong>${price(amount)}</strong></article>`;
const home = amount => `<h4><a href="catalog/?product=roe#product-roe"><span class="catalog-product-name">Икра</span></a></h4><strong>${price(amount)}</strong>`;
const change = (path, render) => ({ path, before: render(490), after: render(590) });
const data = change("assets/catalog-data.js", row), catalog = change("catalog/index.html", card);
const reference = change("recipes/42/index.html", linked);

test("only exact amounts in matching products and both messages select the price suite", () => {
  const update = [data, catalog, reference, change("journal/20/index.html", linked), change("index.html", home)];
  const plan = releasePlan(update);
  assert.equal(plan.scope, "scoped");
  assert.equal(plan.browser_grep, "@prices");
  assert.deepEqual(plan.price_ids, ["roe"]);
  assert.ok(plan.code_checks_required && plan.publish_required);
  for (const damaged of [
    { ...catalog, after: catalog.after.replace(encodeURIComponent(price(590)), encodeURIComponent(price(490))) },
    { ...catalog, after: catalog.after.replace("wa.me", "example.org") },
    { ...catalog, after: catalog.after.replace("590", "500") },
    { ...catalog, after: catalog.after + "<script>extra()</script>" },
  ]) assert.deepEqual(releasePlan([data, damaged]).price_ids, []);
  for (const after of [row(590).replace("Банка", "Пачка"), row(590).replace("250", "125"),
    row(590).replace("pack", "kg"), row(590) + "other()"]) {
    assert.deepEqual(releasePlan([{ ...data, after }, catalog]).price_ids, []);
  }
  assert.equal(releasePlan([data, catalog, { ...reference, after: linked(500) }]).scope, "full");
  const mixed = releasePlan([...update, { path: "assets/sea-motion.js", before: "a", after: "b" }]);
  assert.equal(mixed.scope, "full");
  assert.deepEqual(mixed.price_ids, ["roe"]);
  assert.deepEqual(releasePlan(update, "full").price_ids, ["roe"]);
});

test("repeated optical adjustments have a component gate and compose with prices", () => {
  const before = `:where(.source-button, .floating-menu, .theme-toggle) { --control-label-offset: 0.04em; }
button > .harpoon-mark:only-child > use { transform: translate(-4%, -4.5%); }`;
  const css = { path: "assets/styles.css", before, after: before.replace("0.04em", "0.05em").replace("-4%", "-3.5%") };
  assert.equal(releasePlan([css]).browser_grep, "@control-optics");
  assert.equal(releasePlan([data, catalog, css]).browser_grep, "@control-optics|@prices");
  for (const after of [css.after.replace("0.05em", "1em"), css.after.replace("0.05em;", "0.05em;min-height:0;"),
    css.after.replace("-3.5%", "-40%"), css.after + ":root{--ink:red}"]) {
    const causes = [];
    assert.equal(scopedBrowserTags([{ ...css, after }], path => causes.push(path)), null);
    assert.deepEqual(causes, [css.path]);
  }
});

test("one build is checked in bounded groups, no browser job for unchanged site or editorial Chrome", () => {
  for (const total of [1, 24, 25, 60, 190, 362]) {
    const shards = shardsFor(total);
    assert.equal(shards.length, Math.min(8, Math.ceil(total / 24)));
    assert.deepEqual(shards, Array.from({ length: shards.length }, (_, i) => `${i + 1}/${shards.length}`));
  }
  assert.deepEqual(browserPlan(releasePlan([])).browser_shards, []);
  assert.deepEqual(browserPlan(releasePlan([], "editorial")).browser_shards, []);
  assert.throws(() => browserPlan({ scope: "scoped", browser_grep: "" }));
  const workflow = readFileSync(new URL("../.github/workflows/pages.yml", import.meta.url), "utf8");
  assert.match(workflow, /fail-fast: false/);
  assert.match(workflow, /needs: \[build, browser\]/);
  assert.match(workflow, /needs\.browser\.result == 'success'/);
  assert.match(workflow, /--shard="\$SHARD"/);
  assert.equal(workflow.match(/pnpm run package:site/g)?.length, 1);
  assert.equal(workflow.match(/\$\{\{ needs\.build\.outputs\.artifact_name \}\}/g)?.length, 2);
});

test("manual browser rehearsal never deploys or narrows real public changes", () => {
  const rehearsal = releasePlan([], "browser-check");
  assert.equal(rehearsal.scope, "browser-check");
  assert.ok(rehearsal.browser_required && !rehearsal.publish_required);
  for (const changes of [null, [{ path: "assets/mixed.js" }], [data, catalog]]) {
    const plan = releasePlan(changes, "browser-check");
    assert.equal(plan.scope, releasePlan(changes).scope);
    assert.equal(plan.publish_required, false);
  }
  assert.equal(releasePlan([], "full").scope, "full");
  assert.equal(releasePlan(null).scope, "full");
  assert.equal(releasePlan([]).publish_required, false);
});

test("a post cannot cover an extra command after packaging or a different upload", () => {
  const path = ".github/workflows/pages.yml";
  const current = readFileSync(new URL("../" + path, import.meta.url), "utf8");
  const original = current.split("\n  browser:")[0]
    .replace("          name: ${{ steps.artifact.outputs.name }}\n", "")
    + "  deploy:\n" + current.slice(current.indexOf("    environment:\n"), current.indexOf("        with:\n          artifact_name:"));
  const plan = after => releasePlan([{ path, before: original, after },
    { path: "content/journal/704.html", before: "<p>А</p>", after: "<p>Б</p>" },
    { path: "journal/704/index.html", before: "<main>А</main>", after: "<main>Б</main>" }]);
  assert.equal(plan(current).scope, "editorial");
  assert.ok(plan(current).code_checks_required);
  for (const damaged of [
    current.replace("      - name: Upload the single", "      - run: echo broken > _site/index.html\n      - name: Upload the single"),
    current.replace("path: _site", "path: elsewhere"), current.replace("actions/deploy-pages@", "actions/other@"),
    current.replace("pnpm run lint", "pnpm run other"),
  ]) assert.equal(plan(damaged).scope, "full");
});

test("the pre-push check targets exactly the commit pushed to main", () => {
  const sha = "a".repeat(40), other = "b".repeat(40);
  const feature = `refs/heads/work ${other} refs/heads/work ${sha}\n`;
  assert.equal(pushedMain(feature), null);
  assert.equal(pushedMain(`(delete) ${"0".repeat(40)} refs/heads/main ${other}\n`), null);
  assert.equal(pushedMain(feature + `HEAD ${sha} refs/heads/main ${other}\n`), sha);
});
