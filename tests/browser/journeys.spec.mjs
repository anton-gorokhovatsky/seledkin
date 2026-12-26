import { catalogSize, catalogCount } from "../helpers/catalog.mjs";
import { test, expect } from "@playwright/test";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { stubStoreMap } from "./map-fixture.mjs";
import { mobileHomeEntries, resolveHomeProduct } from "../../scripts/site-content.mjs";
const afishaProducts = mobileHomeEntries.map(entry => resolveHomeProduct(entry).product);
const require = createRequire(import.meta.url);

async function noOverflow(page, scenario = "") {
  const overflow = await page.evaluate(() => {
    const width = document.documentElement.scrollWidth - innerWidth;
    const elements = [];
    if (width > 1) {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        if (!node.textContent.trim() || node.parentElement.closest("[hidden],.visually-hidden,script,style")) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        const right = Math.max(...[...range.getClientRects()].map(rect => rect.right));
        if (right > innerWidth + 1) elements.push({ text: node.textContent.trim().slice(0, 60), className: node.parentElement.className, right });
      }
    }
    return { width, elements: elements.slice(0, 8) };
  });
  expect(overflow.width, `${scenario}: ${JSON.stringify(overflow.elements)}`).toBeLessThanOrEqual(1);
}

test("prices and product-specific order links survive unavailable JavaScript @catalog @prices", async ({ browser, baseURL }) => {
  for (const mode of ["disabled", "failed-module"]) {
    const context = await browser.newContext({ javaScriptEnabled: mode !== "disabled", viewport: { width: 390, height: 844 } });
    await context.route("https://mc.yandex.ru/**", route => route.abort());
    const page = await context.newPage();
    if (mode === "failed-module") await page.route("**/catalog/catalog.js*", (route) => route.abort());
    await page.goto(`${baseURL}catalog/`);
    await expect(page.locator(".catalog-product")).toHaveCount(catalogSize);
    await expect(page.locator("[data-catalog-controls]")).toBeHidden();
    await expect(page.locator("[data-catalog-count]")).toHaveText(catalogCount);
    const product = page.locator(".catalog-product").first();
    await product.locator("summary").click();
    await expect(product.locator(".catalog-product-order__channels").getByRole("link")).toHaveCount(3);
    await expect(product.getByRole("link", { name: "Позвонить", exact: true })).toHaveAttribute("href", "tel:+79166751452");
    for (const link of await product.locator('.catalog-product-order a:not([href^="tel:"])').all()) {
      const url = new URL(await link.getAttribute("href"));
      expect(url.searchParams.get("text")).toContain("Хочу заказать");
      expect(url.searchParams.get("text")).toContain("икра");
      expect(url.searchParams.get("text")).toContain("50 г");
    }
    await noOverflow(page);
    await context.close();
  }
});

test("search, category, shared URL and browser history retain the same selection @catalog", async ({ page, context }) => {
  await page.goto("catalog/");
  const search = page.locator("[data-catalog-search]");
  const count = page.locator("[data-catalog-count]");
  await search.fill("нерка");
  await expect(count).toHaveText("3 позиции");
  expect(new URL(page.url()).searchParams.get("q")).toBe("нерка");
  await page.reload();
  await expect(search).toHaveValue("нерка");
  await expect(count).toHaveText("3 позиции");
  const shared = await context.newPage();
  await shared.goto(page.url());
  await expect(shared.locator("[data-catalog-count]")).toHaveText("3 позиции");
  await shared.close();
  await page.locator("[data-catalog-select]").selectOption("seafood");
  await expect(count).toHaveText("0 позиций");
  await page.goBack();
  await expect(count).toHaveText("3 позиции");
  await expect(page.locator("[data-catalog-select]")).toHaveValue("all");
  await page.goForward();
  await expect(count).toHaveText("0 позиций");
  await page.locator("[data-catalog-reset]").click();
  await expect(count).toHaveText(catalogCount);
  await search.fill("морепродукты");
  await expect(count).toHaveText("22 позиции");
  await search.fill("НЕСУЩЕСТВУЮЩИЙ ТОВАР");
  await expect(page.locator("[data-catalog-empty]")).toBeVisible();
  await page.locator("[data-catalog-reset]").click();
  await expect(search).toBeFocused();
  await page.goto("catalog/#category-seafood");
  await expect(count).toHaveText("22 позиции");
  const summary = page.locator(".catalog-product:visible summary").first();
  await summary.focus();
  await page.keyboard.press("Enter");
  await expect(summary.locator("..").getByRole("link").first()).toBeVisible();
  await noOverflow(page);
});

