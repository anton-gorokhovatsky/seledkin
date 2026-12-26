import { readFileSync, readdirSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { catalog } from "../../assets/catalog-data.js";
import { catalogPrice } from "../../assets/catalog-model.js";

// The release plan supplies the changed IDs. Keep a real example in the
// unfiltered suite and in the no-deploy rehearsal.
const ids = JSON.parse(process.env.PRICE_IDS || "[]");
const products = catalog.flatMap(category => category.items);
const sections = ["journal", "recipes"];
const pages = ["", "recipes/", ...sections.flatMap(section =>
  readdirSync(section).filter(name => /^\d+$/.test(name)).map(name => `${section}/${name}/`))];
const references = pages.map(route => ({ route, html: readFileSync(`${route}index.html`, "utf8") }));
for (const id of ids.length ? ids : ["trout-roe"]) {
  test(`the current price of ${id} reaches the card, list and both order drafts @prices`, async ({ page }) => {
    const product = products.find(item => item.id === id);
    expect(product).toBeDefined();
    const price = catalogPrice(product.price);
    await page.goto(`catalog/?audit=price&product=${id}#product-${id}`);
    const card = page.locator(`#product-${id}`);
    await expect(card).toBeVisible();
    await expect(card.locator(".catalog-product-head strong")).toHaveText(price);
    await card.locator("summary").press("Enter");
    for (const host of ["t.me", "wa.me"]) {
      const link = card.locator(`a[href^="https://${host}/"]`);
      await expect(link).toBeVisible();
      const draft = new URL(await link.getAttribute("href")).searchParams.get("text");
      expect(draft).toContain(price);
    }
    await card.locator("[data-order-add]").press("Space");
    const list = page.locator("#order-list");
    await expect(list.locator(`[data-order-key="${id}"] .catalog-order-item__product`)).toContainText(price);
    for (const host of ["t.me", "wa.me"]) {
      const link = list.locator(`a[href^="https://${host}/"]`);
      const draft = new URL(await link.getAttribute("href")).searchParams.get("text");
      expect(draft).toContain(price);
    }

    // Follow every static price reference for this SKU, including recipes
    // and journal entries outside the current homepage selection.
    const href = `catalog/?product=${id}#product-${id}`;
    for (const { route, html } of references) {
      const marker = !route ? `<h4><a href="${href}">` : route === "recipes/"
        ? `href="../${href}">` : `<h3><a href="../../${href}">`;
      if (!html.includes(marker)) continue;
      const link = `a[href$="${href}"]`;
      const selector = !route ? `.price-preview .catalog-product:has(${link}) strong`
        : route === "recipes/" ? `${link}.recipe-record-product .recipe-record-product__price, .meal-product:has(${link}) strong`
        : `.meal-product:has(${link}) strong`;
      await page.goto(`${route}?audit=price-links`);
      const labels = page.locator(selector);
      await expect(labels.first(), route).toBeAttached();
      for (const label of await labels.all()) await expect(label, route).toHaveText(price);
    }
  });
}
