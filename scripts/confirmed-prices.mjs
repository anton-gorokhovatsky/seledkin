import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = new URL("../", import.meta.url);
const file = new URL("assets/catalog-data.js", root);
export const confirmations = JSON.parse(readFileSync(new URL("content/prices/confirmed.json", root), "utf8"));

export function confirmedPrices(records) {
  const prices = new Map();
  if (!Array.isArray(records) || !records.length) throw new Error("Missing price confirmations");
  for (const { products, price, confirmedBy } of records) {
    if (!Array.isArray(products) || !products.length || confirmedBy !== "user"
        || typeof price !== "string" || !/^[1-9]\d* ₽(?:\/[^\r\n]+)?$/u.test(price)) {
      throw new Error("Invalid confirmed price or source");
    }
    for (const id of products) {
      if (typeof id !== "string" || !/^[a-z0-9-]+$/.test(id) || prices.has(id)) throw new Error(`Invalid or repeated product: ${id}`);
      prices.set(id, price);
    }
  }
  return prices;
}

// Change only the amount and its provenance in existing literal item rows.
// Public pages and orders keep reading the same catalog as before.
export function applyPrices(source, records) {
  const pending = confirmedPrices(records);
  const updated = source.replace(/^(\s*item\()(.*)(\),)$/gm, (line, start, args, end) => {
    const row = JSON.parse(`[${args}]`);
    const [id, , , current, , metadata = {}] = row;
    if (!pending.has(id)) {
      if (metadata.priceSource?.confirmedBy === "user") throw new Error(`Missing confirmation: ${id}`);
      return line;
    }
    const price = pending.get(id);
    if (!current || current.replace(/^\d+/, "") !== price.replace(/^\d+/, "")) {
      throw new Error(`Not a listed product with the same unit: ${id}`);
    }
    pending.delete(id);
    row[3] = price;
    row[5] = { ...metadata, priceSource: { confirmedBy: "user" } };
    return start + row.map(value => JSON.stringify(value)).join(", ") + end;
  });
  if (pending.size) throw new Error(`Unknown product: ${[...pending].join(", ")}`);
  return updated;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const source = readFileSync(file, "utf8");
  const updated = applyPrices(source, confirmations);
  if (process.argv[2] === "--write") {
    if (source !== updated) writeFileSync(file, updated);
    for (const script of ["build-site", "build-catalog"]) {
      execFileSync(process.execPath, [`scripts/${script}.mjs`], { cwd: root, stdio: "inherit" });
    }
  } else if (source !== updated) {
    throw new Error("Prices differ from the confirmations. Run node scripts/confirmed-prices.mjs --write");
  }
}