test("contact anchor is clear of the menu; Escape only closes the top interaction @contacts", async ({ page }) => {
  await stubStoreMap(page);
  const advertisingWidgets = [];
  page.on("request", request => {
    if (request.url().includes("yandex.ru/map-widget/")) advertisingWidgets.push(request.url());
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("");
  await page.evaluate(() => document.fonts.ready);
  const menu = page.locator("[data-menu-toggle]");
  await menu.click();
  await page.locator('.site-menu__routes a[href="#contacts"]').click();
  const heading = await page.locator("#contacts-title").boundingBox();
  const button = await menu.boundingBox();
  expect(heading.y).toBeGreaterThan(button.y + button.height);
  await expect(page.locator("[data-map-toggle]")).toHaveCount(0);
  const frame = page.locator("#store-map-frame");
  await expect(frame).not.toHaveAttribute("aria-hidden", "true");
  const zoom = page.frameLocator("#store-map-frame").getByRole("button", { name: "Приблизить карту" });
  await expect(zoom).toBeVisible();
  await page.locator(".source-footer__details").scrollIntoViewIfNeeded();
  const scroll = await page.evaluate(() => scrollY);
  await menu.click();
  await expect(page.locator("main")).toHaveJSProperty("inert", true);
  await expect(page.getByRole("dialog").getByRole("button", { name: "Закрыть меню" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toBeFocused();
  await expect(page.locator("main")).toHaveJSProperty("inert", false);
  expect(await page.evaluate(() => scrollY)).toBeCloseTo(scroll, 0);
  expect(advertisingWidgets).toEqual([]);
  await expect(page.locator("#store-map-frame")).toHaveAttribute("src", /^assets\/store-map\.html\?/);
  await zoom.press("Escape");
  await expect(page.locator('.contacts-source__card a[href="https://yandex.ru/maps/org/1784904240/"]')).toBeFocused();
  await expect(zoom).not.toHaveAttribute("tabindex", "-1");
});

test("the mobile afisha leads directly to shopping and desktop journal controls remain stable @afisha @hero-journal", async ({ page }, testInfo) => {
  for (const [width, height] of [[320, 568], [390, 664], [390, 844], [1440, 900]]) {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.setViewportSize({ width, height });
    await page.goto("");
    await page.evaluate(() => document.fonts.ready);
    const journal = page.locator(".source-hero__journal");
    if (width < 980) {
      await expect(journal).toBeHidden();
      await expect(page.locator(".afisha")).toBeVisible();
      await expect(page.locator(".afisha__frame")).toHaveAttribute("href", new RegExp(`#product-${afishaProducts[0].id}$`));
      await expect(page.locator(".afisha__catalog")).toHaveAttribute("href", "catalog/");
      const boundary = await page.locator(".source-hero").evaluate(e => e.getBoundingClientRect().bottom);
      expect((await page.locator("#assortment").boundingBox()).y).toBeCloseTo(boundary, 0);
      if (height >= 800) await expect(page.locator(".afisha__order summary")).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: testInfo.outputPath(`hero-${width}-${height}-first.png`) });
      await noOverflow(page);
      continue;
    }
    await expect(journal).toBeVisible();
    const firstLayout = await page.evaluate(() => ({
      navY: document.querySelector('.source-hero__journal-controls').getBoundingClientRect().top + scrollY,
      widths: [...document.querySelectorAll('[data-hero-journal-card]')].map(card => card.offsetWidth),
    }));
    expect(Math.max(...firstLayout.widths) - Math.min(...firstLayout.widths)).toBeLessThanOrEqual(1);
    const counter = page.locator("[data-hero-journal-counter]");
    const center = await counter.evaluate(e => { const r = e.getBoundingClientRect(); return r.x + r.width / 2; });
    const arrowCenter = await page.locator('[data-hero-journal-next] svg').evaluate(e => { const r = e.getBoundingClientRect(); return r.x + r.width / 2; });
    for (let index = 1; index <= 5; index += 1) {
      await expect(counter).toHaveText(`${index} из 5`);
      const active = page.locator('[data-hero-journal-card][data-stack-position="0"]');
      await active.locator("img").evaluate(image => image.decode());
      await active.evaluate(element => Promise.allSettled(element.getAnimations({ subtree: true }).map(animation => animation.finished)));
      // Read one layout frame: lazy media or scrolling must not mix coordinates.
      const { box, right, row, icons, photo, product, orderActions } = await page.evaluate(() => {
        const rect = (selector) => document.querySelector(selector).getBoundingClientRect().toJSON();
        const order = document.querySelector(".hero-journal-product:not([hidden])");
        return {
          box: rect("[data-hero-journal-counter]"),
          right: rect('[data-hero-journal-next]:not([hidden]), [data-hero-journal-all]:not([hidden])'),
          icons: [...document.querySelectorAll(".source-hero__journal-navigation svg")].map(el => el.getBoundingClientRect().toJSON()).filter(r => r.width > 0),
          row: rect(".source-hero__journal-controls"),
          photo: rect('[data-hero-journal-card][data-stack-position="0"] img'),
          product: order?.getBoundingClientRect().toJSON(),
          orderActions: order ? [...order.querySelectorAll(":scope > a, :scope > button")].map(el => el.getBoundingClientRect().toJSON()) : [],
        };
      });
      if (index === 5) {
        await expect(page.locator("[data-hero-journal-all]")).toBeVisible();
        await expect(page.locator("[data-hero-journal-next]")).toBeHidden();
      } else {
        await expect(page.locator("[data-hero-journal-all]")).toBeHidden();
        await expect(page.locator("[data-hero-journal-next]")).toBeEnabled();
      }
      expect(icons).toHaveLength(2);
      if (index < 5) expect(icons[1].width).toBeCloseTo(icons[0].width, 1);
      else {
        // The final link has a visible label; its arrow follows that text.
        // The previous control remains an unlabelled navigation icon.
        const labelSize = await page.locator('[data-hero-journal-all]').evaluate(el => parseFloat(getComputedStyle(el).fontSize));
        expect(icons[1].width).toBeCloseTo(labelSize * 1.4, 1);
      }
      expect(icons[1].x + icons[1].width / 2).toBeCloseTo(arrowCenter, 0);
      expect(box.x + box.width / 2).toBeCloseTo(center, 0);
      expect(right.x).toBeGreaterThanOrEqual(box.x + box.width + 4);
      // Existing hover lifts the control by 1.28px; it must still occupy one row.
      expect(Math.abs(right.y + right.height / 2 - row.y - row.height / 2)).toBeLessThanOrEqual(2);
      // Translated DOMRects can report 43.99997 for a 44px target on Linux.
      expect(Math.round(right.height * 1000) / 1000).toBeGreaterThanOrEqual(44);
      expect(right.x + right.width).toBeLessThanOrEqual(row.x + row.width + 1);
      expect(row.x).toBeCloseTo(photo.x, 0);
      expect(row.width).toBeCloseTo(photo.width, 0);
      expect(row.y + await page.evaluate(() => scrollY)).toBeCloseTo(firstLayout.navY, 0);
      if (product) {
        expect(product.x).toBeCloseTo(photo.x, 0);
        expect(product.width).toBeCloseTo(photo.width, 0);
        for (const action of orderActions) {
          expect(action.x).toBeGreaterThanOrEqual(photo.x - 1);
          expect(action.x + action.width).toBeLessThanOrEqual(photo.x + photo.width + 1);
        }
      }
      if (width < 980) {
        const photo = await active.locator("img").boundingBox();
        const caption = await active.locator("figcaption").boundingBox();
        expect(photo.y).toBeGreaterThanOrEqual(0);
        expect(caption.y).toBeGreaterThanOrEqual(photo.y + photo.height + 8);
        expect(caption.y + caption.height).toBeLessThanOrEqual(row.y - 8);
        expect(right.y + right.height).toBeLessThanOrEqual(height);
      }
      if (index < 5) {
        // Controls are already visible. A real pointer avoids Playwright's
        // automatic re-centering during the hover transition.
        const scroll = await page.evaluate(() => scrollY);
        await page.mouse.click(right.x + right.width / 2, right.y + right.height / 2);
        expect(await page.evaluate(() => scrollY)).toBeCloseTo(scroll, 0);
      }
    }
    await page.locator("[data-hero-journal-previous]").focus();
    await page.keyboard.press("ArrowLeft");
    await expect(counter).toHaveText("4 из 5");
    await page.keyboard.press("ArrowRight");
    await expect(counter).toHaveText("5 из 5");
    const lastCard = page.locator('[data-hero-journal-card][data-stack-position="0"]');
    await expect(lastCard).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(lastCard).toBeFocused();
    await expect(counter).toHaveText("5 из 5");
    await noOverflow(page);
    await page.screenshot({ path: testInfo.outputPath(`hero-${width}-${height}-journal.png`) });
    // As with the forward steps, keep the pointer on the middle of the
    // visible control while its hover style moves, and check each click.
    const previousControl = await page.locator('[data-hero-journal-previous]').boundingBox();
    for (let position = 4; position >= 1; position--) {
      await page.mouse.click(previousControl.x + previousControl.width / 2, previousControl.y + previousControl.height / 2);
      await expect(counter).toHaveText(`${position} из 5`);
    }
    expect(await page.locator('[data-hero-journal-card]').evaluateAll(cards => cards.map(card => card.offsetWidth))).toEqual(firstLayout.widths);
    expect(await page.locator('.source-hero__journal-controls').evaluate(element => element.getBoundingClientRect().top + scrollY)).toBeCloseTo(firstLayout.navY, 0);
    await page.screenshot({ path: testInfo.outputPath(`hero-${width}-${height}-returned.png`) });
    const orderAction = page.locator('[data-hero-journal-product]:not([hidden]) > button');
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    const orderGeometry = element => {
      const rect = element.getBoundingClientRect();
      return { width: rect.width, height: rect.height, x: rect.x, y: rect.y + scrollY };
    };
    const orderBounds = await orderAction.evaluate(orderGeometry);
    await orderAction.hover();
    await orderAction.evaluate(element => Promise.allSettled(element.getAnimations({ subtree: true }).map(animation => animation.finished)));
    expect(await orderAction.evaluate(orderGeometry)).toEqual(orderBounds);
    await page.screenshot({ path: testInfo.outputPath('hero-order-hover.png') });
    for (let next = 0; next < 4; next++) await page.locator('[data-hero-journal-next]').click();
    const allEntries = page.locator("[data-hero-journal-all]");
    await allEntries.scrollIntoViewIfNeeded();
    // Focus and scrollIntoView can start native smooth scrolling in WebKit.
    // Wait for its actual position to settle before choosing a pointer coordinate.
    await page.evaluate(() => new Promise((resolve, reject) => {
      const start = performance.now();
      let position = scrollY;
      let stableSince = start;
      function frame(now) {
        if (scrollY !== position) { position = scrollY; stableSince = now; }
        if (now - stableSince >= 150) return resolve();
        if (now - start > 5000) return reject(new Error("Journal navigation scroll did not settle"));
        requestAnimationFrame(frame);
      }
      requestAnimationFrame(frame);
    }));
    await allEntries.click();
    await expect(page).toHaveURL(/journal\/$/);
  }
});

test("the full journal remains directly available without JavaScript", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 664 } });
  await context.route("https://mc.yandex.ru/**", route => route.abort());
  const page = await context.newPage();
  await page.goto(baseURL);
  const archive = page.locator('.journal-preview__header a');
  await expect(archive).toBeVisible();
  await archive.click();
  await expect(page).toHaveURL(/journal\/$/);
  await context.close();
});

