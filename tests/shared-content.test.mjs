import { currentPrice, linkedPrice } from "./helpers/catalog.mjs";
import { editorialPath, recipeForEntry } from "../scripts/recipe-content.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { entries, journalEntries, homeJournalEntries, mobileHomeEntries, selectHomeEntries, resolveHomeProduct, renderMobileHero, renderJournal, renderJournalAtlas, renderMenu, renderFooter, renderTheme, renderJournalPage } from "../scripts/site-content.mjs";
import { checkHomePreviews } from "../scripts/check-editorial-release.mjs";
import { isSocialTagRow } from "./helpers/editorial-prose.mjs";

test("every approved mobile candidate resolves to a current exact product and its source photo", () => {
  for (const entry of entries.filter(entry => entry.mobileHero.eligible)) {
    const { product } = resolveHomeProduct(entry);
    const html = renderMobileHero([entry]);
    assert.ok(product.price, String(entry.id));
    assert.ok(html.includes(`data-product-id="${product.id}"`), String(entry.id));
    assert.ok(html.includes(`data-source-image="assets/${entry.image}"`), String(entry.id));
  }
  const mixed = entries.find(entry => entry.catalogProductIds?.length > 1);
  assert.throws(() => resolveHomeProduct({ ...mixed, mobileHero: { eligible: true }, heroOrderName: "товар" }), /needs a current product/);
  const explicit = { ...mixed, mobileHero: { eligible: true, productId: mixed.catalogProductIds[1] }, heroOrderName: "товар" };
  assert.equal(resolveHomeProduct(explicit).product.id, mixed.catalogProductIds[1]);
});

test("both committed homepages use fresh source records according to their explicit scenarios", () => {
  const desktopIds = homeJournalEntries.map(entry => entry.catalogProductIds?.[0]).filter(Boolean);
  const mobileIds = mobileHomeEntries.map(entry => resolveHomeProduct(entry).product.id);
  assert.equal(homeJournalEntries.length, 5);
  assert.equal(mobileHomeEntries.length, 5);
  assert.equal(new Set(desktopIds).size, desktopIds.length);
  assert.equal(new Set(mobileIds).size, mobileIds.length);
  const first = mobileHomeEntries[0];
  const preferred = { ...first, id: 99997, date: "2099-01-01" };
  const excluded = { ...preferred, id: 99998, date: "2099-01-02", homeJournal: false,
    mobileHero: { eligible: false, reason: "A second photograph of the same product" } };
  const distinct = selectHomeEntries([excluded, preferred, ...entries]);
  for (const selection of [distinct.desktop, distinct.mobile]) {
    assert.equal(selection.length, 5);
    assert.equal(selection[0].id, preferred.id);
    assert.ok(!selection.some(entry => entry.id === first.id || entry.id === excluded.id));
  }
  const recipeEntry = entries.find(entry => recipeForEntry(entry.id));
  const promoted = selectHomeEntries(entries.map(entry => entry === recipeEntry ? { ...entry, date: "2099-01-01", mobileHero: { eligible: true, reason: "A suitable product photograph within a recipe" } } : entry));
  assert.equal(promoted.mobile[0].id, recipeEntry.id);
  assert.ok(!promoted.desktop.some(entry => entry.id === recipeEntry.id));
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  checkHomePreviews(html);
  const stale = html.replace(`data-journal-id="${first.id}"`, 'data-journal-id="stale-mobile-record"');
  assert.throws(() => checkHomePreviews(stale), /Mobile homepage selection is stale/);
  const oldPhoto = html.replace(/(<!-- shared:mobile-hero:start -->[\s\S]*?data-source-image=")[^"]+/, '$1assets/stale-photo.jpg');
  assert.throws(() => checkHomePreviews(oldPhoto), /Mobile photo differs/);
  const future = { ...first, id: 99999 };
  assert.match(renderMobileHero([future]), /data-journal-id="99999"/);
  assert.match(renderJournal([future], "hero"), /data-entry-id="99999"/);
  assert.throws(() => renderMobileHero([{ ...future, catalogProductIds: [] }]), /needs a current product/);
  const desktopOnly = { ...future, date: "2099-01-01", mobileHero: { eligible: false, reason: "A shop story without a single product photograph" } };
  const selected = selectHomeEntries([desktopOnly, ...entries]);
  assert.equal(selected.desktop[0].id, future.id);
  assert.equal(selected.mobile[0].id, first.id);
  assert.throws(() => selectHomeEntries([{ ...future, mobileHero: undefined }]), /Review mobile homepage suitability/);
  const story = renderJournal([{ ...desktopOnly, editorialOnly: true, product: undefined, catalogProductIds: [], body: "<p>История лавки.</p>" }], "article");
  assert.ok(story.includes("Написать Олегу"));
  assert.ok(!story.includes("undefined"));
});

