import { editorialPath, recipeForEntry } from "../scripts/recipe-content.mjs";
import { homeJournalEntries, mobileHomeEntries, resolveHomeProduct } from "../scripts/site-content.mjs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { catalog } from "../assets/catalog-data.js";
import { positionCount, catalogPositionCount, groupCatalogProducts } from "../assets/catalog-model.js";
import {
  effectiveTheme,
  millisecondsUntilThemeShift,
  normalizeTheme,
  scheduledTheme,
  storeCloseHour,
  storeOpenHour,
  storeTimeZone,
  themeStorageKey,
} from "../assets/theme.js";
import { typographPrice, typographText } from "../assets/typography.js";

// These contracts check wording and structure. Exact nonbreaking characters
// and their browser behavior are covered by the typography tests.
const pageText = async path => (await readFile(new URL(path, import.meta.url), "utf8"))
  .replace(/&nbsp;|[\u00a0\u202f]/g, " ")
  .replace(/&shy;|\u00ad/g, "");
const home = await pageText("../index.html");
const aboutPage = await pageText("../about/index.html");
const journalPage = await pageText("../journal/index.html");
const journalEntries = JSON.parse(await readFile(new URL("../content/journal.json", import.meta.url), "utf8"));
const seaScript = await readFile(new URL("../assets/sea-motion.js", import.meta.url), "utf8");
const catalogPage = await pageText("../catalog/index.html");
const notFoundPage = await pageText("../404.html");
const robots = await readFile(
  new URL("../robots.txt", import.meta.url),
  "utf8",
);
const sitemap = await readFile(
  new URL("../sitemap.xml", import.meta.url),
  "utf8",
);
const accessibility = await readFile(
  new URL("../ACCESSIBILITY.md", import.meta.url),
  "utf8",
);
const projectRules = await readFile(
  new URL("../AGENTS.md", import.meta.url),
  "utf8",
);
const styles = await readFile(
  new URL("../assets/styles.css", import.meta.url),
  "utf8",
);
const siteScript = await readFile(
  new URL("../assets/site.js", import.meta.url),
  "utf8",
);
const themeScript = await readFile(
  new URL("../assets/theme.js", import.meta.url),
  "utf8",
);
const catalogScript = await readFile(
  new URL("../catalog/catalog.js", import.meta.url),
  "utf8",
);
const sourceLogo = await readFile(
  new URL("../assets/logo-redrawn.svg", import.meta.url),
  "utf8",
);
const squidLogo = await readFile(
  new URL("../assets/logo-catch-squid.svg", import.meta.url),
  "utf8",
);
const squidNightLogo = await readFile(
  new URL("../assets/logo-catch-squid-night.svg", import.meta.url),
  "utf8",
);
const favicon16 = await readFile(
  new URL("../assets/favicon-16.png", import.meta.url),
);
const favicon32 = await readFile(
  new URL("../assets/favicon-32.png", import.meta.url),
);
const appleTouchIcon = await readFile(
  new URL("../assets/apple-touch-icon.png", import.meta.url),
);
const faviconProvenance = await readFile(
  new URL("../assets/favicon-salmon.provenance.md", import.meta.url),
  "utf8",
);
const shareCard = await readFile(
  new URL("../assets/share-card-primary.jpg", import.meta.url),
);
const shareCardSource = await readFile(
  new URL("../assets/share-card-source.svg", import.meta.url),
  "utf8",
);
const nightSeaManifest = JSON.parse(
  await readFile(
    new URL("../assets/hero-sea-night.manifest.json", import.meta.url),
    "utf8",
  ),
);
const nightSeaProvenance = await readFile(
  new URL("../assets/hero-sea-night.provenance.md", import.meta.url),
  "utf8",
);