test("the desktop journal action reflows with enlarged text and custom spacing @hero-journal", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const content of [
    'html { font-size: 200% !important; }',
    '* { line-height: 1.5 !important; letter-spacing: .12em !important; word-spacing: .16em !important; } p { margin-bottom: 2em !important; }',
  ]) {
    await page.goto("");
    await page.addStyleTag({ content });
    await page.evaluate(() => document.fonts.ready);
    for (let i = 0; i < 4; i++) await page.locator('[data-hero-journal-next]').click();
    const archive = page.locator('[data-hero-journal-all]');
    await expect(archive).toBeVisible();
    await page.locator('[data-hero-journal-card][data-stack-position="0"] img').evaluate(image => image.decode());
    await archive.scrollIntoViewIfNeeded();
    const boxes = await page.locator('.source-hero__journal-controls').evaluate(el => [...el.querySelectorAll('[data-hero-journal-previous], [data-hero-journal-all], .source-hero__journal-status')].map(e => e.getBoundingClientRect().toJSON()));
    for (const [i, a] of boxes.entries()) {
      expect(a.x).toBeGreaterThanOrEqual(0);
      expect(a.right).toBeLessThanOrEqual(1440);
      for (const b of boxes.slice(i + 1)) {
        expect(a.right <= b.x || b.right <= a.x || a.bottom <= b.y || b.bottom <= a.y).toBe(true);
      }
    }
    // This retained desktop scenario checks the journal controls themselves.
    // Whole-page narrow reflow is covered by the 320px customer journeys below.
    expect(await page.locator('.source-hero__journal-controls').evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    // The link is already in view. WebKit's extra auto-scroll can move its
    // centre between pointer-down and pointer-up; use the observed position.
    const archiveBox = await archive.boundingBox();
    await page.mouse.click(archiveBox.x + archiveBox.width / 2, archiveBox.y + archiveBox.height / 2);
    await expect(page).toHaveURL(/journal\/$/);
  }
});

