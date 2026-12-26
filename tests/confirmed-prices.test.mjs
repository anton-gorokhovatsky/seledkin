import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { applyPrices, confirmations } from "../scripts/confirmed-prices.mjs";

const source = '  item("fish", "pack", "Рыба", "490 ₽/0,250 кг", null, {"source":"post","priceSource":{"line":2}}),\n';
const confirmation = { products: ["fish"], price: "590 ₽/0,250 кг", confirmedBy: "user" };

test("one approved amount updates a literal catalog row without changing its identity or story", () => {
  const next = applyPrices(source, [confirmation]);
  assert.equal(next, source.replace("490", "590").replace('"line":2', '"confirmedBy":"user"'));
  assert.equal(applyPrices(next, [confirmation]), next);
  const catalog = readFileSync(new URL("../assets/catalog-data.js", import.meta.url), "utf8");
  assert.ok(applyPrices(catalog, confirmations) === catalog, "Run node scripts/confirmed-prices.mjs --write");
});

test("approval cannot change the pack, invent a product, relist an item or omit confirmation", () => {
  for (const change of [{ products: ["another"] }, { price: "590 ₽/0,125 кг" }, { price: "0 ₽/0,250 кг" },
    { price: "590 ₽/кг" }, { confirmedBy: null }, { products: [] }]) {
    assert.throws(() => applyPrices(source, [{ ...confirmation, ...change }]));
  }
  assert.throws(() => applyPrices(source, [confirmation, confirmation]), /repeated/);
  assert.throws(() => applyPrices(source.replace('"490 ₽/0,250 кг"', "null"), [confirmation]), /Not a listed/);
  assert.throws(() => applyPrices(applyPrices(source, [confirmation]), []), /Missing price/);
});