function relativeLuminance(hex) {
  const channels = hex
    .replace("#", "")
    .match(/../g)
    .map((channel) => Number.parseInt(channel, 16) / 255)
    .map((channel) =>
      channel <= 0.04045
        ? channel / 12.92
        : ((channel + 0.055) / 1.055) ** 2.4,
    );

  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrast(foreground, background) {
  const first = relativeLuminance(foreground);
  const second = relativeLuminance(background);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

function jpegDimensions(buffer) {
  for (const marker of [0xc0, 0xc1, 0xc2]) {
    const offset = buffer.indexOf(Buffer.from([0xff, marker]));
    if (offset < 0) continue;
    return {
      width: buffer.readUInt16BE(offset + 7),
      height: buffer.readUInt16BE(offset + 5),
    };
  }

  throw new Error("JPEG size marker not found");
}

function pngDimensions(buffer) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.ok(buffer.subarray(0, 8).equals(signature), "PNG signature not found");
  return {
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
  };
}

const journalStories = (await Promise.all(journalEntries.map(entry => pageText(`../${editorialPath(entry.id)}index.html`)))).join("\n");
test("the site is plain HTML, CSS and JavaScript", () => {
  assert.match(home, /^<!doctype html>/i);
  assert.match(catalogPage, /^<!doctype html>/i);
  assert.doesNotMatch(home + catalogPage + siteScript, /next\/|react-dom|hydrateRoot/i);
  assert.match(home, /assets\/styles\.css/);
  assert.match(catalogPage, /catalog\.js/);
});

test("one drawn harpoon marks every directional transition", () => {
  assert.match(home, /<symbol id="icon-harpoon" viewBox="0 0 32 18">/);
  assert.match(home, /M23 9H8\.5C4\.6 9 2\.5 10\.8 2\.5 13\.2/);
  assert.equal((home.match(/href="#icon-harpoon"/g) ?? []).length, catalog.filter(category => category.showOnHome !== false).length + 6);
  assert.doesNotMatch(home, /M2 8h20M16 2l6 6-6 6/);
  assert.match(
    styles,
    /\.assortment-directory__link:hover \.assortment-directory__label[\s\S]*?text-decoration-color:\s*currentcolor;[\s\S]*?translateX\(0\.35rem\)/,
  );
  assert.doesNotMatch(
    styles,
    /\.assortment-directory__link(?:[^,{]*)?(?:,|\s*\{)[^}]*box-shadow:/s,
  );
  assert.doesNotMatch(styles, /var\(--link\)/);
});

test("home assortment links to its selected categories while the full catalog retains all products", () => {
  const section =
    home.match(/<section\s+class="assortment-overview[\s\S]*?<\/section>/)?.[0] ?? "";

  assert.match(section, /id="assortment"/);
  assert.match(section, /id="assortment-title">Что продаём<\/h2>/);
  assert.ok(section.includes(`${positionCount(catalogPositionCount(catalog))} в полном каталоге`.replaceAll(" ", " ")));
  assert.doesNotMatch(section, />Весь каталог<\/span>/);

  for (const { slug, label, items } of catalog.filter(category => category.showOnHome !== false)) {
    assert.ok(section.includes(`href="catalog/#category-${slug}"`));
    assert.ok(section.includes(`>${typographText(label)}</span>`.replaceAll(" ", " ")));
    assert.ok(section.includes(`class="assortment-directory__meta">${positionCount(groupCatalogProducts(items).length)}<svg `.replaceAll(" ", " ")));
  }

  assert.equal((section.match(/catalog\/#category-/g) ?? []).length, catalog.filter(category => category.showOnHome !== false).length);
  assert.equal((section.match(/class="assortment-directory__link"/g) ?? []).length, catalog.filter(category => category.showOnHome !== false).length);
  assert.doesNotMatch(section, /category-accessories|assortment-tweezers/);
  assert.ok(catalogPage.includes('id="product-other-027"'));
  assert.doesNotMatch(section, /WhatsApp|Телеграм|opening-gallery|caviar-title/);
  assert.match(
    styles,
    /\.assortment-directory__list\s*\{[^}]*grid-template-columns:\s*1fr;/s,
  );
});

test("the about story introduces its owner before three principles and keeps every full photograph", () => {
  const main = aboutPage.match(/<main\b[\s\S]*?<\/main>/)?.[0] ?? "";
  const introduction = main.indexOf('id="about"');
  const founder = main.indexOf('class="founder-source"');
  const reasons = main.indexOf('class="about-overview__reasons source-section"');
  const closing = main.indexOf('class="about-closing source-section"');
  assert.ok(introduction >= 0 && introduction < founder && founder < reasons && reasons < closing);
  for (const text of ["Ещё одно место в Москве, где продаётся хорошая рыба", "Почему о нас говорят?", "Во-первых, это качество", "Во-вторых, ассортимент", "третья фирменная фишка"]) {
    assert.ok(main.includes(text));
  }
  assert.equal((main.match(/class="about-overview__reason"/g) ?? []).length, 3);
  assert.equal((main.match(/<article class="about-overview__chapter/g) ?? []).length, 3);
  assert.equal((main.match(/<h3>/g) ?? []).length, 3);
  assert.doesNotMatch(main, /\bdata-about-story|aria-roledescription="карусель"|about-overview__story-control/);
  assert.doesNotMatch(siteScript, /aboutStor(?:y|ies)/);
  for (const asset of ["flounder.jpg", "oleg-gugunava.jpg", "gallery-small-1.jpg", "about-small-1.jpg", "cutting-tuna.jpg", "quote-pan.jpg"]) {
    assert.ok(main.includes(`data-source-image="../assets/${asset}"`));
  }
  assert.doesNotMatch(styles, /\.about-overview__(?:opening|chapter)-media(?: img)?\s*\{[^}]*object-fit:/s);
});

test("home exposes the core customer jobs", () => {
  for (const id of ["assortment", "about", "delivery", "contacts"]) {
    assert.match(home, new RegExp(`id="${id}"`));
  }

  assert.match(home, /Продукты и цены/);
  assert.match(home, /Заказать в Телеграме/);
  const hero = home.match(/<section class="source-hero"[\s\S]*?<\/section>/)?.[0] ?? "";
  assert.match(hero, /href="catalog\/"/);
  assert.match(hero, /href="journal\/"/);
  const mobileFeatured = mobileHomeEntries[0];
  const { product } = resolveHomeProduct(mobileFeatured);
  const orderLabel = hero.match(/<span class="afisha__order-label">([^<]+)<\/span>/)?.[1];
  assert.equal(orderLabel, typographText(`Заказать ${mobileFeatured.heroOrderName}`).replace(/\s/gu, " "));
  const featuredHref = hero.match(/<a class="afisha__frame" href="([^"]+)"/)?.[1];
  assert.ok(featuredHref, "The featured photograph links to its product");
  const featuredUrl = new URL(featuredHref.replaceAll("&amp;", "&"), "https://ks.fish/");
  assert.equal(featuredUrl.pathname, "/catalog/");
  assert.equal(featuredUrl.searchParams.get("product"), product.id);
  assert.equal(featuredUrl.hash, `#product-${product.id}`);
  assert.match(home, /id="delivery-order"[^>]*aria-label="Способы заказа"/);
  assert.match(hero, /class="[^"]*source-hero__proof/);
  const latest = homeJournalEntries[0];
  assert.ok(hero.includes(`href="journal/${latest.id}/"`));
  assert.ok(hero.includes(`data-source-image="assets/${latest.image}"`));
  assert.ok(hero.includes(`datetime="${latest.date}"`));
  assert.ok(hero.includes(latest.title.replace(/\s/gu, " ")));
  assert.doesNotMatch(hero, /src="assets\/about-main\.jpg"/);
  assert.doesNotMatch(hero, /Из ассортимента лавки/);
  assert.match(home, /метро «Вавиловская»/);
  const contacts =
    home.match(/<section class="contacts-source"[\s\S]*?<\/section>/)?.[0] ?? "";
  assert.match(contacts.replace(/<[^>]+>/g, ""), /Метро «Вавиловская»\. Можно также дойти от метро «Университет»\./);
  assert.match(contacts, /Ежедневно с 11:00 до 20:00/);
  assert.doesNotMatch(home + styles, /source-hero__down/);
});

test("the hero uses a manual, accessible journal stack without autoplay", () => {
  const hero = home.match(/<section class="source-hero"[\s\S]*?<\/section>/)?.[0] ?? "";

  assert.match(hero, /data-hero-journal/);
  assert.match(hero, /aria-roledescription="карусель"/);
  assert.match(hero, /aria-describedby="hero-journal-instructions"/);
  assert.match(
    hero,
    /Переключайте записи кнопками или клавишами со стрелками влево и вправо\./,
  );
  assert.equal((hero.match(/data-hero-journal-card/g) ?? []).length, 5);
  for (const { id } of homeJournalEntries) {
    assert.match(hero, new RegExp("href=\"journal/" + id + "/\""));
    assert.match(hero, new RegExp("assets/journal-" + id + "\\.jpg"));
  }
  assert.doesNotMatch(hero, /https:\/\/t\.me\/kapitanseledkin\/68[0-4]/);

  assert.match(hero, /data-hero-journal-previous/);
  assert.match(hero, /data-hero-journal-next/);
  assert.match(hero, /data-hero-journal-all/);
  assert.match(hero, /href="journal\/"/);
  assert.match(hero, />Журнал<\/span>/);
  const archiveLink = hero.match(/<a\s+class="source-hero__journal-control source-hero__journal-control--all"[^>]*>/)?.[0] ?? "";
  assert.match(archiveLink, /href="journal\/"/);
  assert.doesNotMatch(archiveLink, /hidden|tabindex="-1"/);
  assert.equal((hero.match(/class="source-hero__journal-control"/g) ?? []).length, 2);
  assert.match(hero, /aria-live="polite"/);
  assert.match(styles, /\.source-hero__journal-stack\s*\{[\s\S]*?touch-action:\s*pan-y;/);
  assert.match(styles, /\.source-hero__journal-card\[aria-hidden="true"\] figcaption/);
  assert.doesNotMatch(styles, /\.source-hero__journal-card\[aria-hidden="true"\] figure/);
  assert.match(
    styles,
    /\.source-hero__journal-card\[data-stack-position="1"\][\s\S]*?rotate\(1\.2deg\)/,
  );
  assert.match(
    styles,
    /\.source-hero__journal-card\[data-stack-position="1"\][\s\S]*?opacity:\s*1;/,
  );
  assert.match(
    styles,
    /\.source-hero__journal-card\[data-stack-position="2"\][\s\S]*?opacity:\s*1;/,
  );
  assert.match(
    styles,
    /\.source-hero__journal-card\[data-stack-position="3"\],[\s\S]*?data-stack-position="4"\][\s\S]*?opacity:\s*0;/,
  );
  assert.doesNotMatch(
    styles,
    /\.source-hero__journal-card\[data-stack-position="[12]"\][^}]*translate\([^,]+,[^)]+\)/s,
  );
  assert.doesNotMatch(styles, /data-stack-position\^="-"/);
  assert.match(styles, /\.source-hero\s*\{[\s\S]*?height:\s*100svh;/);
  assert.match(
    styles,
    /\.source-hero__copy\s*\{[^}]*min-height:\s*0;/s,
  );
  assert.match(
    styles,
    /@media \(max-width: 61\.1875rem\)[\s\S]*?\.source-hero\s*\{[^}]*background-position:\s*56% bottom;[^}]*background-size:\s*auto 145%;/,
  );
  assert.match(
    styles,
    /\.source-hero__copy\s*\{[^}]*padding:\s*0;/s,
  );
  assert.match(
    styles,
    /\.source-hero__mobile-brand\s*\{[^}]*position:\s*relative;[^}]*width:\s*clamp\(11rem, 62vw, 14rem\);/s,
  );
  assert.match(
    styles,
    /\.source-hero__copy > p\s*\{[^}]*font-family:\s*var\(--serif\);[^}]*font-size:\s*clamp\(1\.5rem, 6\.3vw, 1\.85rem\);/s,
  );
  assert.match(
    styles,
    /\.source-hero__journal-status\s*\{[^}]*font-family:\s*var\(--sans\);[^}]*font-size:\s*var\(--text-meta\);/s,
  );
  assert.match(
    styles,
    /\.source-hero__actions \.source-button--hero-secondary\s*\{[^}]*display:\s*inline-flex;/s,
  );
  assert.match(
    styles,
    /\.source-hero__journal\s*\{[^}]*min-height:\s*100svh;/s,
  );
  assert.match(
    styles,
    /@media \(max-width: 61\.1875rem\)[\s\S]*?\.source-hero__journal-stack\s*\{[^}]*width:\s*100%;[^}]*min-width:\s*0;[^}]*margin-inline:\s*auto;[^}]*padding:\s*0 12px 12px 0;/,
  );
  assert.match(
    styles,
    /\.source-hero__journal\[data-ready\] \.source-hero__journal-controls\s*\{[^}]*grid-template-columns:\s*minmax\(min-content, 1fr\) auto minmax\(min-content, 1fr\);/s,
  );
  assert.doesNotMatch(
    styles,
    /\.js \.source-hero__journal-controls\s*\{[^}]*grid-template-columns:\s*(?:2\.75rem|44px)/s,
  );
  assert.doesNotMatch(styles, /journal-all-label--short/);
  assert.doesNotMatch(
    styles,
    /\.source-hero__journal-stack\s*\{[^}]*width:\s*min\(74vw, 18rem\);/,
  );
  const heroFigure =
    styles.match(/\.source-hero__proof figure\s*\{([^}]*)\}/s)?.[1] ?? "";
  const heroCaption =
    styles.match(/\.source-hero__proof figcaption\s*\{([^}]*)\}/s)?.[1] ?? "";
  const heroControl =
    styles.match(/\.source-hero__journal-control\s*\{([^}]*)\}/s)?.[1] ?? "";
  assert.doesNotMatch(heroFigure, /background|backdrop-filter|box-shadow/);
  assert.doesNotMatch(
    heroCaption,
    /background|backdrop-filter|box-shadow|border:|position:\s*absolute/,
  );
  assert.match(
    styles,
    /\.source-hero__proof img\s*\{[^}]*aspect-ratio:\s*647\s*\/\s*800;[^}]*object-fit:\s*contain;/s,
  );
  const heroImage =
    styles.match(/\.source-hero__proof img\s*\{([^}]*)\}/s)?.[1] ?? "";
  assert.doesNotMatch(heroImage, /border|box-shadow|filter|outline/);
  assert.doesNotMatch(
    styles,
    /\.source-hero__journal-card(?:\:focus-visible|\[data-stack-position="0"\]\:hover) img\s*\{[^}]*box-shadow:/s,
  );
  assert.match(
    styles,
    /\.source-hero__journal-card\[data-stack-position="0"\]:hover img\s*\{[^}]*transform:\s*translateY\(-0\.12rem\);/s,
  );
  assert.match(
    styles,
    /\.source-hero__journal-card:focus-visible strong\s*\{[^}]*text-decoration-color:\s*currentcolor;/s,
  );
  assert.match(heroControl, /background:\s*var\(--jelly-glass-surface\)/);
  assert.doesNotMatch(
    styles,
    /\.source-hero__journal-control\[aria-disabled="true"\]\s*\{[^}]*opacity:/s,
  );
  assert.match(
    styles,
    /\.source-hero__journal-control\[aria-disabled="true"\] svg,\s*\.source-hero__journal-control:disabled svg\s*\{[^}]*opacity:\s*0\.38;/s,
  );
  assert.doesNotMatch(hero, /Запись №|source-hero__proof-link|>Перейти к записи в журнале</);
  assert.match(siteScript, /heroJournalNext\.hidden = !hasNext/);
  assert.match(siteScript, /heroJournalAll\.hidden = hasNext/);
  assert.match(hero, /aria-disabled="true"\s+disabled\s+hidden\s+data-hero-journal-previous/);
  assert.match(siteScript, /heroJournalPrevious\.disabled = !hasPrevious/);
  assert.match(siteScript, /heroJournalNext\.disabled = !hasNext/);
  assert.match(
    styles,
    /\.source-hero__journal-control:not\(\[aria-disabled="true"\]\):not\(:disabled\):active\s*\{[^}]*background:\s*var\(--jelly-glass-surface-strong\);[^}]*transform:\s*translateY\(0\.04rem\) scale\(0\.96\);/s,
  );

  assert.match(siteScript, /heroJournalCounter\.textContent = position/);
  assert.match(
    siteScript,
    /\(index - currentIndex \+ heroJournalCards\.length\) % heroJournalCards\.length/,
  );
  assert.match(siteScript, /position \+\s*" выбранных"/);
  assert.doesNotMatch(siteScript, /Дальше — журнал/);
  assert.match(siteScript, /event\.key === "ArrowLeft"/);
  assert.match(siteScript, /event\.key === "ArrowRight"/);
  assert.match(
    siteScript,
    /heroJournalCards\[currentIndex\]\.focus\(\{ preventScroll: true \}\)/,
  );
  assert.match(siteScript, /Math\.abs\(deltaX\) < 48/);
  assert.match(siteScript, /card\.inert = !active/);
  assert.match(siteScript, /target\.scrollIntoView\(\{/);
  assert.match(
    siteScript,
    /behavior:\s*reducedMotion\.matches \? "auto" : "smooth"/,
  );
  assert.match(siteScript, /target\.focus\(\{ preventScroll: true \}\)/);
  assert.doesNotMatch(siteScript, /setInterval\s*\(/);
});

test("the header floats lightly over the source video and leaves service details to the menu", () => {
  for (const page of [home, catalogPage]) {
    assert.match(page, /class="source-header__bar"/);
    assert.doesNotMatch(page, /source-header__note/);
    assert.doesNotMatch(
      page,
      /source-header__top|source-header__address|source-header__action|source-navigation|theme-toggle--header/,
    );
  }

  assert.match(home, /class="source-header source-header--over-media"/);
  assert.match(
    styles,
    /\.source-header\s*\{[\s\S]*?min-height:\s*var\(--masthead-panel-height\);/,
  );
  assert.match(styles, /\.source-header__bar\s*\{[\s\S]*?width:\s*100%;/);
  assert.match(
    styles,
    /\.source-header__bar\s*\{[\s\S]*?padding:\s*var\(--masthead-top-inset\) var\(--content-edge\) 1rem;/,
  );
  assert.match(styles, /\.source-brand\s*\{[\s\S]*?width:\s*var\(--brand-width-desktop\);/);
  assert.match(
    styles,
    /\.site-menu__brand\s*\{[\s\S]*?width:\s*var\(--brand-width-desktop\);/,
  );
  assert.match(styles, /\.source-header--over-media\s*\{[\s\S]*?position:\s*absolute;/);
  assert.match(styles, /\.source-header\s*\{[\s\S]*?background:\s*transparent;/);
  assert.doesNotMatch(
    styles,
    /\.source-header__top|\.source-header__address|\.source-header__action|\.source-navigation|\.theme-toggle--header/,
  );
});

test("the home brand marks the current page without linking to itself", () => {
  const homeHeader =
    home.match(/<header class="source-header[\s\S]*?<\/header>/)?.[0] ?? "";
  const homeMenuMasthead =
    home.match(/<header class="site-menu__masthead">[\s\S]*?<\/header>/)?.[0] ?? "";
  const catalogHeader =
    catalogPage.match(/<header class="source-header[\s\S]*?<\/header>/)?.[0] ?? "";

  assert.doesNotMatch(homeHeader, /<a class="source-brand"/);
  assert.doesNotMatch(homeMenuMasthead, /<a class="site-menu__brand"/);
  assert.match(catalogHeader, /<a class="source-brand brand-jelly brand-jelly--page" href="\.\.\/"/);
  assert.match(styles, /\.source-brand\s*\{[^}]*pointer-events:\s*none;/s);
  assert.match(styles, /a\.source-brand\s*\{[^}]*pointer-events:\s*auto;/s);
  assert.match(styles, /\.site-menu__brand\s*\{[^}]*pointer-events:\s*none;/s);
  assert.match(styles, /a\.site-menu__brand\s*\{[^}]*pointer-events:\s*auto;/s);
  assert.doesNotMatch(styles, /(?:^|[,\n])\s*\.source-brand:hover img/m);
  assert.doesNotMatch(styles, /(?:^|[,\n])\s*\.site-menu__brand:hover img/m);
});

test("every page uses the exact photo-derived Salmon favicon set", () => {
  for (const [page, prefix] of [
    [home, "assets/"],
    [notFoundPage, "assets/"],
    [catalogPage, "../assets/"],
  ]) {
    assert.match(
      page,
      new RegExp(
        `rel="icon" href="${prefix.replaceAll("/", "\\/")}favicon-32\\.png" sizes="32x32" type="image\\/png"`,
      ),
    );
    assert.match(
      page,
      new RegExp(
        `rel="icon" href="${prefix.replaceAll("/", "\\/")}favicon-16\\.png" sizes="16x16" type="image\\/png"`,
      ),
    );
    assert.match(
      page,
      new RegExp(
        `rel="apple-touch-icon" href="${prefix.replaceAll("/", "\\/")}apple-touch-icon\\.png"`,
      ),
    );
    assert.doesNotMatch(page, /rel="icon"[^>]+(?:favicon\.svg|logo-redrawn\.svg)/);
  }

  assert.deepEqual(pngDimensions(favicon16), { width: 16, height: 16 });
  assert.deepEqual(pngDimensions(favicon32), { width: 32, height: 32 });
  assert.deepEqual(pngDimensions(appleTouchIcon), { width: 180, height: 180 });
  for (const [binary, expected] of [
    [favicon16, "adf0aae072ef5208fbcdd5d9ab21d5127eeebb382e4befb276056874c13a52a0"],
    [favicon32, "b04ec2c50ca544eb61334f77029fea4545b28270ab83d59ad5778b7e9761469b"],
    [appleTouchIcon, "a466b28ec877a2260eaae6dc61d565f13d609d1c1fb781b675147f95130e9433"],
  ]) {
    assert.equal(createHash("sha256").update(binary).digest("hex"), expected);
  }
  assert.match(faviconProvenance, /assets\/salmon-cat\.jpg/);
  assert.match(faviconProvenance, /crop=1440:1440:80:0/);
  assert.match(faviconProvenance, /без генеративной дорисовки/);
});

test("home prioritizes shopping before its editorial story and keeps local imagery", () => {
  const sequence = [
    "source-header",
    "source-hero",
    "assortment-overview",
    "price-preview",
    "about-preview",
    "watch-catch",
    "delivery-source",
    "contacts-source",
    "journal-preview",
    "source-footer",
  ];

  let cursor = -1;
  for (const marker of sequence) {
    const next = home.indexOf(marker, cursor + 1);
    assert.ok(next > cursor, `Секция ${marker} должна идти в сценарном порядке`);
    cursor = next;
  }

  for (const asset of [
    "hero-sea-poster.webp",
    "hero-sea-web.mp4",
    "journal-681.jpg",
    "journal-679.jpg",
    "journal-687.jpg",
    "assortment-sesame-oil-2023.jpg",
    "fish-pattern.svg",
    "flounder.jpg",
    "gallery-small-1.jpg",
    "about-small-1.jpg",
    "cutting-tuna.jpg",
    "quote-pan.jpg",
    "oleg-gugunava.jpg",
    "delivery-basket.jpg",
  ]) {
    if (asset === "fish-pattern.svg") {
      assert.match(styles, /fish-pattern\.svg/);
    } else {
      assert.match(home + aboutPage, new RegExp(`assets/${asset.replace(".", "\\.")}`));
    }
  }


  assert.doesNotMatch(home, /Feed not found|уточняйте цены|Друзья!/i);
  assert.doesNotMatch(home + catalogPage + styles, /tildacdn\.com/i);
  assert.doesNotMatch(home + catalogPage + styles, /fish-divider\.png/i);
  assert.match(home, /<video[\s\S]*?class="source-hero__video"/);
  assert.match(home, /data-poster-light="assets\/hero-sea-poster\.webp"/);
  assert.match(home, /<source[\s\S]*?data-src-light="assets\/hero-sea-web\.mp4"[\s\S]*?type="video\/mp4"/);
  assert.match(styles, /--hero-sea-static-image:\s*url\("hero-sea-poster\.webp"\)/);
  assert.match(styles, /--hero-sea-static-image:\s*url\("hero-sea-night-poster\.webp"\)/);
  assert.match(
    styles,
    /\.source-hero\s*\{[^}]*background:\s*var\(--hero-sea-static-image\) 56% center \/ cover no-repeat,/s,
  );
  assert.doesNotMatch(styles, /url\("hero-ocean\.jpg"\)/);
  assert.doesNotMatch(home, /youtube-nocookie\.com/);
  assert.match(home, /data-hero-video/);
  assert.match(siteScript, /prefers-reduced-motion: reduce/);
  assert.match(seaScript, /video\.pause\(\)/);
  assert.match(seaScript, /video\.currentTime = 0/);
  assert.match(styles, /object-fit:\s*cover/);
  assert.match(styles, /fish-pattern\.svg/);
  assert.match(styles, /"Iowan Old Style"/);
});

test("the photo essay closes with Oleg's principle, a complete dish photograph and the catalog", () => {
  const founder =
    aboutPage.match(/<section class="about-closing source-section"[\s\S]*?<\/section>/)?.[0] ?? "";

  assert.match(founder, /class="founder-source__principle"/);
  assert.match(founder, /href="\.\.\/catalog\/"/);
  assert.match(founder, /вкус блюда определяется не только навыками повара/);
  assert.match(founder, /data-source-image="\.\.\/assets\/quote-pan\.jpg"/);
  assert.doesNotMatch(home, /class="full-photo"|class="source-quote"/);
  assert.doesNotMatch(styles, /\.full-photo|\.source-quote/);
  assert.match(
    styles,
    /\.founder-source__principle\s*\{[^}]*font-family:\s*var\(--serif\);[^}]*font-style:\s*italic;/s,
  );
});

test("the typographic scale protects reading and interface text", () => {
  for (const token of [
    "--text-reading: 1.125rem",
    "--text-body: 1.0625rem",
    "--text-catalog: 1rem",
    "--text-interface: 0.875rem",
    "--text-meta: 0.8125rem",
  ]) {
    assert.ok(styles.includes(token), `Нет обязательного токена ${token}`);
  }

  const escapeSelector = (selector) =>
    selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  for (const [selector, token] of [
    ["body", "--text-body"],
    [".source-copy p", "--text-reading"],
    [".about-overview__reason p", "--text-reading"],
    [".founder-source__copy p", "--text-reading"],
    [".ship-log-entry__body", "--text-body"],
    [".contacts-source__details p", "--text-body"],
    [".source-button", "--text-interface"],
    [".catalog-product p", "--text-interface"],
  ]) {
    const rule =
      styles.match(
        new RegExp(`${escapeSelector(selector)}\\s*\\{([^}]*)\\}`, "s"),
      )?.[1] ?? "";
    assert.match(rule, new RegExp(`font-size:\\s*var\\(${token}\\)`));
  }

  assert.doesNotMatch(
    styles,
    /font-size:\s*0\.(?:[0-7]\d*|8[0-6]?)rem/,
    "Не возвращать локальные кегли меньше интерфейсного шага",
  );
  assert.doesNotMatch(
    styles,
    /@media \(max-width: 34rem\)[\s\S]*?\n\s+body\s*\{/,
    "На мобильном основной кегль не должен уменьшаться",
  );
});

test("the Ship's Log is a manual, attributed selection of the latest posts", () => {
  assert.match(journalPage, /id="journal"/);
  assert.match(journalPage.replaceAll("\u00ad", ""), /<h1 class="page-intro__title" id="journal-title">Судовой <em>журнал<\/em><\/h1>/);
  assert.equal((journalPage.match(/class="journal-index-entry(?:\s|")/g) ?? []).length, journalEntries.filter(entry => !recipeForEntry(entry.id)).length);
  for (const { id } of journalEntries.filter(entry => !recipeForEntry(entry.id))) {
    const card = journalPage.match(new RegExp(`<article\\b[^>]*\\sid="journal-entry-${id}"[^>]*>`))?.[0];
    assert.ok(card, `Missing journal entry ${id}`);
    assert.match(card, /\stabindex="-1"(?=\s|>)/);
  }
  assert.match(journalPage, /https:\/\/t\.me\/kapitanseledkin"/);

  let cursor = -1;
  for (const { id } of journalEntries.filter(entry => !recipeForEntry(entry.id))) {
    const next = journalPage.indexOf(`href="${id}/"`, cursor + 1);
    assert.ok(next > cursor, `Запись ${id} должна идти в обратной хронологии`);
    assert.match(journalPage, new RegExp(`assets/journal-${id}\\.jpg`));
    cursor = next;
  }

  for (const excerpt of [
    "Икряная камбала холодного копчения уже в Селёдкине!",
    "У нас новинка! Филе сельди холодного копчения",
    "Имеется ль у вас копченая селёдка?",
    "У нас новый завоз царского малосольного тугунка",
    "Первая икра дикого кижуча сезона 2026",
    "Нежнейшая малосольная черноморская барабуля",
  ]) {
    assert.ok(journalStories.includes(excerpt), `Не сохранена авторская формулировка: ${excerpt}`);
  }
  assert.doesNotMatch(journalPage, /telegram-widget|tgme_widget|Feed not found/i);
});

test("the recipe preview gives full photographs and direct access to complete author stories", () => {
  const section = home.match(/<section\s+class="watch-catch source-section"[\s\S]*?<\/section>/)?.[0] ?? "";
  assert.match(section, /<h2 id="watch-catch-title">Рецепты и советы Олега<\/h2>/);
  assert.doesNotMatch(section, /Рецепт Олега/);
  assert.equal((section.match(/class="recipe-feature"/g) ?? []).length, 1);
  assert.equal((section.match(/class="watch-catch__item"/g) ?? []).length, 3);
  const photoIds = [...section.matchAll(/data-source-image="assets\/journal-(\d+)\.jpg"/g)].map(([, id]) => id);
  assert.equal(photoIds.length, 4);
  assert.match(section, /href="recipes\/"/);
  assert.doesNotMatch(section, /watch-catch-(?:herring|shrimp|squid|octopus)\.svg/);
  for (const id of photoIds) assert.ok(section.includes(`href="recipes/${id}/"`));
  // Social-source links were removed from the catalog by the user's decision;
  // on-site advice/recipe routes are protected by catalog-guidance.test.mjs.
  for (const id of [506, 610]) assert.ok(!catalogPage.includes(`href="https://t.me/kapitanseledkin/${id}"`));
});

test("the wide shell and linear Ship's Log avoid narrow nested cards", () => {
  assert.match(styles, /--shell:\s*84rem/);

  const gridRule =
    styles.match(/\.ship-log__grid\s*\{([^}]*)\}/s)?.[1] ?? "";
  assert.match(gridRule, /grid-template-columns:\s*1fr/);
  assert.doesNotMatch(gridRule, /repeat\(2/);

  const entryRule =
    styles.match(/\.ship-log-entry\s*\{([^}]*)\}/s)?.[1] ?? "";
  assert.match(
    entryRule,
    /grid-template-columns:\s*clamp\(10rem, 14vw, 12\.5rem\) minmax\(0, 1fr\)/,
  );
  assert.match(entryRule, /padding-block:\s*clamp\(2\.25rem, 3\.5vw, 3\.5rem\)/);
  assert.match(
    styles,
    /\.ship-log-entry--columns \.ship-log-entry__body\s*\{[^}]*columns:\s*2 18rem/,
  );
  assert.match(
    styles,
    /@media \(max-width: 61\.1875rem\)[\s\S]*?\.ship-log-entry--columns \.ship-log-entry__body\s*\{[^}]*columns:\s*auto/,
  );
  assert.match(styles, /\.ship-log-entry__dialogue\s*\{[^}]*border-left:\s*1px solid var\(--brass\)/);
});

test("the page and fullscreen menu share one stable outer content axis", () => {
  assert.match(styles, /--page-inset:\s*2\.5rem/);
  assert.match(styles, /--page-outer:\s*5rem/);
  assert.match(
    styles,
    /--content-edge:\s*max\(var\(--page-inset\), calc\(\(100vw - var\(--shell\)\) \/ 2\)\)/,
  );
  assert.match(
    styles,
    /\.source-shell\s*\{[\s\S]*?width:\s*min\(calc\(100% - var\(--page-outer\)\), var\(--shell\)\)/,
  );
  assert.match(
    styles,
    /@media \(max-width: 61\.1875rem\)[\s\S]*?\.source-hero__content\s*\{[^}]*width:\s*min\(calc\(100% - var\(--page-outer\)\), 26rem\);[^}]*margin-inline:\s*auto;/,
  );
  assert.match(
    styles,
    /\.site-menu__routes\s*\{[\s\S]*?padding:[\s\S]*?var\(--content-edge\);/,
  );
  assert.match(
    aboutPage,
    /class="about-overview source-section page-intro"[\s\S]*?<div class="source-shell">/,
  );
  assert.match(
    styles,
    /\.contacts-source\s*\{[\s\S]*?width:\s*min\(calc\(100% - var\(--page-outer\)\), var\(--shell\)\);[\s\S]*?margin-inline:\s*auto;/,
  );
});

test("the always-active map stays accessible without a separate activation button", () => {
  for (const required of [
    'class="contacts-source__map" data-map',
    'id="store-map-frame"',
  ]) {
    assert.ok(home.includes(required), `Карта не содержит ${required}`);
  }

  const sectionRule =
    styles.match(/\.contacts-source\s*\{([^}]*)\}/s)?.[1] ?? "";
  assert.match(sectionRule, /grid-template-columns:\s*1fr/);
  assert.match(sectionRule, /grid-template-rows:\s*auto clamp\(22rem, 46svh, 30rem\)/);
  assert.match(sectionRule, /margin-bottom:\s*clamp\(4rem, 7vw, 7rem\)/);
  const mapSource = home.match(/<iframe\b[^>]*src="([^"]+)"/)?.[1];
  assert.equal(mapSource, "assets/store-map.html");
  assert.doesNotMatch(home, /(?:src|data-src)="https:\/\/[^\"]*yandex[^\"]*map-widget/);
  const contactCard =
    home.match(/<address class="contacts-source__card">([\s\S]*?)<\/address>/)?.[1] ?? "";
  assert.match(contactCard, /class="contacts-source__details"/);
  assert.match(contactCard, /href="https:\/\/yandex\.ru\/maps\/org\/1784904240\/"/);
  assert.doesNotMatch(contactCard, /<strong>|href="tel:/);
  assert.doesNotMatch(contactCard, /Телефон:|Адрес лавки:|Время работы:/);
  const mapRule =
    styles.match(/\.contacts-source__map\s*\{([^}]*)\}/s)?.[1] ?? "";
  assert.match(mapRule, /min-height:\s*0/);
  assert.match(mapRule, /overflow:\s*hidden/);
  assert.match(mapRule, /grid-column:\s*1/);
  assert.match(mapRule, /grid-row:\s*2/);

  const frameRule =
    styles.match(/\.contacts-source__map iframe\s*\{([^}]*)\}/s)?.[1] ?? "";
  assert.doesNotMatch(frameRule, /pointer-events:\s*none/);
  const iframe = home.match(/<iframe\b[^>]*id="store-map-frame"[^>]*>/s)?.[0] ?? "";
  assert.doesNotMatch(iframe, /aria-hidden="true"|tabindex="-1"/);
  assert.doesNotMatch(home, /data-map-toggle/);
  assert.match(siteScript, /seledkin:map-escape/);
  assert.match(siteScript, /mapRoute\?\.focus\(\)/);

});

test("the footer ends both customer journeys with a useful, human invitation", () => {
  for (const page of [home, catalogPage]) {
    assert.match(page, /<footer class="source-footer" aria-labelledby="[^"]+">/);
    assert.match(page, /Лосось на вахте — заходите в лавку/);
    assert.doesNotMatch(page, /<dl class="source-footer__facts">/);
    assert.match(page, /<div class="source-footer__visit">/);
    assert.match(page, /Каждый день с 11:00 до 20:00/);
    const footerMarkup =
      page.match(/<footer class="source-footer"[\s\S]*?<\/footer>/)?.[0] ?? "";
    assert.doesNotMatch(footerMarkup, /Ежедневно с 11:00 до 20:00/);
    assert.match(footerMarkup.replace(/<[^>]+>/g, ""), /Метро «Вавиловская»\. Можно также дойти от метро «Университет»\./);
    assert.match(page, /class="source-footer__portrait"/);
    assert.match(page, /salmon-cat\.jpg/);
    for (const label of ["Телеграм-канал", "YouTube", "SoundCloud"]) {
      assert.ok(page.includes("<span>" + label + "</span>"), "В подвале нет подписи " + label);
    }
    assert.match(
      page,
      /<ag-signature class="source-footer__credit" role-label="Дизайн и разработка" theme="dark" controls="external" href="(https:\/\/gorokhovatsky\.tech\/\?point=ks-fish)">\s*<a href="\1" rel="author">Антон Гороховатский — Дизайн и разработка<\/a>/,
    );
    const channels =
      page.match(/<nav class="source-footer__channels"[\s\S]*?<\/nav>/)?.[0] ?? "";
    assert.doesNotMatch(channels, /WhatsApp|social-icons\.svg#whatsapp/);
    const footerActions =
      page.match(/<div class="source-footer__actions"[^>]*>([\s\S]*?)<\/div>/)?.[1] ?? "";
    for (const label of ["Позвонить", "Заказать в Телеграме", "Заказать в WhatsApp"]) {
      assert.match(footerActions, new RegExp(label));
    }
    assert.equal((footerActions.match(/class="source-button /g) ?? []).length, 3);
    assert.equal((footerActions.match(/source-button--footer-contact/g) ?? []).length, 3);
    assert.doesNotMatch(
      footerActions,
      /source-button--footer-(?:primary|secondary)/,
    );
    assert.match(footerActions, /href="tel:\+79166751452"/);
    assert.match(footerActions, /href="https:\/\/t\.me\/\+79166751452"/);
    assert.match(footerActions, /href="https:\/\/wa\.me\/79166751452"/);
    const footerVisit =
      page.match(/<div class="source-footer__visit">([\s\S]*?)<\/div>/)?.[1] ?? "";
    assert.doesNotMatch(footerVisit, /tel:|\+7\s*916\s*675/);
    assert.doesNotMatch(footerMarkup, /<dt>|<dd>/);
    assert.ok(footerMarkup.indexOf('class="source-footer__legal"') < footerMarkup.indexOf('class="source-footer__credit"'),
      "Shop identity precedes the secondary design credit");
  }

  const catRule =
    styles.match(/\.source-footer__portrait\s+img\s*\{([^}]*)\}/s)?.[1] ?? "";
  assert.match(catRule, /height:\s*auto/);
  assert.doesNotMatch(catRule, /object-fit:\s*cover/);
  assert.doesNotMatch(home + catalogPage + siteScript + styles, /floating-chat|floatingChat/);

  const footerBaseRule =
    styles.match(/\.source-footer__base\s*\{([^}]*)\}/s)?.[1] ?? "";
  const footerContentRule =
    styles.match(/\.source-footer__content\s*\{([^}]*)\}/s)?.[1] ?? "";
  const footerPostscriptRule =
    styles.match(/\.source-footer__postscript\s*\{([^}]*)\}/s)?.[1] ?? "";
  assert.match(
    footerContentRule,
    /padding-block:\s*clamp\(3rem, 5vw, 5rem\) clamp\(2rem, 3vw, 3rem\)/,
  );
  assert.doesNotMatch(footerPostscriptRule, /border-(?:top|bottom)\s*:/);
  assert.match(footerBaseRule, /border-top:\s*1px solid var\(--footer-line\)/);
  assert.doesNotMatch(footerBaseRule, /border-bottom\s*:/);
  // Responsive grouping is verified in the footer browser scenarios, independently of grid/flex.
  assert.match(
    styles,
    /@media \(max-width: 34rem\)[\s\S]*?\.source-footer__channels\s*\{[\s\S]*?grid-template-columns:\s*1fr;/,
  );
  assert.match(
    styles,
    /@media \(max-width: 34rem\)[\s\S]*?\.source-footer__content\s*\{[^}]*padding-block:\s*2\.75rem 1\.5rem;/,
  );
});

test("menu and footer channels use one precise local SVG set with Telegram first", async () => {
  const footerSymbols = ["telegram", "youtube", "soundcloud"];
  const spriteSymbols = ["telegram", "whatsapp", "youtube", "soundcloud"];
  for (const page of [home, catalogPage]) {
    const navigation =
      page.match(/<nav class="source-footer__channels"[\s\S]*?<\/nav>/)?.[0] ?? "";
    assert.ok(navigation);
    assert.match(navigation, /class="source-footer__channel--primary"[^>]*href="https:\/\/t\.me\/kapitanseledkin"/);
    assert.equal(
      (navigation.match(/class="source-footer__channel-icon"/g) ?? []).length,
      footerSymbols.length,
    );
    assert.doesNotMatch(navigation, /<path\b/);
    for (const symbol of footerSymbols) {
      assert.match(
        navigation,
        new RegExp(`<use href="(?:\\.\\.\\/)?assets/social-icons\\.svg#${symbol}"><\\/use>`),
      );
    }
    assert.doesNotMatch(navigation, /social-icons\.svg#whatsapp/);

    const menuNetworks =
      page.match(/<div class="site-menu__networks">[\s\S]*?<\/nav>\s*<\/div>/)?.[0] ?? "";
    assert.match(menuNetworks, /<strong>Телеграм-канал<\/strong>/);
    assert.match(menuNetworks, /Судовой журнал капитана/);
    assert.match(menuNetworks, /social-icons\.svg#telegram/);
    assert.match(menuNetworks, /social-icons\.svg#youtube/);
    assert.match(menuNetworks, /social-icons\.svg#soundcloud/);
    assert.doesNotMatch(menuNetworks, /social-icons\.svg#whatsapp/);
  }

  const channelRule =
    styles.match(/\.source-footer__channels\s+a\s*\{([^}]*)\}/s)?.[1] ?? "";
  assert.doesNotMatch(channelRule, /border-radius|background(?:-color)?\s*:/);
  assert.match(styles, /\.source-footer__channel-icon\s*\{[\s\S]*?width:\s*1\.35rem;/);
  assert.doesNotMatch(
    styles,
    /source-footer__channel--primary[^}]*font-size|source-footer__channel--primary[^}]*channel-icon/,
  );

  const sprite = await readFile(
    new URL("../assets/social-icons.svg", import.meta.url),
    "utf8",
  );
  for (const symbol of spriteSymbols) {
    assert.match(sprite, new RegExp(`<symbol id="${symbol}" viewBox="0 0 24 24">`));
  }
  assert.equal(
    createHash("sha256").update(sprite).digest("hex"),
    "4134ef4ba0dd886fc675c76441ba241bdeb3453c7b9d4f1b453b981f7ebb3eb9",
  );
});

test("the complete catalog keeps stable categories and publishes only confirmed prices", () => {
  assert.equal(catalog.length, 12);
  assert.deepEqual(catalog.map(category => category.slug), [
    "caviar", "seafood", "chilled-fish", "frozen-fish", "fillet", "steaks",
    "prepared-fish", "dried-fish", "canned", "prepared-meals", "grocery", "accessories",
  ]);
  for (const category of catalog) {
    assert.ok(category.label);
    assert.ok(category.shortLabel);
    assert.ok(category.items.length > 0);
    for (const product of category.items) {
      assert.ok(product.name);
      assert.match(product.price, /^\d.*₽/u);
    }
  }
});

test("published Russian text uses the shared typographic rules", () => {
  assert.equal(
    typographText("И в лавке от 11:00 до 20:00"),
    "И\u00a0в\u00a0лавке от\u00a011:00 до\u00a020:00",
  );
  assert.equal(
    typographText("Цена 15 000 ₽ за 0,5 кг"),
    "Цена 15\u202f000\u00a0₽ за\u00a00,5\u00a0кг",
  );
  assert.equal(
    typographPrice("15000 ₽/0,125 кг"),
    "15\u202f000\u00a0₽/0,125\u00a0кг",
  );
  assert.equal(typographText("всё „ок“"), "всё „ок“");
  assert.equal(
    typographText("ул. Строителей, д. 7, корп. 1"),
    "ул.\u00a0Строителей, д.\u00a07, корп.\u00a01",
  );
  const deliveryActions = home.match(/<!-- shared:delivery-actions:start -->([\s\S]*?)<!-- shared:delivery-actions:end -->/)[1];
  assert.match(deliveryActions, />Заказать в Телеграме<\/span>/);
  assert.match(deliveryActions, />Заказать в WhatsApp<\/span>/);
  assert.match(deliveryActions, />Позвонить<\/span>/);
  assert.match(deliveryActions, /href="tel:\+79166751452"/);
  assert.match(styles, /\.source-nowrap\s*\{\s*white-space:\s*nowrap;/);
});

test("home catalog is a compact projection of the full catalog", () => {
  const preview =
    home.match(/<section class="price-preview[\s\S]*?<\/section>/)?.[0] ?? "";

  assert.match(preview, /<h3 id="prices-title">Цены в лавке<\/h3>/);
  assert.equal((preview.match(/class="catalog-product"/g) ?? []).length, 6);
  assert.equal((preview.match(/href="catalog\/"/g) ?? []).length, 1);
  assert.match(preview, /class="catalog-product-head"/);
  assert.match(styles, /\.catalog-product :is\(h3, h4\)\s*\{/);
  assert.doesNotMatch(styles, /\.price-preview__grid \.catalog-product\s*\{/);
  assert.match(
    styles,
    /\.price-preview\s*\{[^}]*align-items:\s*start;/s,
  );
  assert.doesNotMatch(
    preview,
    /price-categories|price-preview__actions|wa\.me|t\.me/,
  );
  assert.match(
    styles,
    /\.price-preview__grid \.catalog-product-head::after|\.catalog-product-head::after/,
  );
});

test("catalog search and filters expose accessible state", () => {
  assert.match(catalogPage, /aria-live="polite"/);
  assert.match(catalogPage, /data-catalog-search/);
  assert.match(catalogPage, /data-catalog-select/);
  assert.match(catalogScript, /aria-pressed/);
  assert.match(catalogScript, /select\.value = activeCategory/);
  assert.match(catalogScript, /В каталоге нет совпадений/);
  assert.doesNotMatch(catalogScript, /Уточнить наличие|productMessage|catalog-product__action/);
  for (const category of catalog) {
    for (const product of category.items) {
      assert.doesNotMatch(product.description ?? "", /уточн(?:ить|яйте) наличие/iu);
    }
  }
});

test("catalog entry stacks its copy, search and categories without decorative dividers", () => {
  assert.match(
    catalogPage,
    /class="catalog-intro__stack"[\s\S]*?<h1 class="page-intro__title">Продукты и цены<\/h1>[\s\S]*?class="catalog-controls"[\s\S]*?data-catalog-search[\s\S]*?id="catalog-filter-label">Категории<[\s\S]*?data-catalog-filters/,
  );
  assert.match(
    styles,
    /\.catalog-intro__stack\s*\{[^}]*display:\s*grid;[^}]*grid-template-columns:\s*minmax\(20rem, 0\.82fr\) minmax\(28rem, 1\.18fr\);[^}]*width:\s*100%;[^}]*align-items:\s*start;/s,
  );
  assert.match(
    styles,
    /:is\(\.catalog-page, \.journal-page, \.about-page\) \.source-header,\s*:is\(\.catalog-page, \.journal-page, \.about-page\) \.source-header__bar\s*\{[^}]*min-height:\s*9\.75rem;/s,
  );
  assert.match(
    styles,
    /@media \(max-width: 61\.1875rem\)[\s\S]*?\.catalog-intro__stack\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\);[^}]*width:\s*min\(100%, 42rem\);/s,
  );
  assert.match(
    styles,
    /\.catalog-intro h1\s*\{[^}]*overflow-wrap:\s*normal;/s,
  );
  assert.match(
    styles,
    /\.catalog-intro__copy\s*\{[^}]*width:\s*100%;/s,
  );
  assert.match(
    styles,
    /\.controls-grid\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\);/s,
  );
  const controlsRule =
    styles.match(/\.catalog-controls\s*\{([^}]*)\}/s)?.[1] ?? "";
  assert.match(controlsRule, /min-width:\s*0;[^}]*max-width:\s*100%;/s);
  assert.doesNotMatch(
    controlsRule,
    /position:\s*sticky|border|background|box-shadow|backdrop-filter/,
  );
  assert.match(
    styles,
    /\.catalog-filters\s*\{[^}]*display:\s*flex;[^}]*flex-wrap:\s*wrap;[^}]*gap:/s,
  );
  assert.doesNotMatch(
    styles,
    /\.catalog-filters\s*\{[^}]*grid-template-columns:/s,
  );
  for (const selector of [
    "\\.catalog-search",
    "\\.catalog-search input",
    "\\.catalog-select",
    "\\.catalog-select select",
  ]) {
    const rule =
      styles.match(new RegExp(selector + "\\s*\\{([^}]*)\\}", "s"))?.[1] ?? "";
    assert.match(rule, /min-width:\s*0;[^}]*max-width:\s*100%;/s);
  }
  assert.match(
    styles,
    /\.catalog-search input::placeholder\s*\{[^}]*color:\s*var\(--muted\);[^}]*opacity:\s*1;/s,
  );
  assert.match(
    styles,
    /\.catalog-results\s*\{[^}]*padding:\s*1rem 0 3rem;/s,
  );
  assert.match(
    styles,
    /\.catalog-category:first-child\s*\{[^}]*padding-top:\s*1\.75rem;/s,
  );
  assert.match(
    styles,
    /\.catalog-category\s*\{[\s\S]*?scroll-margin-top:\s*10rem;/,
  );
  const productRule =
    styles.match(/\.catalog-product\s*\{([^}]*)\}/s)?.[1] ?? "";
  assert.doesNotMatch(productRule, /border(?:-bottom)?:/);
  assert.match(
    styles,
    /\.catalog-product-head::after\s*\{[\s\S]*?border-bottom:\s*1px dotted var\(--muted\);/,
  );
  assert.match(
    styles,
    /\.catalog-category \+ \.catalog-category\s*\{[^}]*border-top:\s*1px solid var\(--line\);/,
  );
  assert.match(
    styles,
    /@media \(max-width: 61\.1875rem\)[\s\S]*?\.catalog-product-grid\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\);/s,
  );
  assert.match(
    styles,
    /@media \(max-width: 34rem\)[\s\S]*?\.catalog-product-head\s*\{[^}]*flex-wrap:\s*wrap;[^}]*\}[\s\S]*?\.catalog-product strong\s*\{[^}]*min-width:\s*0;[^}]*max-width:\s*100%;[^}]*flex:\s*0 1 auto;[^}]*overflow-wrap:\s*anywhere;[^}]*white-space:\s*normal;/s,
  );
});

