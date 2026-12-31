import { catalogVisibleSize, currentPrice } from "../helpers/catalog.mjs";
import { recipeForEntry } from "../../scripts/recipe-content.mjs";
import { test, expect } from "@playwright/test";
import { stubStoreMap } from "./map-fixture.mjs";
import { readFileSync } from "node:fs";

const journal = JSON.parse(readFileSync(new URL("../../content/journal.json", import.meta.url), "utf8")).filter(entry => !recipeForEntry(entry.id));

test("a selling journal story leads to its exact current product and order list @catalog @journal", async ({ page }, testInfo) => {
  await page.goto("journal/702/");
  const current = page.getByRole("region", { name: "Из этой записи", exact: true });
  await expect(current.locator("strong")).toHaveText(currentPrice("prepared-fish-012"));
  const product = current.getByRole("link", { name: "Рулет из брюшков осетра", exact: true });
  await current.scrollIntoViewIfNeeded();
  await product.focus();
  await expect(product).toBeFocused();
  await page.screenshot({ path: testInfo.outputPath("journal-current-product.png") });
  await product.press("Enter");
  await expect(page).toHaveURL(/catalog\/\?product=prepared-fish-012#product-prepared-fish-012$/);
  const row = page.locator("#product-prepared-fish-012");
  await expect(row.getByRole("heading")).toBeInViewport();
  await expect(row.locator("strong")).toHaveText(currentPrice("prepared-fish-012"));
  await expect(row.locator(".catalog-product-facts")).toHaveText("Горячего копчения · Упаковка 250–350 г");
  await row.getByRole("button", { name: /^В список заказа:/ }).press("Enter");
  const list = page.locator("#order-list");
  await expect(list.getByRole("textbox", { name: /Вес.*Рулет из брюшков осетра/ })).toBeVisible();
  const draft = new URL(await list.getByRole("link", { name: "Открыть список в WhatsApp" }).getAttribute("href")).searchParams.get("text");
  expect(draft).toMatch(/Рулет из\s+брюшков осетра/);
  expect(draft).toContain(currentPrice("prepared-fish-012"));
  await page.goBack();
  await expect(current).toBeVisible();
  for (const [id, target] of [[697, "eel-rillettes"], [698, "caspian-herring"], [711, "caspian-herring"], [715, "pacific-salted-herring"]]) {
    await page.goto(`journal/${id}/`);
    const firstProduct = page.locator(".recipe-current .meal-product h3 a").first();
    await expect(firstProduct).toBeVisible();
    await expect(firstProduct).toHaveAttribute("href", `../../catalog/?product=${target}#product-${target}`);
  }
  await page.goto("journal/703/");
  const vendace = page.getByRole("region", { name: "Из этой записи", exact: true });
  await expect(vendace.locator("strong")).toHaveText(currentPrice("smoked-vendace"));
  await vendace.getByRole("link", { name: "Ряпушка холодного копчения", exact: true }).press("Enter");
  await expect(page).toHaveURL(/catalog\/\?product=smoked-vendace#product-smoked-vendace$/);
  const vendaceRow = page.locator("#product-smoked-vendace");
  await expect(vendaceRow.getByRole("heading")).toBeInViewport();
  await expect(vendaceRow.locator("strong")).toHaveText(currentPrice("smoked-vendace"));
  await vendaceRow.getByRole("button", { name: /^В список заказа:/ }).press("Enter");
  for (const name of ["Скопировать и открыть Телеграм", "Открыть список в WhatsApp"]) {
    const draft = new URL(await list.getByRole("link", { name, exact: true }).getAttribute("href")).searchParams.get("text");
    expect(draft).toMatch(/Ряпушка\s+холодного\s+копчения/);
    expect(draft).toContain(currentPrice("smoked-vendace"));
  }
});

test("an empty category search can broaden without losing the query or browser history @catalog", async ({ page }, testInfo) => {
  await page.goto("catalog/");
  const search = page.getByRole("searchbox", { name: "Найти товар" });
  await search.fill("креветки вареные");
  await expect(page.locator(".catalog-product:visible")).toHaveCount(1);
  await page.locator("[data-catalog-select]").selectOption("caviar");
  await expect(page.locator("[data-catalog-empty-message]")).toHaveText("В категории «Икра» совпадений нет.");
  await expect(page.locator("[data-catalog-order-title]")).toHaveText("Помочь с выбором?");
  const broaden = page.getByRole("button", { name: "Искать во всём каталоге" });
  await broaden.press("Enter");
  await expect(search).toHaveValue("креветки вареные");
  await expect(search).toBeFocused();
  await expect(page.locator(".catalog-product:visible")).toHaveCount(1);
  await expect(page.locator(".catalog-product:visible")).toContainText("В/м — варёно-мороженый продукт");
  expect(new URL(page.url()).searchParams.get("category")).toBeNull();
  await expect(page.locator("[data-catalog-order-title]")).toHaveText("Нашли нужное?");
  await page.goBack();
  await expect(search).toHaveValue("креветки вареные");
  await expect(page.locator("[data-catalog-select]")).toHaveValue("caviar");
  await expect(broaden).toBeVisible();
  await page.locator("[data-catalog-reset]").click();
  await expect(search).toHaveValue("");
  await expect(page.locator(".catalog-product:visible")).toHaveCount(catalogVisibleSize);
  await search.fill("такойрыбынет");
  await expect(page.locator("[data-catalog-empty]")).toBeVisible();
  await expect(broaden).toBeHidden();
  // Journal matches do not conceal recovery from a selected product category.
  await search.fill("риет");
  await page.locator("[data-catalog-select]").selectOption("caviar");
  await expect(broaden).toBeVisible();
  await expect(page.locator("[data-journal-result]:visible")).toHaveCount(1);
  await page.setViewportSize({ width: 320, height: 800 });
  for (const [mode, content] of [
    ["text", "html { font-size:200% !important; }"],
    ["spacing", "* { line-height:1.5 !important; letter-spacing:.12em !important; word-spacing:.16em !important; } p { margin-bottom:2em !important; }"],
  ]) {
    const style = await page.addStyleTag({ content });
    // Style injection can resolve before its new geometry and font demand are
    // rendered. Focus must use the enlarged layout, not the previous frame.
    await page.evaluate(async () => {
      const frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      await frame();
      await document.fonts.ready;
      await frame();
    });
    await search.focus();
    await broaden.focus();
    await expect(broaden).toBeFocused();
    await expect(broaden).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
    const bounds = await broaden.boundingBox();
    expect(bounds.width).toBeGreaterThanOrEqual(44);
    expect(bounds.height).toBeGreaterThanOrEqual(44);
    await page.screenshot({ path: testInfo.outputPath(`recovery-${mode}.png`) });
    await style.evaluate(node => node.remove());
  }
});

test("homepage prices continue to the exact package and delivery terms stay beside the order @catalog @delivery", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-20T14:00:00Z"));
  await page.goto("#prices");
  await page.locator(".price-preview").getByRole("link", { name: "Чёрная икра" }).click();
  await expect(page.locator(".catalog-product:visible")).toHaveCount(1);
  const product = page.locator(".catalog-product:visible");
  await expect(product).toHaveAttribute("id", "product-caviar-001");
  await expect(product.locator("strong")).toHaveText(currentPrice("caviar-001"));
  await expect(page.locator(".catalog-order-delivery")).toContainText("Доставка по Москве в пределах МКАД — 490 ₽, без минимальной суммы заказа.");
  await page.getByRole("link", { name: "Условия доставки", exact: true }).click();
  await expect(page).toHaveURL(/\/#delivery$/);
  await expect(page.locator(".delivery-waybill__price")).toHaveText("490 ₽");
  await expect(page.locator("#delivery .delivery-source__lead")).toHaveText("Мы доставляем нашу продукцию домой или в офис в течение двух часов.");
  await expect(page.locator("#delivery .delivery-waybill__area")).toHaveText("Москва, в пределах МКАД");
  await expect(page.locator("#delivery [data-shop-delivery-through] .delivery-source__terms")).toHaveText("Минимальной суммы заказа нет, это удобно.");
});

test("catalog separates dated journal matches from current price rows @catalog", async ({ page }) => {
  await page.goto("catalog/");
  const search = page.getByRole("searchbox", { name: "Найти товар" });
  for (const [query, count] of [["тунец", 4], ["щука", 2], ["слабосоленая", 3]]) {
    await search.fill(query);
    await expect(page.locator(".catalog-product:visible")).toHaveCount(count);
  }
  await search.fill("эталонная");
  await expect(page.locator(".catalog-product:visible")).toHaveCount(0);
  await expect(page.locator("[data-catalog-empty]")).toBeHidden();
  await expect(page.locator("[data-journal-result]:visible")).toHaveCount(2);
  await expect(page.locator("[data-catalog-count]")).toHaveText("В каталоге нет совпадений · Из журнала: 2");
  const datedMatch = page.locator("#journal-entry-699:visible");
  await expect(datedMatch.locator("time")).toHaveAttribute("datetime", "2026-10-01");
  await datedMatch.locator("a").click();
  await expect(page).toHaveURL(/journal\/699\/$/);
  await expect(page.locator(".ship-log-entry__body")).toContainText("Килограмм, как и раньше");
  await page.goBack();
  await expect(search).toHaveValue("эталонная");
  await search.fill("такойрыбынет");
  await expect(page.locator("[data-catalog-empty]")).toBeVisible();
  await expect(page.locator("[data-catalog-journal]")).toBeHidden();
  await page.locator("[data-catalog-reset]").click();
  await expect(page.locator(".catalog-product:visible")).toHaveCount(catalogVisibleSize);
  await expect(page.locator("[data-catalog-journal]")).toBeHidden();
});

test("the five lead photographs continue into the album and complete, accessible stories", { tag: "@journal" }, async ({ page }, testInfo) => {
  await page.goto("journal/");
  await expect(page.locator(".journal-index-entry")).toHaveCount(journal.length);
  await expect(page.locator(".ship-log-entry__body")).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);
  await expect(page.locator(".atlas-record")).toHaveCount(5);
  await expect(page.locator(".atlas-record__number")).toHaveCount(0);
  await expect(page.locator(".album-photo")).toHaveCount(journal.length - 5);
  await expect(page.locator(".album-quote")).toHaveCount(journal.slice(5).filter(entry => entry.albumQuote).length);
  for (const [width, enlarged] of [[1440, false], [768, false], [390, false], [320, true]]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("journal/");
    if (enlarged) await page.addStyleTag({ content: "html { font-size:200% !important; } p { line-height:1.5 !important; margin-bottom:2em !important; } * { letter-spacing:0.12em !important; word-spacing:0.16em !important; }" });
    await page.evaluate(() => document.fonts.ready);
    const overflow = await page.evaluate(() => ({
      excess: document.documentElement.scrollWidth - innerWidth,
      textOverflow: [...document.querySelectorAll('main *')].flatMap(element => [...element.childNodes].filter(node => node.nodeType === Node.TEXT_NODE && node.textContent.trim()).flatMap(node => {
        const range = document.createRange(); range.selectNodeContents(node);
        return [...range.getClientRects()].filter(rect => rect.right > innerWidth + 1).map(rect => ({ tag: element.tagName, cls: element.className, text: node.textContent.slice(0, 100), right: rect.right }));
      })),
      elements: [...document.querySelectorAll('main *')].filter(el => {
        const r = el.getBoundingClientRect(); return r.width > 0 && r.right > innerWidth + 1;
      }).map(el => ({ tag: el.tagName, cls: el.className, text: el.textContent.slice(0, 90) })),
    }));
    expect(overflow.excess, JSON.stringify({ width, enlarged, elements: overflow.elements, text: overflow.textOverflow })).toBeLessThanOrEqual(1);
    if (width === 1440 || width === 390) {
      await page.screenshot({ path: testInfo.outputPath(`journal-${width}.png`) });
    }
    if (enlarged) {
      await page.locator('.atlas-record h2').first().scrollIntoViewIfNeeded();
      await page.screenshot({ path: testInfo.outputPath('journal-320-enlarged.png') });
    }
    const album = await page.locator(".album-row").evaluateAll(rows => rows.map(row => [...row.children].map(child => {
      const image = child.querySelector("img").getBoundingClientRect();
      const caption = child.querySelector("time").getBoundingClientRect();
      return { width: image.width, height: image.height, top: image.top, gap: caption.top - image.bottom };
    })));
    expect(album.flat().every(({ gap }) => gap >= 0)).toBe(true);
    if (width === 1440) {
      for (const row of album) {
        expect([2, 3]).toContain(row.length);
        for (const frame of row) {
          expect(Math.abs(frame.height - row[0].height)).toBeLessThan(2);
          expect(Math.abs(frame.top - row[0].top)).toBeLessThan(1);
        }
      }
    } else if (width === 390) {
      const photos = album.flat();
      expect(photos.some(frame => frame.width > width * .7)).toBe(true);
      expect(photos.some((frame, i) => i && frame.top === photos[i - 1].top)).toBe(true);
    } else if (enlarged) {
      const photos = album.flat();
      expect(photos.every((frame, i) => !i || frame.top > photos[i - 1].top)).toBe(true);
    }
    for (const photo of await page.locator(".journal-index-entry img").all()) {
      await photo.scrollIntoViewIfNeeded();
      const frame = await photo.evaluate(async image => {
        await image.decode();
        return { rendered: image.clientWidth / image.clientHeight, original: image.naturalWidth / image.naturalHeight, fit: getComputedStyle(image).objectFit };
      });
      expect(frame.fit).not.toBe("cover");
      expect(Math.abs(frame.rendered - frame.original)).toBeLessThan(.02);
    }
  }
  const recent = page.locator(".atlas-record > a").first();
  await recent.focus();
  await expect(recent).toBeFocused();
  await expect(recent).toBeInViewport();
  await recent.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/journal/${journal[0].id}/$`));
  for (const path of [`journal/${journal[0].id}/`, "journal/683/"]) {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto(path);
    await page.addStyleTag({ content: "html { font-size:200% !important; } p { line-height:1.5 !important; margin-bottom:2em !important; } * { letter-spacing:0.12em !important; word-spacing:0.16em !important; }" });
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
    const photo = page.locator(".journal-story > img");
    expect(await photo.evaluate(image => getComputedStyle(image).objectFit)).not.toBe("cover");
    const inquiry = page.locator(".ship-log-entry__actions a").first();
    await inquiry.focus();
    await expect(inquiry).toBeFocused();
    await expect(inquiry).toBeInViewport();
    await expect(page.locator("h1")).toHaveCount(1);
    await expect(page.locator(".ship-log-entry__meta")).not.toContainText("Запись №");
  }
});

test("analytics reports intent once, ignores social reading, and excludes arbitrary search text @analytics", async ({ page, baseURL }) => {
  // Route the public host to local static files; replace only the vendor tag with
  // an in-memory recorder so QA cannot pollute the production counter.
  await page.addInitScript(() => Object.defineProperty(navigator, "webdriver", { get: () => false }));
  // Clipboard behavior has its own order tests. Here the completed desktop
  // handoff must report one intent and leave the analytics recorder available.
  await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { value: { async writeText() {} } }));
  await page.route("https://t.me/+79166751452?**", route => route.fulfill({ status: 204 }));
  await page.route("https://ks.fish/**", async route => {
    const url = new URL(route.request().url());
    const response = await page.request.get(new URL(`${url.pathname}${url.search}`, baseURL).href);
    await route.fulfill({ response });
  });
  await stubStoreMap(page);
  await page.route("https://mc.yandex.ru/**", route => route.fulfill({ contentType: "application/javascript", body: "window.goalCalls=[]; window.ym=(...args)=>window.goalCalls.push(args);" }));
  await page.goto("https://ks.fish/catalog/");
  await expect.poll(() => page.evaluate(() => Array.isArray(window.goalCalls))).toBe(true);
  const search = page.locator("[data-catalog-search]");
  await search.fill("филе тунца");
  await search.press("Enter");
  await expect.poll(() => page.evaluate(() => window.goalCalls.filter(call => call[2] === "catalog_search").length)).toBe(1);
  await page.locator(".catalog-product:visible summary").click();
  await expect.poll(() => page.evaluate(() => window.goalCalls.filter(call => call[2] === "product_select").length)).toBe(1);
  await page.evaluate(() => document.addEventListener("click", event => { if(event.target.closest('a[href^="https://t.me"],a[href^="https://wa.me"]')) event.preventDefault(); }));
  await page.locator('.catalog-product:visible a[href^="https://t.me"]').click();
  await expect.poll(() => page.evaluate(() => window.goalCalls.filter(call => call[2] === "order_click")[0]?.[3])).toMatchObject({channel:"telegram",context:"catalog",product:"Филе тунца"});
  await search.fill("эталонная");
  await search.blur();
  await expect.poll(() => page.evaluate(() => window.goalCalls.filter(call => call[2] === "catalog_search_empty").length)).toBe(1);
  const calls = await page.evaluate(() => window.goalCalls.filter(call => call[1] === "reachGoal"));
  expect(calls.filter(call => call[2] === "catalog_search")).toHaveLength(2);
  expect(JSON.stringify(calls)).not.toContain("эталонная");
  const journalMatches = await page.locator("[data-journal-result]:visible").count();
  expect(journalMatches).toBeGreaterThan(0);
  expect(calls.find(call => call[2] === "catalog_search_empty")[3]).toMatchObject({
    schema: 2, products: 0, journal: journalMatches, total_products: 0, result: "journal_only",
  });
  await page.getByRole("link",{name:"Телеграм-канал",exact:true}).click();
  expect(await page.evaluate(() => window.goalCalls.filter(call => call[2] === "order_click").length)).toBe(1);
  await page.goto("https://ks.fish/#contacts");
  // Loading the always-active map is not an intentional route request.
  expect(await page.evaluate(() => window.goalCalls.filter(call => call[2] === "map_open").length)).toBe(0);
  // Cancel the external navigation after the document's analytics listener,
  // regardless of module loading order. The fixture must not cancel the intent.
  await page.evaluate(() => window.addEventListener("click", event => { if(event.target.closest('a[href^="https://yandex.ru/maps/"]')) event.preventDefault(); }));
  await page.getByRole("link", { name: "Открыть в Яндекс Картах" }).click();
  // Wait for event delivery in WebKit; retain the exact-once assertion.
  await expect.poll(() => page.evaluate(() => window.goalCalls.filter(call => call[2] === "map_open").length)).toBe(1);
});

test("blocking analytics leaves shopping and navigation usable @analytics", async ({ page }) => {
  await page.route("**/assets/analytics.js*", route => route.abort());
  await page.goto("catalog/");
  await page.locator("[data-catalog-search]").fill("икра щуки");
  await expect(page.locator(".catalog-product:visible")).toHaveCount(1);
  await page.locator(".catalog-product:visible summary").click();
  await expect(page.locator('.catalog-product:visible a[href^="https://t.me"]')).toBeVisible();
  await page.locator("[data-menu-toggle]").click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-menu-toggle]")).toBeFocused();
});

test("month links reach the first matching story and keep the reading place on return @journal", async ({ page }) => {
  const months = [...new Set(journal.map(entry => entry.date.slice(0, 7)))];
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("journal/");
    const nav = page.getByRole("navigation", { name: "Записи по месяцам" });
    await expect(nav.getByRole("link")).toHaveCount(months.length);
    for (const month of months) {
      const entry = journal.find(item => item.date.startsWith(month));
      const target = page.locator(`#journal-entry-${entry.id} > a`);
      await nav.locator(`[href="#m-${month}"]`).click();
      await expect(target).toBeFocused();
      await expect(target.locator("img")).toBeInViewport();
    }
    const destination = page.url();
    const last = page.locator(`#m-${months.at(-1)}`);
    await last.press("Enter");
    await expect(page.locator(".journal-story time").first()).toHaveAttribute("datetime", journal.find(item => item.date.startsWith(months.at(-1))).date);
    await page.goBack();
    await expect(page).toHaveURL(destination);
    await expect(last.locator("img")).toBeInViewport();
    await page.reload();
    await expect(last.locator("img")).toBeInViewport();
    const end = page.getByRole("navigation", { name: "Журнал на сайте и в соцсетях" });
    const links = end.getByRole("link");
    await expect(links).toHaveText(["К свежим записям", "Читать весь журнал в Телеграме", "Ранние записи в Facebook"]);
    const [intro, ...actions] = await end.locator("p, a").evaluateAll(nodes => nodes.map(node => {
      const { x, y, right, bottom } = node.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(node.firstChild);
      const label = range.getBoundingClientRect();
      const style = getComputedStyle(node);
      return { x, y, right, bottom, href: node.getAttribute("href"),
        gap: node.querySelector("svg")?.getBoundingClientRect().x - label.right, intended: parseFloat(style.columnGap),
        textHeight: label.height, lineHeight: parseFloat(style.lineHeight) };
    }));
    expect(actions.map(item => item.href)).toEqual(["#journal", "https://t.me/kapitanseledkin", "https://www.facebook.com/kapitanseledkin"]);
    for (const item of actions) {
      expect(item.textHeight).toBeLessThanOrEqual(item.lineHeight + 1);
      expect(Math.abs(item.gap - item.intended)).toBeLessThan(2);
    }
    expect(actions[0].y).toBeGreaterThanOrEqual(intro.bottom);
    expect(actions[0].x).toBeCloseTo(intro.x, 0);
    for (const [index, item] of actions.slice(1).entries()) {
      if (width === 1440) {
        expect(item.y).toBeCloseTo(actions[0].y, 0);
        expect(item.x - actions[index].right).toBeGreaterThanOrEqual(16);
      } else {
        expect(item.x).toBeCloseTo(intro.x, 0);
        expect(item.y).toBeGreaterThanOrEqual(actions[index].bottom - 1);
      }
    }
    await links.first().click();
    await expect(page.locator("#journal-title")).toBeInViewport();
    await page.getByRole("link", { name: "Ранее в журнале", exact: true }).click();
    await expect(page.locator(".album-photo img").first()).toBeInViewport();
  }
});

