import { typographText } from "../../assets/typography.js";
import { catalog } from "../../assets/catalog-data.js";
import { catalogPrice, positionCount, catalogPositionCount, groupCatalogProducts } from "../../assets/catalog-model.js";

const productsById = new Map(catalog.flatMap(category => category.items).map(product => [product.id, product]));
export const currentPrice = id => catalogPrice(productsById.get(id).price);
export function linkedPrice(html, id) {
  const product = html.match(/<article class="meal-product">[\s\S]*?<\/article>/g)
    ?.find(card => card.includes(`href="../../catalog/?product=${id}#product-${id}"`));
  return product?.match(/<strong>([^<]+)<\/strong>/)?.[1];
}

// Compare the single selected item independently of the message generator.
// Equal prices or names alone cannot distinguish different products or packs.
export const expectedOrderItem = product => [
  typographText(product.name), product.description && typographText(product.description), catalogPrice(product.price),
].filter(Boolean).join("\n");

// Omit the greeting and the closing question.
export const orderItemFromLink = href => new URL(href).searchParams.get("text")?.split("\n").slice(1, -1).join("\n");

// Data completeness and exact source prices have their own price-list contract.
// Journey tests compare the rendered count with the current published inventory.
export const catalogSize = catalog.reduce((total, category) => total + category.items.length, 0);
export const catalogVisibleSize = catalogPositionCount(catalog);
export const catalogCount = positionCount(catalogVisibleSize);
export const categorySize = slug => groupCatalogProducts(catalog.find(category => category.slug === slug).items).length;
export const legacyCatalogSize = catalog.flatMap(category => category.items)
  .filter(product => product.previousCategory === "other").length;