test("one restrained jelly material serves translucent controls", () => {
  const lightRoot = styles.match(/:root\s*\{([^}]*)\}/s)?.[1] ?? "";
  assert.match(lightRoot, /--jelly-glass-surface:/);
  assert.match(lightRoot, /--jelly-glass-filter:\s*blur\(0\.85rem\) saturate\(106%\);/);
  for (const selector of [
    "floating-menu",
    "source-hero__journal-control",
    "site-menu__routes",
  ]) {
    const rule =
      styles.match(new RegExp(`\\.${selector}\\s*\\{([^}]*)\\}`, "s"))?.[1] ?? "";
    assert.match(
      rule,
      /backdrop-filter:\s*var\(--jelly-glass-filter\);/,
      `У .${selector} потерян общий фильтр материала`,
    );
    assert.match(
      rule,
      /background:\s*var\(--jelly-glass-surface(?:-strong)?\);/,
      `У .${selector} потеряна общая поверхность материала`,
    );
  }
  const journalCardRule =
    styles.match(/\.source-hero__journal-card\s*\{([^}]*)\}/s)?.[1] ?? "";
  assert.doesNotMatch(
    journalCardRule,
    /background|backdrop-filter|box-shadow/,
    "У листа журнала не должно быть подложки: материал разрешён только контролам",
  );
  assert.match(styles, /\.source-button--primary,[\s\S]*?\{[^}]*background:\s*var\(--telegram\);/s);
  assert.match(
    styles,
    /\.source-button--hero-primary\s*\{[^}]*background:\s*var\(--sea-jelly-surface\);[^}]*backdrop-filter:\s*var\(--jelly-glass-filter\);/s,
  );
  assert.match(
    styles,
    /\.source-button--secondary,[\s\S]*?\.source-button--hero-secondary[\s\S]*?\{[^}]*background:\s*var\(--jelly-glass-surface\);[^}]*backdrop-filter:\s*var\(--jelly-glass-filter\);/s,
  );
  assert.match(projectRules, /один токенизированный материал «медуза»/);
  assert.doesNotMatch(styles, /--jelly-glass-on-blue/);
  assert.doesNotMatch(lightRoot, /--jelly-glass-surface[^;]*gradient\(/);
});