test("a product shows the stories that name this exact item and a clear route back to the catalog @catalog @journal", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("journal/687/");
  await page.locator('.recipe-current a[href*="product=sturgeon-soup"]').click();
  const reset = page.getByRole("button", { name: "Весь каталог", exact: true });
  const soup = page.locator("#product-sturgeon-soup");
  await expect(soup).toBeFocused();
  await expect(soup).toBeInViewport({ ratio: 1 });
  await expect(reset).toBeInViewport({ ratio: 1 });
  await expect(reset).toBeVisible();
  await expect.poll(() => reset.evaluate(button => {
    const r = button.getBoundingClientRect();
    return [r.left + 4, r.right - 4].every(x => button.contains(document.elementFromPoint(x, r.top + r.height / 2)));
  })).toBe(true);
  await page.locator("#journal-entry-687 a").click();
  await expect(page).toHaveURL(/\/journal\/687\/$/);
  await page.goBack();
  await expect(soup).toBeVisible();
  await reset.click();
  await expect(page.getByRole("searchbox")).toHaveValue("");
  await expect(page.locator("[data-catalog-journal]")).toBeHidden();
  await page.goBack();
  await expect(page.locator("#journal-entry-687")).toBeVisible();
  await page.goto("catalog/?product=prepared-fish-004");
  await expect(page.locator("#journal-entry-711")).toBeVisible();
  await expect(page.locator("#journal-entry-702")).toBeHidden();
});

