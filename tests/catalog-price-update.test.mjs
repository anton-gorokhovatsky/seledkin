import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { catalog, inventory } from "../assets/catalog-data.js";
import { confirmedPrices, confirmations } from "../scripts/confirmed-prices.mjs";
import { expectedOrderItem, orderItemFromLink } from "./helpers/catalog.mjs";
import { orderLinks, restoreOrderKeys } from "../assets/catalog-model.js";
import { recipes, currentSelections, resolveProduct, editorialPath } from "../scripts/recipe-content.mjs";

function verifyOrderLinks(product) {
  const links = orderLinks(product);
  for (const channel of ["telegram", "whatsapp"]) {
    assert.equal(orderItemFromLink(links[channel]), expectedOrderItem(product), `${product.id} in ${channel}`);
  }
}

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const update = JSON.parse(read("content/prices/oleg-2026-10-21.json"));
const source = read(update.source).split("\n");
const all = new Map(inventory.flatMap(category => category.items.map(product => [product.id, product])));
const listed = new Map(catalog.flatMap(category => category.items.map(product => [product.id, product])));
const approved = confirmedPrices(confirmations);
const laterPosts = new Map([
  ["prepared-fish-009", { post: 705, previous: null }],
  ["steaks-005", { post: 712, previous: "2990 ₽/кг" }],
]);
const rubles = value => Number(value.match(/^\s*([\d\s\u00a0\u202f]+)\s*[₽р]/u)?.[1].replace(/\s/gu, ""));
const portion = value => {
  if (/\/\s*кг$/u.test(value)) return [1, "кг"];
  const part = value.replaceAll(".", ",").match(/\/\s*(\d+(?:,\d+)?)\s*(кг|мл|л|литра?)/u);
  if (!part) return null;
  return [Number(part[1].replace(",", ".")), part[2].startsWith("литр") ? "л" : part[2]];
};

test("@prices every price row in Oleg's supplied list is accounted for once, including explicit blanks and the sprats duplicate", () => {
  const prices = source.flatMap((line, index) =>
    /^\s*(?:\d[\d ]*\s*)?(?:₽|р\/)/u.test(line) && line.trim() !== "590₽/" ? [index + 1] : []);
  assert.equal(prices.length, 143);
  assert.deepEqual(update.rows.map(row => row.priceLine), prices);
  assert.equal(update.rows.filter(row => row.price === null).length, 18);
  for (const row of update.rows) {
    assert.equal(source[row.nameLine - 1], row.name);
    assert.equal(source[row.priceLine - 1].trim(), row.rawPrice);
    const product = all.get(row.product);
    assert.ok(product, `Unaccounted source product: ${row.name}`);
    // The historic price list stays independently verifiable after a new sale price.
    const sourcePortion = portion(row.rawPrice);
    if (row.price !== null) {
      assert.equal(rubles(row.price), rubles(row.rawPrice), row.name);
      if (sourcePortion) assert.deepEqual(portion(row.price), sourcePortion, row.name);
    }
    const later = laterPosts.get(product.id);
    if (later) {
      assert.equal(row.price, later.previous);
      assert.equal(product.source, `https://t.me/kapitanseledkin/${later.post}`);
      assert.ok(listed.has(product.id));
      if (!approved.has(product.id)) {
        assert.match(read(`content/journal/${later.post}.html`), new RegExp(`\\b${rubles(product.price)}\\s+₽`));
      }
    }
    if (approved.has(product.id)) {
      assert.equal(product.price, approved.get(product.id), product.id);
      assert.ok(listed.has(product.id));
    } else if (!later) {
      assert.equal(product.price, row.price, `${row.name}: ${row.rawPrice}`);
    }
    if (product.price === null) {
      assert.equal(product.unlistedReason, "no-price");
      assert.equal(listed.has(product.id), false);
    } else {
      if (sourcePortion) assert.deepEqual(portion(product.price), sourcePortion, row.name);
      verifyOrderLinks(product);
    }
  }
  const sprats = update.rows.filter(row => /Шпроты/u.test(row.name));
  assert.equal(sprats.length, 2);
  assert.equal(sprats[0].product, sprats[1].product);
  for (const row of update.pending) {
    assert.equal(source[row.line - 1], row.raw);
    assert.equal(all.get(row.product).price, null, "A malformed price must not become an invented selling price");
  }
  for (const row of update.clarifications) {
    assert.equal(source[row.line - 1], row.raw);
    assert.equal(row.confirmedBy, "user");
    assert.equal(listed.get(row.product).price, approved.get(row.product) ?? row.price);
    verifyOrderLinks(listed.get(row.product));
  }
});