test("pointer hover, pressed state and keyboard focus stay visibly distinct", () => {
  const hoverStart = styles.indexOf("@media (hover: hover) and (pointer: fine)");
  const pressedStart = styles.indexOf("/* Pressed states */", hoverStart);
  const pressedEnd = styles.indexOf(
    "@media (prefers-reduced-motion: reduce)",
    pressedStart,
  );
  assert.ok(hoverStart >= 0 && pressedStart > hoverStart);
  assert.ok(pressedEnd > pressedStart);
  const hoverMedia = styles.slice(hoverStart, pressedStart);
  const pressedStates = styles.slice(pressedStart, pressedEnd);

  for (const selector of [
    ".floating-menu:hover",
    ".catalog-search input:hover",
    ".catalog-filters button:hover",
    ".source-hero__journal-control:not([aria-disabled=\"true\"]):hover",
    ".source-hero__journal-card[data-stack-position=\"0\"]:hover img",
    ".theme-toggle:not(.theme-toggle--menu):hover",
  ]) {
    assert.ok(
      hoverMedia.includes(selector),
      `Нет явного pointer-hover для ${selector}`,
    );
  }

  for (const selector of [
    "a:active",
    ".source-button:active",
    ".source-hero__journal-control:not([aria-disabled=\"true\"]):not(:disabled):active",
    ".source-hero__journal-card[data-stack-position=\"0\"]:active img",
    ".assortment-directory__link:active",
    ".site-menu__routes nav a:active",
    ".site-menu__channel:active",
    ".site-menu__socials a:active",
    ".source-footer__channels a:active",
    ".floating-menu:active",
    ".theme-toggle:active",
    ".catalog-filters button:active",
    ".reset-button:active",
  ]) {
    assert.ok(
      pressedStates.includes(selector) || styles.slice(0, hoverStart).includes(selector),
      `Нет явного pressed-состояния для ${selector}`,
    );
  }

  const catalogFilterHover =
    hoverMedia.match(
      /\.catalog-filters button:hover,[\s\S]*?\.reset-button:hover\s*\{([^}]*)\}/,
    )?.[1] ?? "";
  const catalogSearchHover =
    hoverMedia.match(
      /\.catalog-search input:hover,[\s\S]*?\.catalog-select select:hover \+ \.catalog-select__value\s*\{([^}]*)\}/,
    )?.[1] ?? "";
  assert.doesNotMatch(catalogSearchHover, /background/);
  assert.doesNotMatch(
    catalogFilterHover,
    /background/,
    "Текстовые фильтры не должны получать прямоугольную подложку",
  );
  const catalogFilterPressed =
    pressedStates.match(
      /\.catalog-filters button:active,[\s\S]*?\.reset-button:active\s*\{([^}]*)\}/,
    )?.[1] ?? "";
  assert.doesNotMatch(catalogFilterPressed, /background/);
  const catalogFilterSelected =
    styles.match(/\.catalog-filters button\[aria-pressed="true"\]\s*\{([^}]*)\}/)?.[1] ??
    "";
  assert.doesNotMatch(catalogFilterSelected, /background/);

  assert.match(
    styles,
    /\.source-button--secondary:hover,[\s\S]*?\.source-button--hero-secondary:hover[\s\S]*?\{[^}]*background:\s*var\(--jelly-glass-surface-strong\);/s,
  );
  assert.match(
    pressedStates,
    /\.source-button:active\s*\{[^}]*transform:\s*translateY\(0\.04rem\) scale\(0\.98\);/s,
  );
  assert.match(
    pressedStates,
    /\.source-footer__channels a:active span\s*\{[^}]*text-decoration-thickness:\s*0\.16em;/s,
  );
  assert.match(
    pressedStates,
    /\.source-hero__journal-card\[data-stack-position="0"\]:active img\s*\{[^}]*scale\(0\.985\);/s,
  );
  assert.match(styles, /:focus-visible\s*\{[^}]*outline:\s*0\.2rem solid var\(--focus\);/s);
  assert.match(
    styles,
    /\.skip-link:focus\s*\{[^}]*transform:\s*translateY\(0\);[^}]*transition:\s*none;/s,
  );
  assert.match(
    styles,
    /:root\[data-input-modality="pointer"\] \.floating-menu:focus-visible\s*\{[^}]*outline:\s*none;/s,
  );
  assert.doesNotMatch(
    styles,
    /:root\[data-input-modality="keyboard"\][^{]*:focus-visible\s*\{[^}]*outline:\s*none;/s,
  );
});