test("a journal story leads to the main ingredient's advice and recipe without changing the original @journal @recipes", async ({ page }) => {
  await page.goto("journal/712/");
  const reading = page.getByRole("complementary", { name: "Рецепты и советы Олега" });
  for (const [title, path] of [["Как выбрать палтуса", "588"], ["Стейки палтуса", "375"]]) {
    const next = reading.getByRole("link", { name: title, exact: true });
    await next.press("Enter");
    await expect(page).toHaveURL(new RegExp("/recipes/" + path + "/$"));
    await expect(page.locator("main h1")).toHaveText(title);
    await page.goBack();
    await expect(reading).toBeVisible();
  }
  await page.goto("journal/710/");
  await expect(page.locator(".journal-reading a")).toHaveAttribute("href", "../../recipes/facebook-2018-02-16-herring/");
});

test("short screens land below the fixed menu on the product or the requested order @catalog", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 330 });
  await page.goto("catalog/?product=sturgeon-soup#product-sturgeon-soup");
  const product = page.locator("#product-sturgeon-soup");
  await expect(product).toBeFocused();
  await expect(product).toBeInViewport({ ratio: 1 });
  const menu = page.locator("[data-menu-toggle]:visible");
  const underMenu = async () => {
    const { y, height } = await menu.boundingBox();
    return y + height;
  };
  const reset = page.locator("[data-catalog-reset]");
  await expect(reset).toBeInViewport({ ratio: 1 });
  expect((await reset.boundingBox()).y).toBeGreaterThanOrEqual(await underMenu());
  await expect(page.locator(".catalog-category-header:visible")).toBeInViewport({ ratio: 1 });
  await reset.focus();
  await expect(reset).toBeInViewport({ ratio: 1 });
  await page.goto("catalog/?product=caviar-004#order-caviar-004");
  const order = page.locator("#order-caviar-004");
  await expect(order).toBeFocused();
  await expect(order).toBeInViewport({ ratio: 1 });
  expect((await order.boundingBox()).y).toBeGreaterThanOrEqual(await underMenu());
});
