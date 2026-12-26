import { readFileSync, readdirSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { catalog } from "../../assets/catalog-data.js";
import { typographText } from "../../assets/typography.js";
import { expectedOrderItem, orderItemFromLink } from "../helpers/catalog.mjs";
import { catalogPrice } from "../../assets/catalog-model.js";

// A full suite with no changed prices still exercises one real product.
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
    const name = typographText(product.name);
    const description = product.description && typographText(product.description);
    const expectedItem = expectedOrderItem(product);
    await page.goto(`catalog/?audit=price&product=${id}#product-${id}`);
    const card = page.locator(`#product-${id}`);
    await expect(card).toBeVisible();
    await expect(card.locator(".catalog-product-head strong")).toHaveText(price);
    await card.locator("summary").press("Enter");
    for (const host of ["t.me", "wa.me"]) {
      const link = card.locator(`a[href^="https://${host}/"]`);
      await expect(link).toBeVisible();
      expect(orderItemFromLink(await link.getAttribute("href")), host).toBe(expectedItem);
    }
    await card.locator("[data-order-add]").press("Space");
    const list = page.locator("#order-list");
    const item = list.locator(`[data-order-key="${id}"] .catalog-order-item__product`);
    await expect(item.locator("strong")).toHaveText(name);
    await expect(item.locator("span")).toHaveText([price, description].filter(Boolean));
    for (const host of ["t.me", "wa.me"]) {
      const link = list.locator(`a[href^="https://${host}/"]`);
      expect(orderItemFromLink(await link.getAttribute("href")), host).toBe(expectedItem);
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