test("one master shoal keeps deliberate foreground, tonal and sea roles", () => {
  assert.match(styles, /--fish-shoal-width:\s*clamp\(36rem, 58vw, 52rem\);/);
  assert.match(styles, /--shoal-primary:\s*#0879bd;/);
  assert.match(styles, /--shoal-tonal:\s*hsl\(204 34% 92%\);/);
  assert.match(styles, /--shoal-on-sea:\s*rgb\(255 248 237 \/ 14%\);/);
  assert.match(
    styles,
    /\.ship-log::before,[\s\S]*?\.not-found-source::before\s*\{[^}]*-webkit-mask:\s*url\("fish-pattern\.svg"\) center \/ contain no-repeat;[^}]*mask:\s*url\("fish-pattern\.svg"\) center \/ contain no-repeat;/s,
  );
  assert.match(styles, /\.catalog-intro\s*\{[^}]*overflow:\s*hidden;/s);
  assert.doesNotMatch(catalogPage + styles, /catalog-intro__shoal/);
  assert.doesNotMatch(home + styles, /fish-divider/);
  assert.doesNotMatch(styles, /\.catalog-order::before/);
  assert.match(
    styles,
    /\.ship-log::before\s*\{[^}]*width:\s*var\(--fish-shoal-width\);[^}]*--shoal-color:\s*var\(--shoal-tonal\);/s,
  );
  assert.match(
    styles,
    /\.source-footer::before\s*\{[^}]*width:\s*var\(--fish-shoal-width\);[^}]*--shoal-color:\s*var\(--shoal-on-sea\);/s,
  );
  assert.match(
    styles,
    /\.not-found-source::before\s*\{[^}]*--shoal-color:\s*var\(--shoal-primary\);/s,
  );
  const patternRules = [...styles.matchAll(/([^{}]+)\{([^{}]*fish-pattern\.svg[^{}]*)\}/g)];
  assert.equal(patternRules.length, 1);
  for (const [, selector, declarations] of patternRules) {
    assert.doesNotMatch(declarations, /scaleX\(-1\)|transform:\s*rotate\(/, selector.trim());
  }
});