test("a photographed product leaves other products mentioned in its article eligible for desktop cards", () => {
  const selection = entries.filter(entry => [709, 706, 704, 700].includes(entry.id));
  const { desktop } = selectHomeEntries(selection);
  assert.deepEqual(desktop.map(entry => entry.id), [709, 706, 700]);
});

test("asset links leave versioning to the publication step", () => {
  for (const path of ["index.html", "catalog/index.html", "about/index.html", "journal/index.html", "404.html", ...entries.map(entry => `${editorialPath(entry.id)}index.html`)]) {
    assert.match(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"), /href="(?:\.\.\/)*assets\/styles\.css"/,
      "asset versions are assigned to the publication rather than edited by hand");
  }
});

test("every page initializes analytics once through the guarded shared module", () => {
  for (const path of ["index.html", "catalog/index.html", "about/index.html", "journal/index.html", "404.html", ...entries.map(entry => `${editorialPath(entry.id)}index.html`)]) {
    const html = readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
    assert.equal((html.match(/src="[^"]*assets\/analytics\.js"/g) ?? []).length, 1, path);
    assert.ok(!html.includes("mc.yandex.ru"), `Unconditional counter in ${path}`);
  }
});

test("one journal edit propagates to all views without shortening its prose", () => {
  assert.equal(new Set(entries.map(entry => entry.id)).size, entries.length);
  const changed = { ...journalEntries[0], title: "Проверка общего заголовка", product: "Проверка продукта" };
  for (const html of [renderJournalAtlas([changed]), ...["hero", "preview", "search"].map(view => renderJournal([changed], view))]) {
    assert.ok(html.includes(changed.title));
    assert.ok(html.includes(`${changed.id}/`));
    assert.ok(html.includes(changed.image));
  }
  const archive = renderJournal([changed], "article");
  for (const line of changed.body.split("\n").filter(line => !isSocialTagRow(line) && !line.includes('class="journal-source-signature"'))) assert.ok(archive.includes(line));
  const inquiryUrl = archive.match(/href="(https:\/\/t\.me\/[^"]+\?text=[^"]+)"/)?.[1];
  assert.ok(inquiryUrl);
  assert.ok(new URL(inquiryUrl).searchParams.get("text")?.includes(changed.product));
});

test("shared navigation keeps page-specific routes and the same contact information", () => {
  for (const [page, root] of [["home", ""], ["catalog", "../"], ["about", "../"], ["journal", "../"]]) {
    const menu = renderMenu(page, root);
    const footer = renderFooter(page, root);
    assert.ok(menu.includes(`href="${root}#contacts"`));
    assert.ok(footer.includes(`href="${root}catalog/"`));
    assert.ok(menu.includes("data-menu-close"));
    assert.ok([menu, footer].every(html =>
      html.replace(/&shy;|\u00ad/g, "").includes("Университет")));
    assert.equal((menu.match(/aria-current="page"/g) ?? []).length, page === "home" ? 0 : 1);
  }
  assert.ok(renderTheme("404").includes("base.href"));
  assert.ok(renderTheme("home").includes("posterPreload"));
  assert.ok(!renderTheme("catalog").includes("posterPreload"));
});

test("@prices every story is shareable and preserves author text outside approved old contact tails and social tag rows", () => {
  for (const entry of entries) {
    const page = renderJournalPage(entry);
    assert.ok(page.includes(`rel="canonical" href="https://ks.fish/${editorialPath(entry.id)}"`));
    assert.ok(page.includes(`property="og:image" content="https://ks.fish/assets/${entry.image}"`));
    assert.equal((page.match(/<h1\b/g) ?? []).length, 1);
    let displayedBody = entry.body;
    if ([681, 700].includes(entry.id)) {
      const archivedPrice = '<span class="journal-historical-price">Банка 250 г стоит 4 990 ₽.</span>';
      assert.ok(entry.body.includes(archivedPrice));
      const id = entry.id === 681 ? "coho-roe-2026" : "trout-roe";
      const body = page.match(/<div class="ship-log-entry__body">([\s\S]*?)<\/div>/)?.[1];
      assert.ok(body && !body.includes("4 990"), `Archived amount visible in ${entry.id}`);
      assert.equal(linkedPrice(page, id), currentPrice(id));
      assert.ok(page.includes(`href="https://t.me/kapitanseledkin/${entry.id}"`));
      displayedBody = entry.body.replace(archivedPrice + " ", "").replace(" " + archivedPrice, "");
    }
    const lines = displayedBody.split("\n");
    const contactStart = !!recipeForEntry(entry.id)
      ? lines.findIndex(line => /Заказы принимаются только|class="journal-historical-contacts"/.test(line)) : -1;
    const authorLines = contactStart < 0 ? lines : lines.slice(0, contactStart);
    for (const line of authorLines.filter(line => !isSocialTagRow(line) && !line.includes('class="journal-source-signature"'))) assert.ok(page.includes(line), `Lost author line in ${entry.id}`);
    if (contactStart >= 0) {
      assert.ok(!page.includes("Заказы принимаются только"), `Outdated ordering conditions in ${entry.id}`);
      assert.ok(!page.includes('class="journal-historical-contacts"'), `Outdated contact tail in ${entry.id}`);
      const source = (entry.source?.url ?? `https://t.me/kapitanseledkin/${entry.id}`).replaceAll("&", "&amp;");
      assert.ok(page.includes(`href="${source}"`), "The complete original stays linked");
    }
  }
});

test("the album keeps dates, original opening quotations and month destinations when the first five rotate", () => {
  const future = { ...journalEntries[0], id: 99998, date: "2027-01-01" };
  for (const list of [journalEntries, [future, ...journalEntries], journalEntries.slice(0, 6)]) {
    const html = renderJournalAtlas(list);
    assert.deepEqual([...html.matchAll(/id="journal-entry-(\d+)"/g)].map(m => Number(m[1])), list.map(entry => entry.id));
    const months = [...new Set(list.map(entry => entry.date.slice(0, 7)))];
    if (months.length > 1) {
      assert.deepEqual([...html.matchAll(/href="#m-([\d-]+)"/g)].map(m => m[1]), months);
      for (const month of months) {
        const first = list.find(entry => entry.date.startsWith(month));
        assert.ok(html.includes(`id="m-${month}" href="${first.id}/"`));
      }
    }
    const quotes = list.slice(5).filter(entry => entry.albumQuote);
    assert.equal((html.match(/<blockquote/g) ?? []).length, quotes.length);
    for (const entry of quotes) {
      const opening = entry.body.split("</p>")[0].slice(3).replace(/<br\s*\/?>\s*/g, "<br>");
      const block = html.split(`id="journal-entry-${entry.id}"`)[1].split("</article>")[0];
      assert.ok(block.includes(`cite="${entry.id}/">«${opening.replace(/\.$/, "")}»`));
    }
    if (list[0] === future) {
      assert.match(html, /Январь\s2027/);
      assert.match(html, /Декабрь\s2026/);
    }
  }
});

test("an album ends a cycle with pairs or triples even as the next posts arrive", () => {
  for (const count of [57, 62]) {
    const list = Array.from({ length: count }, (_, index) => ({ ...journalEntries[0], id: 1000 + index }));
    const rows = renderJournalAtlas(list).split('<div class="album-row').slice(1);
    assert.ok(rows.every(row => [2, 3].includes(row.match(/<article /g).length)));
  }
});

test("each product points back to exactly the dated stories with a current link to it", () => {
  const catalog = readFileSync(new URL("../catalog/index.html", import.meta.url), "utf8");
  const results = [...catalog.matchAll(/id="journal-entry-([^"]+)"[^>]*data-journal-products="([^"]*)"/g)];
  assert.equal(results.length, journalEntries.length);
  for (const { id } of journalEntries) {
    const story = readFileSync(new URL(`../journal/${id}/index.html`, import.meta.url), "utf8");
    const group = story.match(/<section class="recipe-current"[\s\S]*?<\/section>/)?.[0] ?? "";
    const direct = [...group.matchAll(/\?product=([^#&"]+)/g)].map(match => match[1]);
    const reverse = results.find(match => match[1] === String(id));
    assert.ok(reverse, `catalog search missing story ${id}`);
    assert.deepEqual(reverse[2].split(" ").filter(Boolean), direct, `product mismatch for story ${id}`);
  }
});
