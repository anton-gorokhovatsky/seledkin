import { editorialPath, recipeForEntry } from "../scripts/recipe-content.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { linkedPrice } from "./helpers/catalog.mjs";
import { catalog } from "../assets/catalog-data.js";
import { matchesSearch, productSearchText, catalogPrice } from "../assets/catalog-model.js";
import { recipes, recipeOpening, recipeContent, resolveProduct, currentSelections, productRecipeLinks, productCatalogHref } from "../scripts/recipe-content.mjs";
import { entries, renderRecipesPage, renderRecipeHome } from "../scripts/site-content.mjs";

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const findProducts = (query, slug) => catalog.filter(category => category.slug === slug)
  .flatMap(category => category.items.filter(product => matchesSearch(productSearchText(category, product), query))
    .map(product => ({ category, product })));
const normalize = value => value.replace(/<br\s*\/?\s*>/g, "\n").replace(/<[^>]*>/g, "")
  .replace(/&nbsp;|&amp;|&quot;|&#39;/g, entity => ({ "&nbsp;": " ", "&amp;": "&", "&quot;": '"', "&#39;": "'" })[entity])
  .replace(/\+7\s*\(?916\)?\s*675[-‑–]14[-‑–]52/g, "+79166751452")
  .replace(/([0-9])\s*°?([CС])/g, "$1C").replace(/([0-9])\s*р\./g, "$1₽")
  .replace(/₽\./g, "₽")
  .replace(/\s|[-—–‑]/g, "");

test("recipes and advice follow original publication dates across the homepage, directory and neighbors", () => {
  const expected = entries.filter(entry => recipeForEntry(entry.id)).sort((a, b) => b.date.localeCompare(a.date));
  assert.deepEqual(recipes.map(recipe => recipe.id), expected.map(entry => entry.id));
  assert.deepEqual(recipeOpening.map(recipe => recipe.id), [701, 692, 664]);
  const page = renderRecipesPage();
  const visibleIds = [...page.matchAll(/<article[^>]+data-recipe-(?:feature|material)="([^"]+)"[^>]*>/g)]
    .filter(([tag]) => !/\shidden(?:\s|>)/.test(tag)).map(([, id]) => id);
  assert.deepEqual(visibleIds, expected.map(entry => String(entry.id)));
  const home = renderRecipeHome();
  const homeIds = [...new Set([...home.matchAll(/href="recipes\/(\d+)\/"/g)].map(([, id]) => Number(id)))];
  assert.deepEqual(homeIds, expected.slice(0, 4).map(entry => entry.id));
  const latest = recipeForEntry(expected[0].id);
  const feature = home.match(/<article class="recipe-feature"[\s\S]*?<\/article>/)[0];
  assert.ok(normalize(feature).includes(normalize(latest.title)));
  assert.ok(feature.includes(`datetime="${expected[0].date}"`));
  assert.ok(normalize(feature).includes(normalize(latest.excerpt[0])));
  for (const selection of latest.products) {
    assert.ok(normalize(feature).includes(normalize(`${selection.name} в каталоге`)));
    assert.ok(feature.includes(productCatalogHref(selection).replaceAll("&", "&amp;")));
  }
  assert.ok(read("index.html").includes(home), "Published homepage must be regenerated with the same chronology");
  for (const [index, entry] of expected.entries()) {
    const article = read(`recipes/${entry.id}/index.html`);
    for (const [neighbor, relation] of [[expected[index + 1], "prev"], [expected[index - 1], "next"]]) {
      if (neighbor) assert.ok(article.includes(`href="../${neighbor.id}/" rel="${relation}"`));
    }
  }
});

test("recipes have one canonical home, working old addresses and no social contact signature", () => {
  const journal = read("journal/index.html");
  const sitemap = read("sitemap.xml");
  for (const recipe of recipes) {
    const path = `recipes/${recipe.id}/`;
    const page = read(`${path}index.html`);
    const alias = read(`journal/${recipe.id}/index.html`);
    assert.ok(page.includes(`rel="canonical" href="https://ks.fish/${path}"`));
    assert.ok(page.includes('aria-label="Рецепты и советы"><a href="../">Все рецепты и советы</a>'));
    assert.ok(page.includes('href="../../recipes/" aria-current="page"'));
    assert.ok(!journal.includes(`id="journal-entry-${recipe.id}"`));
    assert.ok(sitemap.includes(`https://ks.fish/${path}`));
    assert.ok(!sitemap.includes(`https://ks.fish/journal/${recipe.id}/`));
    assert.ok(alias.includes(`http-equiv="refresh" content="0; url=../../${path}"`));
    assert.ok(alias.includes('name="robots" content="noindex"'));
    assert.ok(alias.includes('location.replace(destination.href)'));
    assert.ok(!alias.includes('<article'));
    const body = page.match(/<div class="ship-log-entry__body">([\s\S]*?)<\/div>/)[1];
    assert.doesNotMatch(body, /Строителей|675[‑-]14[‑-]52|journal-(historical-contacts|source-signature)|Магазин \+ доставка/);
    const source = page.match(/<a class="ship-log-entry__source"[^>]*>[\s\S]*?<\/a>/)[0];
    if (source.includes("t.me")) assert.ok(source.includes('social-icons.svg#telegram'));
  }
  // The contact notice in 574 precedes the recipe; it must not swallow cooking instructions.
  assert.ok(read("recipes/574/index.html").includes("Отварите рис."));
});

test("selected archive texts retain every author word, source date and original full frame", () => {
  const sources = [...JSON.parse(read("tests/fixtures/recipes-channel-2026.json")), ...JSON.parse(read("tests/fixtures/recipes-facebook-2018.json")), ...JSON.parse(read("tests/fixtures/recipes-facebook-2021.json")), ...JSON.parse(read("tests/fixtures/advice-roe-2025.json"))];
  const media = JSON.parse(read("assets/media-variants.json"));
  for (const source of sources) {
    const entry = entries.find(item => item.id === source.id);
    assert.equal(entry.date, source.date);
    // The user explicitly approved removing the abandoned lone hashtag in 73.
    const sourceText = source.id === 73 ? source.text.replace(/\n\s*#\s*$/, "") : source.text;
    assert.equal(normalize(entry.body), normalize(sourceText), `Author text changed: ${entry.id}`);
    if (source.id === 73) assert.ok(!entry.body.includes('class="journal-tags"'), "An abandoned hashtag must not leave an empty tag row");
    assert.ok(entry.alt);
    assert.ok(media.some(item => item.source === entry.image && item.width > 32));
    assert.ok(read(`${editorialPath(entry.id)}index.html`).includes(source.source.replaceAll("&", "&amp;")));
  }
});

test("@prices recipes point to the right product variant and use live catalog prices", () => {
  const page = renderRecipesPage();
  assert.equal(recipes.filter(recipe => recipe.kind === "recipe").length, 18);
  assert.equal(recipes.filter(recipe => recipe.kind === "advice").length, 7);
  for (const recipe of recipes) {
    assert.ok(entries.some(entry => entry.id === recipe.id));
    assert.ok(page.includes(`href="${recipe.id}/"`));
    for (const selection of currentSelections(recipe.products)) {
      const { category, product } = resolveProduct(selection);
      assert.ok(productRecipeLinks(category, product).includes(recipe));
      const url = new URL(productCatalogHref(selection), "https://ks.fish/");
      assert.equal(url.searchParams.get("product"), product.id);
      assert.equal(url.hash, `#product-${product.id}`);
      const story = read(`${editorialPath(recipe.id)}index.html`);
      assert.equal(linkedPrice(story, product.id), catalogPrice(product.price), `Recipe ${recipe.id}: ${product.id}`);
      const context = story.match(/<section class="recipe-current"[\s\S]*?<\/section>/)?.[0];
      assert.ok(context, "A recipe's matching product must have catalog context");
      assert.ok(!context.includes(`href="../../${editorialPath(recipe.id)}"`), "Product context must not loop back to the same recipe");
    }
  }
  const seafood = catalog.find(category => category.slug === "seafood");
  const unpeeled = seafood.items.find(product => product.name === "Креветка патагонская" && !product.description.includes("очищенная"));
  assert.ok(!productRecipeLinks(seafood, unpeeled).some(recipe => recipe.id === 464));
  // The archive's flounder recipe is for another species, not the current fish.
  assert.deepEqual(recipes.find(recipe => recipe.id === 382).products, []);
});

test("published stories omit social hashtag rows and preserve the roe guide's prose", () => {
  for (const entry of entries) {
    const story = read(`${editorialPath(entry.id)}index.html`);
    const body = story.match(/<div class="ship-log-entry__body">([\s\S]*?)<\/div>/)[1];
    assert.doesNotMatch(body, /class="journal-tags"/, `Social tag row in ${entry.id}`);
    assert.doesNotMatch(body.replace(/<[^>]*>/g, ""), /#[\p{L}]/u, `Unusable hashtag in ${entry.id}`);
    if (entry.id === 619) {
      const original = JSON.parse(read("tests/fixtures/advice-roe-2025.json"))[0].text;
      assert.equal(normalize(body), normalize(original.replace(/\n\s*#[^\n]+$/, "")));
    }
  }
});

test("@prices dinner collections and the fresh caviar price share catalog facts", () => {
  const page = renderRecipesPage();
  for (const collection of recipeContent.collections) {
    assert.ok(page.includes(`id="${collection.slug}"`));
    for (const selection of currentSelections(collection.products)) assert.ok(page.includes(catalogPrice(resolveProduct(selection).product.price)));
  }
  const trout = catalog.find(category => category.slug === "caviar").items.find(product => product.name === "Икра форели");
  assert.equal(linkedPrice(read("recipes/619/index.html"), trout.id), catalogPrice(trout.price));
  assert.equal(trout.source, "https://t.me/kapitanseledkin/700");
  assert.ok(read("sitemap.xml").includes("https://ks.fish/recipes/"));
  assert.ok(read(".github/workflows/pages.yml").includes("pnpm run package:site"));
  assert.ok(read("scripts/package-site.mjs").includes('"recipes"'));
});