test("menu, focus and reduced motion remain accessible", () => {
  for (const [page, journalPath] of [
    [home, "journal/"],
    [catalogPage, "../journal/"],
  ]) {
    assert.match(page, /aria-controls="primary-navigation"/);
    assert.equal((page.match(/data-menu-toggle/g) ?? []).length, 1);
    assert.equal((page.match(/data-menu-close/g) ?? []).length, 1);
    assert.match(page, /data-menu-fallback-link/);
    assert.doesNotMatch(page, /Навигационный мостик|site-menu__deck/);
    assert.ok(page.includes('<h2 id="menu-title">Куда держим курс?</h2>'));
    assert.match(page, /class="site-menu__masthead"/);
    assert.match(page, /class="site-menu__layout"/);
    assert.match(page, /class="site-menu__service"/);
    assert.doesNotMatch(page, /Лавка на Вавиловской/);
    assert.equal((page.match(/data-menu-sea-video/g) ?? []).length, 1);
    assert.match(page, /class="site-menu__service-video"/);
    assert.match(page, /data-poster-light="(?:\.\.\/)?assets\/hero-sea-poster\.webp"/);
    assert.match(
      page,
      /<source[\s\S]*?data-src-light="(?:\.\.\/)?assets\/hero-sea-web\.mp4"[\s\S]*?type="video\/mp4"/,
    );
    assert.doesNotMatch(
      page.match(/<video[\s\S]*?data-menu-sea-video[\s\S]*?<\/video>/)?.[0] ?? "",
      /\bautoplay\b/,
    );
    const layoutIndex = page.indexOf('<div class="site-menu__layout">');
    const seaVideoIndex = page.indexOf('class="site-menu__service-video"', layoutIndex);
    const routesIndex = page.indexOf('class="site-menu__routes"', layoutIndex);
    assert.ok(layoutIndex >= 0 && seaVideoIndex > layoutIndex && routesIndex > seaVideoIndex);
    assert.match(page, /class="site-menu__actions"/);
    assert.match(page, /href="tel:\+79166751452"/);
    assert.match(page, />\s*Позвонить\s*</);
    assert.match(page, /https:\/\/t\.me\/\+79166751452/);
    assert.match(page, /https:\/\/wa\.me\/79166751452/);
    assert.doesNotMatch(page, /site-menu__phone/);
    const contactActions =
      page.match(/<div class="site-menu__actions">([\s\S]*?)<\/div>/)?.[1] ?? "";
    assert.equal((contactActions.match(/class="source-button(?:\s|")/g) ?? []).length, 3);
    assert.match(page, /<fieldset class="theme-choice">\s*<legend>Вахта<\/legend>/);
    for (const value of ["auto", "light", "dark"]) {
      assert.ok(page.includes(`type="radio" name="watch" value="${value}" data-theme-choice`));
    }
    assert.ok(page.includes(`href="${journalPath}"`));
    assert.doesNotMatch(page, />×</);

    const routes = page.match(
      /<section class="site-menu__routes">([\s\S]*?)<\/section>/,
    )?.[1] ?? "";
    assert.equal((routes.match(/<a\s/g) ?? []).length, 6);
    assert.doesNotMatch(routes, /href="(?:\.\.\/)?#assortment"/);
  }

  assert.match(siteScript, /event\.key === "Escape"/);
  assert.match(siteScript, /event\.key !== "Tab"/);
  assert.match(siteScript, /menuClose\.focus\(\{ preventScroll: true \}\)/);
  assert.match(siteScript, /menuPanel\.scrollTop = 0/);
  assert.match(siteScript, /element\.inert = true/);
  assert.match(siteScript, /menuButton\.focus\(\{ preventScroll: true \}\)/);
  const openMenuBody =
    siteScript.match(/function openMenu\(\)\s*\{([\s\S]*?)\n\}/)?.[1] ?? "";
  assert.match(openMenuBody, /menuClose\.focus\(/);
  assert.match(siteScript, /closeMenu\(\{ returnFocus: true \}\)/);
  assert.match(styles, /--masthead-control-size:\s*3\.375rem/);
  assert.match(styles, /--masthead-panel-height:\s*11rem/);
  assert.match(styles, /--masthead-top-inset:\s*2\.5rem/);
  assert.match(styles, /--brand-width-desktop:\s*15rem/);
  assert.match(
    styles,
    /\.floating-menu\s*\{[\s\S]*?top:\s*var\(--masthead-top-inset\);/,
  );
  assert.match(
    styles,
    /@media \(max-width: 61\.1875rem\)[\s\S]*?\.floating-menu\s*\{[\s\S]*?width:\s*var\(--masthead-control-size\);[\s\S]*?border-radius:\s*50%;/,
  );
  assert.match(
    styles,
    /@media \(max-width: 61\.1875rem\)[\s\S]*?\.floating-menu__label\s*\{[\s\S]*?clip-path:\s*inset\(50%\);/,
  );
  assert.match(
    styles,
    /@media \(max-width: 61\.1875rem\)[\s\S]*?\.site-menu__masthead\s*\{[\s\S]*?position:\s*sticky;[\s\S]*?top:\s*0;[\s\S]*?background:\s*var\(--jelly-glass-surface\);[\s\S]*?backdrop-filter:\s*var\(--jelly-glass-filter\);[\s\S]*?pointer-events:\s*auto;/,
  );
  assert.match(
    styles,
    /@media \(max-width: 61\.1875rem\)[\s\S]*?\.site-menu__brand\s*\{[^}]*width:\s*clamp\(6\.25rem, 29vw, 7rem\);/,
  );
  assert.match(
    styles,
    /@media \(max-width: 61\.1875rem\)[\s\S]*?\.site-menu__routes\s*\{[^}]*padding:\s*2rem var\(--page-inset\) 4rem;/,
  );
  assert.doesNotMatch(styles, /min\(43vw, 10\.5rem\)/);
  assert.match(
    styles,
    /@media \(max-width: 61\.1875rem\)[\s\S]*?\.site-menu__masthead\s*\{[^}]*height:\s*calc\(var\(--masthead-control-size\) \+ var\(--masthead-top-inset\) \* 2\);[^}]*min-height:\s*0;/,
  );
  assert.match(home, /role="dialog"/);
  assert.match(home, /aria-modal="true"/);
  assert.match(styles, /\.floating-menu\s*\{[\s\S]*?position:\s*fixed;/);
  assert.match(styles, /\.floating-menu\s*\{[\s\S]*?z-index:\s*110;/);
  assert.match(
    styles,
    /\.floating-menu\[aria-expanded="true"\] \.floating-menu__mark::before\s*\{[\s\S]*?rotate\(45deg\)/,
  );
  assert.match(styles, /\.site-menu\s*\{[\s\S]*?inset:\s*0;/);
  assert.match(styles, /\.site-menu__panel\s*\{[\s\S]*?height:\s*100dvh;/);
  assert.match(
    styles,
    /\.site-menu__masthead\s*\{[\s\S]*?position:\s*absolute;[\s\S]*?padding:\s*var\(--masthead-top-inset\) var\(--content-edge\) 0;[\s\S]*?pointer-events:\s*none;/,
  );
  const menuMastheadRule =
    styles.match(/\.site-menu__masthead\s*\{([^}]*)\}/s)?.[1] ?? "";
  assert.doesNotMatch(
    menuMastheadRule,
    /background|border|box-shadow|backdrop-filter|min-height/,
  );
  assert.doesNotMatch(styles, /\.site-menu__topbar|\.site-menu__deck/);
  assert.match(styles, /\.site-menu__layout\s*\{[\s\S]*?min-height:\s*100dvh;/);
  assert.match(
    styles,
    /\.site-menu__routes\s*\{[\s\S]*?background:\s*var\(--jelly-glass-surface\);[\s\S]*?backdrop-filter:\s*var\(--jelly-glass-filter\);/,
  );
  assert.match(
    styles,
    /@media \(max-width: 61\.1875rem\)[\s\S]*?--masthead-top-inset:\s*clamp\(12px, 3\.5vw, 18px\);[\s\S]*?\.floating-menu\s*\{[\s\S]*?top:\s*var\(--masthead-top-inset\);/,
  );
  assert.match(
    styles,
    /grid-template-columns:\s*minmax\(0, 1\.45fr\) minmax\(22rem, 0\.75fr\)/,
  );
  assert.match(
    styles,
    /\.site-menu__service-video\s*\{[\s\S]*?object-fit:\s*cover;/,
  );
  assert.match(
    styles,
    /\.site-menu__service::before\s*\{[\s\S]*?background:\s*var\(--menu-sea-veil\);[\s\S]*?backdrop-filter:\s*var\(--menu-sea-filter\);/,
  );
  assert.doesNotMatch(
    styles,
    /\.site-menu__service::before\s*\{[^}]*fish-pattern\.svg/s,
  );
  assert.match(seaScript, /function syncMenuSeaVideo\(\)/);
  assert.match(seaScript, /video\.play\(\)/);
  assert.match(seaScript, /video\.pause\(\)/);
  assert.match(siteScript, /import .*syncMenuSeaVideo.*sea-motion/);
  assert.match(siteScript, /document\.documentElement\.dataset\.inputModality = "pointer"/);
  assert.match(siteScript, /document\.documentElement\.dataset\.inputModality = "keyboard"/);
  assert.match(
    styles,
    /:root\[data-input-modality="pointer"\] \.floating-menu:focus-visible\s*\{[\s\S]*?outline:\s*none/,
  );
  assert.match(styles, /:focus-visible/);
  assert.match(styles, /prefers-reduced-motion:\s*reduce/);
  assert.match(styles, /prefers-contrast:\s*more/);
  assert.match(styles, /forced-colors:\s*active/);
});

test("menu dividers express structure instead of filling space", () => {
  const networks =
    styles.match(/\.site-menu__networks\s*\{([^}]*)\}/s)?.[1] ?? "";
  const routes =
    styles.match(/\.site-menu__routes nav\s*\{([^}]*)\}/s)?.[1] ?? "";
  const routeLink =
    styles.match(/\.site-menu__routes nav a\s*\{([^}]*)\}/s)?.[1] ?? "";

  assert.doesNotMatch(networks, /border-(?:top|bottom|block)/);
  assert.doesNotMatch(networks, /padding-top/);
  assert.match(routes, /gap:/);
  assert.doesNotMatch(routeLink, /border-(?:top|bottom|block)/);
  assert.doesNotMatch(styles, /\.site-menu__routes nav a:last-child/);
  assert.match(
    projectRules,
    /Разделители не запрещены, но каждый должен обозначать реальную границу/,
  );
});

test("theme follows store hours and a deliberate choice persists across pages", () => {
  assert.equal(themeStorageKey, "seledkin-theme");
  assert.equal(storeTimeZone, "Europe/Moscow");
  assert.equal(storeOpenHour, 11);
  assert.equal(storeCloseHour, 20);
  assert.equal(normalizeTheme("light"), "light");
  assert.equal(normalizeTheme("dark"), "dark");
  assert.equal(normalizeTheme("sepia"), null);
  assert.equal(effectiveTheme(null, false), "light");
  assert.equal(effectiveTheme(null, true), "dark");
  assert.equal(effectiveTheme(null, true, "light"), "light");
  assert.equal(effectiveTheme(null, false, "dark"), "dark");
  assert.equal(effectiveTheme("light", true), "light");
  assert.equal(effectiveTheme("dark", false), "dark");
  assert.equal(effectiveTheme("dark", false, "light"), "dark");

  assert.equal(scheduledTheme(new Date("2026-08-26T07:59:59Z")), "dark");
  assert.equal(scheduledTheme(new Date("2026-08-26T08:00:00Z")), "light");
  assert.equal(scheduledTheme(new Date("2026-08-26T16:59:59Z")), "light");
  assert.equal(scheduledTheme(new Date("2026-08-26T17:00:00Z")), "dark");
  assert.equal(scheduledTheme(new Date("invalid")), null);
  assert.equal(
    millisecondsUntilThemeShift(new Date("2026-08-26T07:59:30Z")),
    30_050,
  );
  assert.equal(
    millisecondsUntilThemeShift(new Date("2026-08-26T16:59:30Z")),
    30_050,
  );

  assert.match(siteScript, /import "\.\/theme\.js"/);
  for (const page of [home, catalogPage, notFoundPage]) {
    assert.match(page, /localStorage\.getItem\("seledkin-theme"\)/);
    assert.match(page, /"timeZone":"Europe\/Moscow"/);
    assert.match(page, /"open":"11:00","close":"20:00"/);
    assert.match(page, /dataset\.themeSource = "explicit"/);
    if (page !== notFoundPage) {
      assert.match(page, /<legend>Вахта<\/legend>/);
      for (const mode of ["auto", "light", "dark"]) {
        assert.ok(page.includes(`value="${mode}" data-theme-choice`));
      }
    }
  }
  assert.match(themeScript, /function scheduleNextShift\(\)/);
  assert.match(themeScript, /document\.addEventListener\("visibilitychange"/);
  assert.match(themeScript, /root\.dataset\.theme = theme/);
  assert.match(themeScript, /root\.dataset\.themeSource = "explicit"/);
  assert.match(notFoundPage, /assets\/theme\.js/);
  assert.match(styles, /:root\[data-theme="dark"\]/);
  assert.match(styles, /prefers-color-scheme:\s*dark/);

  for (const [foreground, background, minimum] of [
    ["#f3ede2", "#0e202b", 4.5],
    ["#b8c2c8", "#0e202b", 4.5],
    ["#0e202b", "#b8c2c8", 4.5],
    ["#7dccf2", "#0e202b", 4.5],
    ["#83d8b8", "#0e202b", 4.5],
    ["#d6b46c", "#0e202b", 4.5],
    ["#ffc15c", "#0e202b", 3],
    ["#5d707b", "#0e202b", 3],
  ]) {
    assert.ok(
      contrast(foreground, background) >= minimum,
      `${foreground} on ${background} must reach ${minimum}:1`,
    );
  }
});

test("Night Watch switches the hero and menu to a dedicated night sea file", async () => {
  assert.equal((home.match(/data-theme-video(?:\s|>)/g) ?? []).length, 2);
  assert.equal((catalogPage.match(/data-theme-video(?:\s|>)/g) ?? []).length, 1);

  for (const page of [home, catalogPage]) {
    assert.match(page, /data-poster-light="(?:\.\.\/)?assets\/hero-sea-poster\.webp"/);
    assert.match(page, /data-poster-dark="(?:\.\.\/)?assets\/hero-sea-night-poster\.webp"/);
    assert.match(page, /data-src-light="(?:\.\.\/)?assets\/hero-sea-web\.mp4"/);
    assert.match(page, /data-src-dark="(?:\.\.\/)?assets\/hero-sea-night-web\.mp4"/);
    assert.match(page, /data-theme-video-source/);
  }

  assert.match(themeScript, /document\.querySelectorAll\("\[data-theme-video\]"\)/);
  assert.match(seaScript, /source\?\.dataset\.srcDark/);
  assert.match(seaScript, /source\?\.dataset\.srcLight/);
  assert.match(seaScript, /video\.load\(\)/);
  assert.match(themeScript, /seledkin:themechange/);
  assert.match(seaScript, /document\.addEventListener\("seledkin:themechange"/);
  assert.match(projectRules, /Ночное море — отдельный медиавариант/);
  assert.match(nightSeaProvenance, /ничего не дорисовано и не сгенерировано/);
  assert.match(nightSeaProvenance, /первого кадра ролика \(0:00\)/);
  assert.equal(nightSeaManifest.posterFrame, 0);
  assert.equal(nightSeaManifest.posterUpdated, "2026-08-31");

  assert.deepEqual(
    {
      source: nightSeaManifest.source,
      output: nightSeaManifest.output,
      poster: nightSeaManifest.poster,
      durationSeconds: nightSeaManifest.durationSeconds,
      width: nightSeaManifest.width,
      height: nightSeaManifest.height,
      frameRate: nightSeaManifest.frameRate,
      videoCodec: nightSeaManifest.videoCodec,
      pixelFormat: nightSeaManifest.pixelFormat,
    },
    {
      source: "hero-sea.mp4",
      output: "hero-sea-night.mp4",
      poster: "hero-sea-night-poster.jpg",
      durationSeconds: 8,
      width: 1280,
      height: 720,
      frameRate: 30,
      videoCodec: "h264",
      pixelFormat: "yuv420p",
    },
  );

  for (const [path, expected] of [
    ["../assets/hero-sea.mp4", nightSeaManifest.sourceSha256],
    ["../assets/hero-sea-night.mp4", nightSeaManifest.outputSha256],
    ["../assets/hero-sea-night-poster.jpg", nightSeaManifest.posterSha256],
  ]) {
    const binary = await readFile(new URL(path, import.meta.url));
    assert.equal(createHash("sha256").update(binary).digest("hex"), expected);
  }
});

test("Night Watch keeps the original blue logo ink instead of inverting it", () => {
  for (const page of [home, catalogPage, notFoundPage]) {
    assert.match(page, /data-theme-logo/);
    assert.match(page, /data-logo-light="(?:\.\.\/)?assets\/logo-redrawn-sea\.svg"/);
    assert.match(page, /data-logo-dark="(?:\.\.\/)?assets\/logo-redrawn-sea\.svg"/);
  }

  assert.equal(
    (home.match(/data-theme-logo/g) ?? []).length,
    3,
    "the desktop brand, menu brand and mobile hero brand must all follow the active watch",
  );

  assert.match(themeScript, /document\.querySelectorAll\("\[data-theme-logo\]"\)/);
  assert.match(themeScript, /logo\.dataset\.logoDark/);
  assert.match(themeScript, /logo\.dataset\.logoLight/);
  assert.match(styles, /content:\s*url\("logo-redrawn-sea\.svg"\)/);
  assert.doesNotMatch(styles, /content:\s*url\("logo-redrawn-night\.svg"\)/);

});

test("the custom 404 resolves assets and actions from the deployment root", () => {
  const baseBootstrap = notFoundPage.indexOf(
    `const base = document.querySelector("base")`,
  );
  const firstRelativeAsset = notFoundPage.indexOf(
    `<link rel="stylesheet" href="assets/styles.css"`,
  );

  assert.ok(baseBootstrap >= 0);
  assert.ok(firstRelativeAsset > baseBootstrap);
  assert.match(notFoundPage, /<base href="\/" \/>/);
  assert.match(
    notFoundPage,
    /window\.location\.hostname\.endsWith\("\.github\.io"\)[\s\S]*?"\/seledkin\/"[\s\S]*?: "\/"/,
  );
});

test("every rendered logo keeps exact geometry across contextual jelly modes", async () => {
  const logoClass = /class="[^"]*\bbrand-jelly(?=\s|")/g;
  assert.equal((home.match(logoClass) ?? []).length, 4);
  assert.equal((catalogPage.match(logoClass) ?? []).length, 2);
  assert.equal((notFoundPage.match(logoClass) ?? []).length, 1);
  assert.equal((home.match(/brand-jelly--sea/g) ?? []).length, 3);
  assert.equal((home.match(/brand-jelly--panel/g) ?? []).length, 1);
  assert.equal((catalogPage.match(/brand-jelly--page/g) ?? []).length, 1);
  assert.equal((catalogPage.match(/brand-jelly--panel/g) ?? []).length, 1);
  assert.equal((notFoundPage.match(/brand-jelly--page/g) ?? []).length, 1);
  for (const page of [home, catalogPage, notFoundPage]) {
    assert.doesNotMatch(page, /source-hero__mobile-jelly|data-logo-squid/);
    assert.doesNotMatch(page, /src="(?:\.\.\/)?assets\/logo-redrawn\.svg"/);
  }
  assert.doesNotMatch(
    catalogPage,
    /initialCatalogQuery|dataset\.logoVariant/,
    "catalog search must not mutate the live brand",
  );
  assert.match(
    styles,
    /\.brand-jelly::before,\s*\.brand-jelly::after\s*\{[^}]*mask:\s*url\("logo-redrawn-jelly-mask\.svg"\)/s,
  );
  assert.match(
    styles,
    /\.brand-jelly::before\s*\{[^}]*background:\s*var\(--brand-jelly-surface\);[^}]*backdrop-filter:\s*var\(--jelly-glass-filter\);/s,
  );
  assert.match(styles, /\.brand-jelly--sea\s*\{[^}]*--brand-jelly-surface:\s*var\(--brand-jelly-sea-surface\)/s);
  assert.match(styles, /\.brand-jelly--page\s*\{[^}]*--brand-jelly-surface:\s*var\(--brand-jelly-page-surface\)/s);
  assert.match(styles, /\.brand-jelly--panel\s*\{[^}]*--brand-jelly-surface:\s*var\(--brand-jelly-panel-surface\)/s);
  assert.match(
    styles,
    /\.brand-jelly--panel\s*\{[^}]*--brand-jelly-glint-opacity:\s*var\(--brand-jelly-panel-glint-opacity\)/s,
  );
  assert.match(styles, /--sea-jelly-surface:\s*rgb\(255 248 237 \/ 88%\);/);
  assert.equal(
    (styles.match(/--brand-jelly-sea-surface:\s*var\(--sea-jelly-surface\);/g) ?? []).length,
    3,
  );
  assert.equal(
    (styles.match(/--brand-jelly-page-surface:\s*var\(--paper\);/g) ?? []).length,
    2,
  );
  assert.equal(
    (styles.match(/--brand-jelly-page-glint-opacity:\s*0;/g) ?? []).length,
    1,
  );
  assert.equal(
    (styles.match(/--brand-jelly-panel-surface:\s*var\(--paper\);/g) ?? []).length,
    2,
  );
  assert.equal(
    (styles.match(/--brand-jelly-panel-glint-opacity:\s*0;/g) ?? []).length,
    1,
  );
  assert.match(
    styles,
    /\.brand-jelly--page\s*\{[^}]*--brand-jelly-glint-opacity:\s*var\(--brand-jelly-page-glint-opacity\);[^}]*--brand-jelly-local-shadow:\s*var\(--brand-jelly-page-shadow\);/s,
  );
  assert.doesNotMatch(styles, /rgb\(146 193 208 \/ 58%\)/);
  assert.doesNotMatch(styles, /rgb\(200 220 228 \/ 4%\)/);
  assert.doesNotMatch(styles, /--jelly-glass-brand-surface/);
  assert.doesNotMatch(styles, /source-hero__mobile-jelly|source-hero-jelly-(?:depth|rim)/);
  assert.doesNotMatch(styles, /source-hero-jelly|brand-jelly-(?:body|filter)/);
  assert.doesNotMatch(styles, /a\.source-brand:hover img|a\.site-menu__brand:hover img/);
  assert.match(
    styles,
    /\.source-button--hero-primary\s*\{[^}]*background:\s*var\(--sea-jelly-surface\);[^}]*backdrop-filter:\s*var\(--jelly-glass-filter\);/s,
  );
  assert.match(styles, /\.brand-jelly > img\s*\{[^}]*filter:\s*none;/s);
  const pathData = (svg) => [...svg.matchAll(/<path(?: id="[^"]+")? d="([^"]*)"/g)].map(
    (match) => match[1],
  );
  const logoPairs = [
    ["logo-redrawn.svg", "logo-redrawn-sea.svg", "#004f91", /#fff(?:fff)?/i],
    ["logo-redrawn-night.svg", "logo-redrawn-sea-night.svg", "#0e202b", /#b8c2c8/i],
  ];
  for (const [sourceName, seaName, ink, removedBase] of logoPairs) {
    const source = await readFile(new URL(`../assets/${sourceName}`, import.meta.url), "utf8");
    const sea = await readFile(new URL(`../assets/${seaName}`, import.meta.url), "utf8");
    assert.deepEqual(pathData(sea), pathData(source));
    assert.match(sea, new RegExp(`fill="${ink}"`));
    assert.doesNotMatch(sea, removedBase);
    assert.match(sea, /mask id="ink-cutouts"/);
    assert.match(sea, /mask="url\(#ink-cutouts\)"/);
  }
  const jellyMask = await readFile(
    new URL("../assets/logo-redrawn-jelly-mask.svg", import.meta.url),
    "utf8",
  );
  assert.deepEqual(pathData(jellyMask), pathData(sourceLogo));
  assert.match(jellyMask, /fill="#ffffff"/);
  assert.doesNotMatch(jellyMask, /fill="#004f91"/);
});

test("the unaccepted squid draft stays isolated from the live jelly logo", () => {
  assert.doesNotMatch(catalogPage, /data-logo-squid|logo-catch-squid/);
  assert.doesNotMatch(styles, /data-logo-variant="squid"|logo-catch-squid/);
  assert.doesNotMatch(catalogPage, /initialCatalogQuery|logoVariant/);
  assert.doesNotMatch(catalogScript, /logoVariant|logovariantchange/);
  assert.doesNotMatch(themeScript, /logoVariant|variantKey|logovariantchange/);
  for (const logo of [squidLogo, squidNightLogo]) {
    assert.match(logo, /id="accepted-logo-source"/);
    assert.match(logo, /id="locked-logo-base" data-layer="locked-base"/);
    assert.match(logo, /id="replaceable-product" data-product="commanderskiy-squid"/);
    assert.match(logo, /id="locked-hand-and-sleeve-layer" data-layer="locked-hand"/);
    assert.equal((logo.match(/<image /g) ?? []).length, 0);
    assert.equal((logo.match(/<use href="#accepted-logo-source"\/>/g) ?? []).length, 2);
    assert.ok(Buffer.byteLength(logo) < 300_000);
  }
  assert.match(squidLogo, /id="squid-mantle"/);
  assert.match(squidNightLogo, /fill="#b8c2c8"/);
  assert.doesNotMatch(squidNightLogo, /#fff(?:fff)?/i);
});

test("Night Watch keeps bioluminescence in a restrained, static wake", () => {
  const lightRoot = styles.match(/:root\s*\{([^}]*)\}/s)?.[1] ?? "";
  const explicitDark =
    styles.match(/:root\[data-theme="dark"\]\s*\{([^}]*)\}/s)?.[1] ?? "";

  assert.match(lightRoot, /--bioluminescence-opacity:\s*0;/);
  assert.match(lightRoot, /--bioluminescence-display:\s*none;/);
  assert.match(explicitDark, /--bioluminescence-opacity:\s*0\.72;/);
  assert.match(explicitDark, /--bioluminescence-display:\s*block;/);
  assert.match(
    explicitDark,
    /--bioluminescence-wake:\s*rgb\(82 190 191 \/ 14%\);/,
  );
  assert.match(
    styles,
    /\.source-footer::after,[\s\S]*?\.site-menu__service::after\s*\{[\s\S]*?mix-blend-mode:\s*screen;[\s\S]*?opacity:\s*var\(--bioluminescence-opacity\);/,
  );
  assert.match(
    styles,
    /\.source-footer::after,[\s\S]*?\.site-menu__service::after\s*\{[\s\S]*?var\(--bioluminescence-spark\)/,
  );
  assert.doesNotMatch(styles, /@keyframes\s+(?:bio|glow|spark|plankton)/i);
  assert.doesNotMatch(styles, /\.source-button[^}]*bioluminescence/s);
});

test("WCAG 2.2 AA is a mechanical project contract", () => {
  for (const requirement of [
    "WCAG 2.2 AA",
    "4.5:1",
    "3:1",
    "44 × 44",
    "200%",
    "320 CSS-пикселей",
    "forced-colors",
  ]) {
    assert.match(accessibility, new RegExp(requirement.replace(".", "\\.")));
  }

  for (const page of [home, catalogPage, notFoundPage]) {
    assert.match(page, /<html lang="ru">/);
    assert.equal((page.match(/<main\b/g) ?? []).length, 1);
    assert.equal((page.match(/<h1\b/g) ?? []).length, 1);
    for (const image of page.match(/<img\b[^>]*>/gs) ?? []) {
      assert.match(image, /\salt="[^"]*"/);
    }
  }

  assert.match(catalogPage, /role="status"/);
  assert.match(catalogPage, /role="group"/);
  assert.match(styles, /--telegram:\s*#006d9d/);
  assert.match(styles, /--whatsapp:\s*#137a3d/);
  assert.match(styles, /--text-link:\s*#246f55/);
  assert.match(styles, /--focus:\s*#a35d00/);
  assert.match(styles, /--footer:\s*#073d55/);
  assert.match(styles, /--footer-surface:\s*#0b6a84/);
  assert.match(styles, /--footer-text:\s*#fff8ed/);
  assert.match(styles, /--footer-muted:\s*#dce9e8/);
  assert.match(styles, /--footer:\s*#061a26/);
  assert.match(styles, /--footer-surface:\s*#0b2d3d/);

  for (const [foreground, background, minimum] of [
    ["#006d9d", "#ffffff", 4.5],
    ["#137a3d", "#ffffff", 4.5],
    ["#246f55", "#ffffff", 4.5],
    ["#696969", "#ffffff", 4.5],
    ["#a35d00", "#ffffff", 3],
    ["#ffc15c", "#0e202b", 3],
    ["#8a6b2f", "#ffffff", 3],
    ["#ffffff", "#707070", 4.5],
    ["#fff8ed", "#0b6a84", 4.5],
    ["#dce9e8", "#0b6a84", 4.5],
    ["#f3ede2", "#0b2d3d", 4.5],
    ["#b8c2c8", "#0b2d3d", 4.5],
  ]) {
    assert.ok(
      contrast(foreground, background) >= minimum,
      `${foreground} on ${background} must reach ${minimum}:1`,
    );
  }
});

test("the agreed source assets stay unchanged", async () => {
  const files = [
    [
      "../assets/logo-redrawn.svg",
      "49c8d097b56bd670cf46541b19e34f9c89398b7e566110acddd09067c223cc55",
    ],
    [
      "../assets/salmon-cat.jpg",
      "b12d7f749f2bffbfc1ee92dc10d18f050badaaebd8b851708e2b7dd9a625f1bd",
    ],
    [
      "../assets/fish-pattern.svg",
      "31e51adac566e3b0d5cb43858e6e3d4cf1bcd464be08ff629f49fc1ca707625b",
    ],
    [
      "../assets/hero-sea.mp4",
      "4bd39c26bc86951039361f50508b9b5e2c486460c1ea6b2a919a502097baf232",
    ],
    [
      "../assets/journal-679.jpg",
      "68d2d55db0dc116bf94c58d99d56b306aec7dae77b9e6b899aa09ff2c0e2f166",
    ],
    [
      "../assets/journal-680.jpg",
      "4c585dfc8d94f59a135ce44bce88e1d461dd6df8b75b1bceb6890e6b6df266e7",
    ],
    [
      "../assets/journal-681.jpg",
      "0e48aaa7c67d2a6687cbe5d4ab6a8f56f2f18536811ddae40d7cd13565fbee2c",
    ],
    [
      "../assets/journal-682.jpg",
      "ce166cf12eb8616f7e0777ef042d71882fe0f56f809b7162aac3c32a32f9a277",
    ],
  ];

  for (const [path, expected] of files) {
    const binary = await readFile(new URL(path, import.meta.url));
    assert.equal(createHash("sha256").update(binary).digest("hex"), expected);
  }
});

test("main and catalog publish custom-domain social metadata", () => {
  const root = "https://ks.fish/";
  const image = root + "assets/share-card-primary.jpg";
  const imageAlt =
    "Свежая рыба со специями и логотип Рыбной лавки капитана Селедкина";
  const pages = [
    {
      html: home,
      url: root,
      title:
        "Рыба и морепродукты в Москве — Рыбная лавка капитана Селедкина",
      description:
        "Качественная рыба на каждый день, морепродукты, икра и рыбные деликатесы в Москве рядом с метро «Вавиловская».",
    },
    {
      html: catalogPage,
      url: root + "catalog/",
      title: "Каталог и цены — Рыбная лавка капитана Селедкина",
      description:
        "Полный каталог Рыбной лавки капитана Селедкина: рыба, морепродукты, икра и деликатесы с действующими ценами.",
    },
  ];

  for (const { html, url, title, description } of pages) {
    const head = html.match(/<head>([\s\S]*?)<\/head>/)?.[1] ?? "";
    const escapedDescription = description.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    assert.match(
      head,
      new RegExp(
        `name="description"[\\s\\S]{0,180}content="${escapedDescription}"`,
      ),
    );
    for (const tag of [
      `<title>${title}</title>`,
      `<link rel="canonical" href="${url}" />`,
      '<meta property="og:type" content="website" />',
      '<meta property="og:locale" content="ru_RU" />',
      '<meta property="og:site_name" content="Рыбная лавка капитана Селедкина" />',
      `<meta property="og:title" content="${title}" />`,
      `<meta property="og:description" content="${description}" />`,
      `<meta property="og:url" content="${url}" />`,
      `<meta property="og:image" content="${image}" />`,
      '<meta property="og:image:type" content="image/jpeg" />',
      '<meta property="og:image:width" content="1200" />',
      '<meta property="og:image:height" content="630" />',
      `<meta property="og:image:alt" content="${imageAlt}" />`,
      '<meta name="twitter:card" content="summary_large_image" />',
      `<meta name="twitter:title" content="${title}" />`,
      `<meta name="twitter:description" content="${description}" />`,
      `<meta name="twitter:image" content="${image}" />`,
      `<meta name="twitter:image:alt" content="${imageAlt}" />`,
    ]) {
      assert.ok(head.includes(tag), `Нет метатега: ${tag}`);
    }
  }

  assert.deepEqual(jpegDimensions(shareCard), { width: 1200, height: 630 });
  assert.ok(shareCard.byteLength > 100_000);
  assert.ok(shareCard.byteLength < 500_000);
  assert.match(shareCardSource, /width="1200"/);
  assert.match(shareCardSource, /height="630"/);
  assert.match(shareCardSource, /href="about-main\.jpg"/);
  assert.match(shareCardSource, /href="logo-redrawn\.svg"/);
  assert.doesNotMatch(shareCardSource, /logo-redrawn-night\.svg/);
  assert.match(shareCardSource, /fill="#ffffff"/);
  assert.doesNotMatch(home + catalogPage + aboutPage + journalPage, /https:\/\/anton-gorokhovatsky\.github\.io\/seledkin\//);
  assert.ok(home.includes(`"url": "${root}"`));
  assert.ok(home.includes(`"image": "${image}"`));
});

test("search engines receive every public page including full journal articles", () => {
  const root = "https://ks.fish/";
  assert.match(robots, /^User-agent: \*\nAllow: \/\n/m);
  assert.ok(robots.includes(`Sitemap: ${root}sitemap.xml`));
  assert.match(sitemap, /<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
  assert.ok(sitemap.includes(`<loc>${root}</loc>`));
  assert.ok(sitemap.includes(`<loc>${root}catalog/</loc>`));
  assert.ok(sitemap.includes(`<loc>${root}journal/</loc>`));
  assert.ok(sitemap.includes(`<loc>${root}about/</loc>`));
  assert.ok(sitemap.includes(`<loc>${root}recipes/</loc>`));
  assert.equal((sitemap.match(/<url>/g) ?? []).length, 5 + journalEntries.length);
  for (const entry of journalEntries) assert.ok(sitemap.includes(`<loc>${root}${editorialPath(entry.id)}</loc>`));
});

test("the custom domain is consistent across all pages and the deployment artifact", async () => {
  assert.equal((await readFile(new URL("../CNAME", import.meta.url), "utf8")).trim(), "ks.fish");
  for (const [html, path] of [[home, ""], [catalogPage, "catalog/"], [aboutPage, "about/"], [journalPage, "journal/"]]) {
    assert.ok(html.includes(`<link rel="canonical" href="https://ks.fish/${path}" />`));
    assert.ok(html.includes(`<meta property="og:url" content="https://ks.fish/${path}" />`));
    assert.doesNotMatch(html, /https:\/\/anton-gorokhovatsky\.github\.io\/seledkin\//);
  }
  const workflow = await readFile(new URL("../.github/workflows/pages.yml", import.meta.url), "utf8");
  assert.ok(workflow.includes("pnpm run package:site"));
  assert.ok(workflow.includes("PLAYWRIGHT_SITE_DIR: _site"));
  assert.ok(workflow.indexOf("Package static files") < workflow.indexOf("Verify customer journeys"));
  const packager = await readFile(new URL("../scripts/package-site.mjs", import.meta.url), "utf8");
  assert.match(packager, /"CNAME"/);
});