test("all pages and open navigation pass axe in both watches", async ({ browser, baseURL }, testInfo) => {
  test.setTimeout(120000); // Fourteen pages, plus open-menu audits, in two themes.
  for (const theme of ["light", "dark"]) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
    await context.addInitScript(value => localStorage.setItem("seledkin-theme", value), theme);
    const page = await context.newPage();
    for (const path of ["", "catalog/", "about/", "journal/", "journal/698/", "journal/683/", "404.html"]) {
      await page.goto(`${baseURL}${path}`);
      await page.evaluate(() => document.fonts.ready);
      await page.addScriptTag({ path: require.resolve("axe-core/axe.min.js") });
      const audit = () => page.evaluate(async () => (await axe.run({ runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"] } })).violations.map(v => ({ id: v.id, impact: v.impact, nodes: v.nodes.map(n => n.target) })));
      expect(await audit()).toEqual([]);
      await noOverflow(page);
      await page.screenshot({ path: testInfo.outputPath(`${theme}-${path.replace(/\W/g, "") || "home"}.png`) });
      if (path !== "404.html") {
        await page.locator("[data-menu-toggle]").click();
        expect(await audit()).toEqual([]);
        await page.keyboard.press("Escape");
      }
    }
    await context.close();
  }
});

test("ordinary sections share one continuous surface and delivery keeps its content @delivery", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-20T14:00:00Z"));
  await page.goto("");
  for (const theme of ["light", "dark"]) {
    await page.evaluate(value => localStorage.setItem("seledkin-theme", value), theme);
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    for (const width of [320, 390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const surfaces = await page.locator(".source-section, .price-preview, .founder-source").evaluateAll(elements => elements.map(e => {
        const s = getComputedStyle(e);
        return { image: s.backgroundImage, color: s.backgroundColor };
      }));
      expect(surfaces).toHaveLength(5);
      expect(surfaces.every(s => s.image === "none" && s.color === "rgba(0, 0, 0, 0)")).toBe(true);
      const delivery = page.locator("#delivery");
      await expect(delivery.locator("h2")).toHaveText("Дос­тавка");
      await expect(delivery.locator(".delivery-waybill__price")).toHaveText("490 ₽");
      await expect(delivery.locator(".delivery-source__lead")).toHaveText("Мы доставляем нашу продукцию домой или в офис в течение двух часов.");
      await expect(delivery.locator(".delivery-waybill__area")).toHaveText("Москва, в пределах МКАД");
      await expect(delivery.locator("[data-shop-delivery-through] .delivery-source__terms")).toHaveText("Минимальной суммы заказа нет, это удобно.");
      const photo = await delivery.locator("img").boundingBox();
      expect(photo.width / photo.height).toBeCloseTo(1, 2);
      const order = delivery.getByRole("link", { name: "Заказать в Телеграме", exact: true });
      await expect(order).toHaveAttribute("href", "https://t.me/+79166751452");
      expect((await order.boundingBox()).height).toBeGreaterThanOrEqual(44);
      const whatsapp = delivery.getByRole("link", { name: "Заказать в WhatsApp", exact: true });
      await expect(whatsapp).toHaveAttribute("href", "https://wa.me/79166751452");
      expect((await whatsapp.boundingBox()).height).toBeGreaterThanOrEqual(44);
      await noOverflow(page);
    }
  }
});

test("320px reflow, enlarged text, custom spacing and contrast retain controls", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.route("**/qa-reflow-serif.ttf", async route => route.fulfill({
    contentType: "font/ttf",
    body: await readFile(new URL("../fixtures/fonts/DejaVuSerif.ttf", import.meta.url)),
  }));
  for (const path of ["", "catalog/", "about/", "journal/", "journal/698/", "journal/683/", "404.html"]) {
    for (const mode of ["text", "spacing", "contrast", "forced"]) {
      await page.emulateMedia({ reducedMotion: "reduce", contrast: mode === "contrast" ? "more" : "no-preference", forcedColors: mode === "forced" ? "active" : "none" });
      await page.goto(path);
      if (path === "404.html") await page.addStyleTag({ content: `
        @font-face { font-family: "QA Reflow Serif"; src: url("/qa-reflow-serif.ttf"); }
        .not-found-art__code { font-family: "QA Reflow Serif", serif; }
      ` });
      if (mode === "text") await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
      if (mode === "spacing") await page.addStyleTag({ content: "* { line-height: 1.5 !important; letter-spacing: .12em !important; word-spacing: .16em !important; } p { margin-bottom: 2em !important; }" });
      await page.evaluate(() => document.fonts.ready);
      await noOverflow(page, `${path} ${mode}`);
      const clipped = await page.locator(".source-button:visible, summary:visible, input:visible, select:visible").evaluateAll(elements => elements.filter(e => { const r = e.getBoundingClientRect(); return r.x < -1 || r.right > innerWidth + 1; }).map(e => e.textContent.trim() || e.tagName));
      expect(clipped).toEqual([]);
    }
  }
});


test("a photographed product opens its own catalog position, price and order @afisha @prices", async ({ page }) => {
  await page.goto("");
  const frame = page.locator(".afisha__frame");
  const expected = afishaProducts.map(product => product.name);
  const orderNames = mobileHomeEntries.map(entry => entry.heroOrderName);
  const destinations = [];
  for (let i = 0; i < expected.length; i++) {
    await expect(page.locator(".afisha__count")).toHaveText(`${i + 1}/5`);
    const href = await frame.getAttribute("href");
    await expect(page.locator(".afisha__catalog")).toHaveAttribute("href", "catalog/");
    await expect(page.locator(".afisha__catalog")).toHaveText(/^Ката\u00ad?лог и\sцены$/u);
    const destinationUrl = new URL(href, page.url());
    expect(destinationUrl.hash).toBe(`#product-${destinationUrl.searchParams.get("product")}`);
    await expect(page.locator(".afisha__order-label")).toHaveText(`Заказать ${orderNames[i]}`);
    destinations.push({ href, price: await page.locator(".afisha__price").textContent(), name: expected[i] });
    await frame.press("ArrowRight");
  }
  await expect(page.locator(".afisha__count")).toHaveText("1/5");
  // A vertical gesture belongs to page scrolling, not product selection.
  await frame.dispatchEvent("pointerdown", { isPrimary: true, pointerId: 1, clientX: 150, clientY: 150 });
  await frame.dispatchEvent("pointerup", { isPrimary: true, pointerId: 1, clientX: 150, clientY: 250 });
  await expect(page.locator(".afisha__count")).toHaveText("1/5");
  // Following the photo is an ordinary link, including without a click handler.
  await frame.press("Enter");
  for (let i = 0; i < destinations.length; i++) {
    const destination = destinations[i];
    if (i) await page.goto(destination.href);
    await expect(page.locator(".catalog-product:visible")).toHaveCount(1);
    const product = page.locator(new URL(destination.href, page.url()).hash);
    await expect(product.locator("h4")).toHaveText(destination.name);
    await expect(product.locator("strong")).toHaveText(destination.price);
    await expect(product).toBeInViewport();
    await noOverflow(page);
  }
});
