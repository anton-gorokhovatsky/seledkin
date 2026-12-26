import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { catalog, inventory } from "../assets/catalog-data.js";
import { catalogPrice, productLabel, productDescription, orderLinks, positionCount, productNotes, productSearchText, productKey, groupCatalogProducts, catalogPositionCount, packageLabel } from "../assets/catalog-model.js";
import { typographText } from "../assets/typography.js";
import { recipeContent, productRecipeLinks, matchesProduct, editorialPath } from "./recipe-content.mjs";
import { olegSources as sources, audioFragmentHref } from "./oleg-content.mjs";

const path = fileURLToPath(new URL("../catalog/index.html", import.meta.url));
const original = readFileSync(path, "utf8");
const escape = (value) => String(value).replaceAll("&", "&amp;").replaceAll('"', "&quot;")
  .replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const text = (value) => escape(typographText(value));
const journal = JSON.parse(readFileSync(new URL("../content/journal.json", import.meta.url), "utf8"));
const guidance = JSON.parse(readFileSync(new URL("../content/catalog-guidance.json", import.meta.url), "utf8"));
const details = JSON.parse(readFileSync(new URL("../content/catalog-details.json", import.meta.url), "utf8"));
const normalize = value => value.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/gu, " ").trim();
const productIds = new Set(inventory.flatMap(category => category.items.map(product => product.id)));
const detailsByProduct = new Map();
for (const item of details.products) {
  if (!productIds.has(item.product) || detailsByProduct.has(item.product)) throw new Error(`Invalid details product: ${item.product}`);
  if (!Number.isInteger(item.source?.row) || !item.source.name || !item.source.description) throw new Error(`Missing details source: ${item.product}`);
  if (item.kcalPer100g !== undefined) {
    const sourceEnergy = item.source.description.match(/калорийность\s*:?\s*(\d+(?:[.,]\d+)?)\s*ккал/iu);
    if (!sourceEnergy || Number(sourceEnergy[1].replace(",", ".")) !== item.kcalPer100g || item.kcalPer100g <= 0) {
      throw new Error(`Calories must retain the source value and unit: ${item.product}`);
    }
  }
  detailsByProduct.set(item.product, item);
}
const guidedProducts = new Set();
for (const item of guidance) {
  if (!productIds.has(item.product) || guidedProducts.has(item.product)) throw new Error(`Invalid guidance product: ${item.product}`);
  const source = item.entry ? journal.find(entry => entry.id === item.entry) : sources.textSources.find(source => source.id === item.source);
  if (!source) throw new Error(`Missing guidance source: ${item.entry ?? item.source}`);
  const body = readFileSync(new URL(item.entry ? `../content/journal/${item.entry}.html` : `../content/sources/${source.sourceFile}`, import.meta.url), "utf8");
  if (!item.quote || !normalize(body).includes(normalize(item.quote))) throw new Error(`Guidance must quote Oleg verbatim: ${item.product}`);
  guidedProducts.add(item.product);
}
for (const source of [...sources.audio, ...sources.video]) {
  if (!source.label || !/^https:\/\//.test(source.url) || source.products.some(id => !productIds.has(id))) throw new Error(`Invalid Oleg media source: ${source.id}`);
}
const media = JSON.parse(readFileSync(new URL("../assets/media-variants.json", import.meta.url), "utf8"));
function adviceLink(href, title, photo) {
  const variants = media.filter(item => item.source === photo?.image && item.width > 32).sort((a, b) => a.width - b.width);
  if (!variants.length) return `<a href="${escape(href)}">${text(title)}</a>`;
  const { width, height } = variants.at(-1);
  return `<a class="catalog-advice-link" href="${escape(href)}">${text(title)}<span class="catalog-advice-photo" aria-hidden="true"><img src="../assets/${escape(variants[0].file)}" srcset="${variants.map(item => `../assets/${escape(item.file)} ${item.width}w`).join(", ")}" sizes="240px" width="${width}" height="${height}" loading="lazy" decoding="async" alt="" /></span></a>`;
}

function renderProduct(product, category) {
  const links = orderLinks(product);
  const detail = detailsByProduct.get(product.id);
  const facts = [detail?.form, detail?.size].filter(Boolean).join(" · ");
  const keywords = [productSearchText(category, product), facts, detail?.ingredients, detail?.handling, product.variantGroup && packageLabel(product)].filter(Boolean).join(" ");
  const notes = productNotes(product);
  const tip = guidance.find(item => item.product === product.id);
  const source = tip && journal.find(entry => entry.id === tip.entry);
  const externalSource = tip?.source && sources.textSources.find(source => source.id === tip.source);
  const audioChapters = sources.audio.flatMap(audio => audio.chapters
    .filter(chapter => chapter.catalog !== false && chapter.products.includes(product.id)).map(chapter => ({ audio, chapter })));
  const related = productRecipeLinks(category, product);
  const audioNote = tip ? null : audioChapters[0];
  const adviceEntries = (source ? [source, ...related.filter(entry => entry.id !== source.id)] : related).slice(0, 2);
  const advice = adviceEntries.map(recipe =>
    adviceLink(`../${editorialPath(recipe.id)}`, recipe.title, journal.find(entry => entry.id === recipe.id)));
  if (externalSource?.entry && !adviceEntries.some(entry => entry.id === externalSource.entry)) {
    advice.unshift(adviceLink(`../${editorialPath(externalSource.entry)}`, externalSource.label, journal.find(entry => entry.id === externalSource.entry)));
  }
  for (const story of recipeContent.productStories.filter(story => story.products.some(selection => matchesProduct(selection, category, product)))) {
    const localEntry = journal.find(entry => `https://t.me/kapitanseledkin/${entry.id}` === story.source);
    if (localEntry && !adviceEntries.some(entry => entry.id === localEntry.id)) advice.push(adviceLink(`../${editorialPath(localEntry.id)}`, story.label, story));
  }
  return `
              <article class="catalog-product" id="product-${escape(product.id)}" tabindex="-1" data-product-id="${escape(product.id)}" data-search-text="${escape(keywords)}" data-product-name="${escape(product.name)}" data-product-category="${category.slug}"${product.previousCategory ? ` data-previous-category="${product.previousCategory}"` : ""}>
                <div class="catalog-product-head"><h4><span class="catalog-product-name">${text(product.name)}</span></h4><strong>${escape(catalogPrice(product.price))}</strong></div>${product.description && !detail?.descriptionCoveredByFacts ? `
                <p>${text(productDescription(product))}</p>` : ""}${notes ? `
                <p>${escape(notes)}</p>` : ""}${facts ? `
                <p class="catalog-product-facts">${text(facts)}</p>` : ""}${detail?.kcalPer100g !== undefined ? `
                <p class="catalog-product-calories">${text(`${new Intl.NumberFormat("ru-RU").format(detail.kcalPer100g)}\u00a0ккал на 100 г`)}</p>` : ""}${detail?.ingredients ? `
                <p class="catalog-product-ingredients">${text(`Состав: ${detail.ingredients}`)}</p>` : ""}${detail?.handling ? `
                <p class="catalog-product-handling">${text(detail.handling)}</p>` : ""}
                <div class="catalog-product-controls">
                <div class="catalog-product-actions" hidden>
                  <button type="button" class="catalog-product-add" data-order-add value="${escape(productKey(category, product))}"><span class="control-label">В список заказа</span></button>
                  <span class="catalog-product-added" data-order-added aria-hidden="true" hidden>Добавлено</span>
                  <button type="button" class="catalog-product-remove" data-order-remove value="${escape(productKey(category, product))}" aria-label="Убрать из списка: ${escape(productLabel(product))}" hidden><span class="control-label">Убрать</span></button>
                </div>
                <details class="catalog-product-order">
                  <summary id="order-${escape(product.id)}"><span class="control-label">Уточнить наличие</span><span class="visually-hidden">: ${escape(productLabel(product))}</span></summary>
                  <div class="catalog-product-order__channels">
                    <a href="${escape(links.telegram)}">В&nbsp;Телеграме</a>
                    <a href="${escape(links.whatsapp)}">В&nbsp;WhatsApp</a>
                    <a href="tel:+79166751452">Позвонить</a>
                  </div>
                </details>
                </div>${tip || audioNote || advice.length ? `
                <div class="catalog-product-advice"><span>${audioNote?.chapter.catalogLabel ?? (tip || related.length ? "Олег советует" : "Олег рассказывает")}</span>${tip ? `<blockquote cite="${escape(externalSource?.url ?? `../${editorialPath(tip.entry)}`)}"${externalSource ? ` data-source-date="${externalSource.date}"` : ""}>${text(tip.quote)}</blockquote>` : audioNote?.chapter.catalogQuote ? `<blockquote class="catalog-audio-quote" cite="${escape(audioFragmentHref(audioNote.audio, { start: audioNote.chapter.quoteStart }))}" data-audio-chapter="${escape(audioNote.chapter.id)}">${text(audioNote.chapter.catalogQuote)}</blockquote>` : ""}${advice.join("\n                  ")}</div>` : ""}
              </article>`;
}

function renderGroup(group, category) {
  if (group.length === 1) return renderProduct(group[0], category);
  const first = group[0];
  if (group.some(product => product.name !== first.name || product.quantityUnit !== "pack")
      || new Set(group.map(packageLabel)).size !== group.length) {
    throw new Error(`Incompatible package group: ${first.variantGroup}`);
  }
  return `
            <div class="catalog-product-family-container">
              <fieldset class="catalog-product-family" data-product-family="${escape(first.variantGroup)}" tabindex="-1">
                <legend class="visually-hidden">${text(first.name)} — фасовка</legend>
                <span class="catalog-product-family__caption" aria-hidden="true">Фасовка</span>${group.map((product, index) => `
                <div class="catalog-product-variant">
                  <input class="visually-hidden" type="radio" name="package-${escape(first.variantGroup)}" id="package-${escape(product.id)}" value="${escape(product.id)}" data-package-choice aria-controls="product-${escape(product.id)}" aria-label="${escape(`${packageLabel(product)} — ${catalogPrice(product.price).split(/\sза\s/u)[0]}`)}"${index === 0 ? " checked" : ""} />
                  <label class="catalog-product-family__option" for="package-${escape(product.id)}"><span>${text(packageLabel(product))}</span></label>${renderProduct(product, category)}
                </div>`).join("")}
              </fieldset>
            </div>`;
}

const products = catalog.map((category) => `
          <section class="catalog-category" id="category-${category.slug}" data-category="${category.slug}" aria-labelledby="category-title-${category.slug}">
            <div class="catalog-category-header">
              <h3 id="category-title-${category.slug}">${text(category.label)}</h3>
              <p class="catalog-category-count">${positionCount(groupCatalogProducts(category.items).length)}</p>
            </div>
            <div class="catalog-product-grid">${groupCatalogProducts(category.items).map(group => renderGroup(group, category)).join("")}
            </div>
          </section>`).join("\n");

const categories = [{ slug: "all", shortLabel: "Весь ассортимент" }, ...catalog];
const filters = categories.map((category) => `
                    <button type="button" data-category="${category.slug}" aria-pressed="${category.slug === "all"}"><span class="control-label">${text(category.shortLabel)}</span></button>`).join("");
const options = categories.map((category) => `
                    <option value="${category.slug}">${text(category.shortLabel)}</option>`).join("");
let result = original.replace(/(data-catalog-count>\s*)[\d\s\u00a0]+позици(?:я|и|й)/, `$1${positionCount(catalogPositionCount(catalog))}`);
for (const [key, content] of Object.entries({ products,
  filters: filters + '\n                    <button type="button" data-category="other" data-legacy-category aria-pressed="false" hidden><span class="control-label">Прежние «Новинки и прочее»</span></button>',
  options: options + '\n                    <option value="other" data-legacy-category hidden>Прежние «Новинки и прочее»</option>',
})) {
  const pattern = new RegExp(`(<!-- catalog-${key}:start -->)[\\s\\S]*?(<!-- catalog-${key}:end -->)`);
  if (!pattern.test(result)) throw new Error(`Missing generated region: ${key}`);
  result = result.replace(pattern, (_, start, end) => `${start}${content}\n                ${end}`);
}
if (process.argv.includes("--check")) {
  if (result !== original) {
    console.error("Статический прайс не совпадает с данными. Выполните pnpm build:catalog.");
    process.exitCode = 1;
  }
} else if (result !== original) {
  writeFileSync(path, result);
}