test("@prices confirmed amounts match the exact product, pack and both order drafts", () => {
  const changed = JSON.parse(process.env.PRICE_IDS || "[]");
  for (const id of ["caviar-005", "coho-roe-2026", "trout-roe"]) {
    assert.equal(listed.get(id).quantityUnit, "pack", id);
    assert.match(approved.get(id), /^\d+ ₽\/0,250 кг$/u, id);
  }
  for (const id of changed) {
    assert.ok(approved.has(id), `Missing independent confirmation for ${id}`);
  }
  for (const [id, price] of approved) {
    const product = listed.get(id);
    assert.ok(product, `Missing confirmed product: ${id}`);
    assert.equal(product.priceSource?.confirmedBy, "user", id);
    assert.equal(product.price, price, id);
    verifyOrderLinks(product);
  }
  for (const product of listed.values()) {
    if (product.priceSource?.confirmedBy === "user") assert.ok(approved.has(product.id), product.id);
  }
});

test("@prices an order for a different product at the same price is distinguishable in either messenger", () => {
  const trout = listed.get("trout-roe"), coho = listed.get("coho-roe-2026");
  for (const other of [{ ...trout, name: coho.name }, { ...trout, description: coho.description }]) {
    for (const link of Object.values(orderLinks(other))) {
      assert.notEqual(orderItemFromLink(link), expectedOrderItem(trout));
    }
  }
});

test("different packages keep different IDs and cannot replace a saved order by name", () => {
  for (const { product: old, replacement } of update.retiredPackages) {
    assert.ok(all.has(old) && listed.has(replacement));
    assert.equal(all.get(old).price, null);
    assert.notEqual(old, replacement);
    assert.deepEqual(restoreOrderKeys([old], catalog), []);
    assert.deepEqual(restoreOrderKeys([old, replacement], catalog), [replacement]);
  }
  for (const [id, unit] of [
    ["pink-salmon-roe-125", "pack"], ["pike-roe-112", "pack"], ["masago-roe-500", "pack"],
    ["anchovy-fillet-in-oil", "kg"], ["soy-sauce-500", "pack"], ["other-015", "pack"], ["other-024", "pack"],
  ]) {
    const original = [...update.rows, ...update.clarifications].find(row => row.product === id);
    assert.equal(listed.get(id).price, approved.get(id) ?? original.price, id);
    assert.equal(listed.get(id).quantityUnit, unit);
  }
});

test("unpriced products retain the dated editorial reference but have no current-price card or catalog link", () => {
  const catalogPage = read("catalog/index.html");
  const contextPages = [read("index.html"), read("recipes/index.html"), ...JSON.parse(read("content/journal.json")).map(entry => read(`${editorialPath(entry.id)}index.html`))];
  for (const product of all.values()) {
    if (product.price !== null) {
      assert.ok(rubles(product.price) > 0, product.id);
      assert.ok(listed.has(product.id));
      continue;
    }
    assert.ok(product.unlistedReason, `An unexplained missing price: ${product.id}`);
    assert.ok(!catalogPage.includes(`id="product-${product.id}"`));
    for (const html of contextPages) assert.ok(!html.includes(`?product=${product.id}#`), `Unlisted selling link: ${product.id}`);
  }
  const gorbusha = recipes.find(recipe => recipe.id === 150);
  assert.equal(resolveProduct(gorbusha.products[0]).product.id, "frozen-fish-008");
  assert.deepEqual(currentSelections(gorbusha.products), []);
  assert.ok(read("recipes/150/index.html").includes('class="ship-log-entry__body"'));
});
