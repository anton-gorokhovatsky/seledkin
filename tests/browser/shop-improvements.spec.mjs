import { recipeForEntry } from "../../scripts/recipe-content.mjs";
import { homeJournalEntries } from "../../scripts/site-content.mjs";
import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

const journal = JSON.parse(readFileSync(new URL("../../content/journal.json", import.meta.url), "utf8")).filter(entry => !recipeForEntry(entry.id));
const latest = journal[0];
const featured = homeJournalEntries[0];
const featuredRoute = new RegExp(`/journal/${featured.id}/$`);
const latestRoute = new RegExp(`/journal/${latest.id}/$`);

test("customer vocabulary finds existing products and preserves precise filters @catalog", async ({ page }) => {
  await page.goto("catalog/");
  for (const [query, count] of [["креветки", 7], ["кальмары", 3], ["селедка", 3], ["лосось", 3], ["стейки лосося", 1], ["креветки северные", 1]]) {
    await page.locator("[data-catalog-search]").fill(query);
    await expect(page.locator(".catalog-product:visible")).toHaveCount(count);
    await expect(page.locator("[data-catalog-empty]")).toBeHidden();
    expect(new URL(page.url()).searchParams.get("q")).toBe(query);
  }
  await page.locator("[data-catalog-search]").fill("тихоокеанская сельдь");
  await expect(page.locator(".catalog-product:visible")).toHaveCount(1);
  await expect(page.locator("#product-pacific-salted-herring")).toBeVisible();
  await page.locator("[data-catalog-select]").selectOption("caviar");
  await expect(page.locator("[data-catalog-empty]")).toBeVisible();
});

test("the journal preview leads to its full story and a product-specific inquiry", { tag: ["@journal", "@hero-journal"] }, async ({ page }) => {
  await page.goto("");
  const preview = page.locator(".journal-preview__entry").first();
  await page.evaluate(() => document.fonts.ready);
  await preview.scrollIntoViewIfNeeded();
  await preview.locator("img").evaluate(image => image.decode());
  await preview.getByText("Читать запись", { exact: true }).click();
  await expect(page).toHaveURL(featuredRoute);
  const entry = page.locator(`#journal-entry-${featured.id}`);
  const inquiry = entry.getByRole("link", { name: /Спросить о наличии/ });
  const url = new URL(await inquiry.getAttribute("href"));
  expect(url.searchParams.get("text")).toContain(featured.product);
  expect(url.searchParams.get("text")).toContain(`https://t.me/kapitanseledkin/${featured.id}`);
  await expect(entry.getByRole("link", { name: "Из телеграм-канала" })).toHaveAttribute("href", `https://t.me/kapitanseledkin/${featured.id}`);
  await page.goto("#journal-entry-680");
  await expect(page).toHaveURL(/journal\/680\/$/);
  await page.goto("#journal-entry-683");
  await expect(page).toHaveURL(/journal\/683\/$/);
  await page.goto("index.html#journal-entry-682");
  await expect(page).toHaveURL(/journal\/682\/$/);
  await page.goto("journal/#journal-entry-999");
  expect((await page.locator("h1").textContent()).replaceAll("\u00ad", "")).toBe("Судовой журнал");
});

test("complete editorial pages and inquiry links work without JavaScript", { tag: "@journal" }, async ({ browser, baseURL }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
  await context.route("https://mc.yandex.ru/**", route => route.abort());
  const page = await context.newPage();
  await page.goto(`${baseURL}journal/`);
  await expect(page.locator(".journal-index-entry")).toHaveCount(journal.length);
  await page.locator(".journal-index-entry__link").first().click();
  await expect(page).toHaveURL(latestRoute);
  expect((await page.locator("h1").textContent()).replaceAll("\u00ad", "").replace(/\s+/gu, " ").trim()).toBe(latest.title.replace(/\s+/gu, " ").trim());
  await expect(page.getByRole("link", { name: /Спросить о наличии/ })).toHaveCount(1);
  await page.goto(`${baseURL}about/`);
  await expect(page.locator(".about-overview__chapter")).toHaveCount(3);
  await expect(page.locator(".founder-source")).toBeVisible();
  await context.close();
});

test("journal previews keep whole photographs, aligned desktop reading lines and readable enlarged text", { tag: ["@journal", "@hero-journal"] }, async ({ page }) => {
  for (const [width, enlarged] of [[1440, false], [390, false], [320, true]]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("");
    if (enlarged) await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
    await page.evaluate(() => document.fonts.ready);
    const entries = page.locator(".journal-preview__entry");
    await entries.first().scrollIntoViewIfNeeded();
    const rows = await entries.evaluateAll(async nodes => {
      await Promise.all(nodes.map(node => node.querySelector("img").decode()));
      return nodes.map(node => {
        const rect = selector => {
          const r = node.querySelector(selector).getBoundingClientRect();
          return { x: r.x, y: r.y, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
        };
        return { image: rect("img"), date: rect("time"), title: rect("h3"), link: rect(".journal-preview__link"), copy: rect(".journal-preview__copy"), fit: getComputedStyle(node.querySelector("img")).objectFit };
      });
    });
    expect(rows).toHaveLength(3);
    for (const row of rows) {
      expect(row.fit).not.toBe("cover");
      expect(row.copy.width).toBeGreaterThan(150);
      expect(row.title.y).toBeGreaterThanOrEqual(row.date.bottom);
      expect(row.link.y).toBeGreaterThanOrEqual(row.title.bottom);
      expect(row.link.height).toBeGreaterThanOrEqual(44);
      expect(row.title.right).toBeLessThanOrEqual(width);
    }
    if (width === 1440) {
      for (const row of rows) {
        expect(Math.abs(row.date.y - rows[0].date.y)).toBeLessThan(1);
        expect(Math.abs(row.link.y - rows[0].link.y)).toBeLessThan(1);
        expect(row.image.height).toBeGreaterThan(250);
        expect(row.date.y - row.image.bottom).toBeGreaterThanOrEqual(12);
        expect(row.date.y - row.image.bottom).toBeLessThanOrEqual(24);
      }
    }
    if (enlarged) for (const row of rows) expect(row.date.y).toBeGreaterThan(row.image.bottom);
    await entries.first().focus();
    await expect(entries.first()).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(featuredRoute);
  }
});

test("mobile shopping appears earlier while original photo proportions survive @hero-journal", async ({ page }) => {
  await page.goto("");
  await page.evaluate(() => document.fonts.ready);
  // The shopping entry stays in the mobile afisha even as later stories grow.
  await expect(page.locator(".afisha")).toBeVisible();
  expect(await page.locator("#assortment").evaluate(section => section.previousElementSibling.classList.contains("source-hero"))).toBe(true);
  await page.locator(".afisha__catalog").click();
  await expect(page).toHaveURL(/\/catalog\/$/);
  await page.evaluate(() => document.fonts.ready);
  // Package families use display:contents for their selected sale record.
  // Inspect the actual title and price, not a non-painting container's box.
  const firstProduct = page.locator('.catalog-product-head:visible').first();
  await expect(firstProduct).toBeInViewport({ ratio:1 });
  // Available serif fonts differ across platforms; two title lines must still
  // leave the first product within the compact mobile introduction.
  await page.addStyleTag({ content: ".catalog-intro.page-intro .page-intro__title { max-width: 11ch; }" });
  expect(await page.locator(".page-intro__title").evaluate(el => el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight))).toBeGreaterThan(1.9);
  await expect(firstProduct).toBeInViewport({ ratio:1 });
  for (const path of ["", "about/", "journal/"]) {
    await page.goto(path);
    const failures = await page.locator("img[data-source-image]").evaluateAll(images => images.filter(image => {
      // Only the known rear-sheet previews may be softened. The selected
      // photograph and every ordinary author photograph retain their source.
      if (image.closest('[data-hero-journal-card][aria-hidden="true"]')) return false;
      const style = getComputedStyle(image);
      return style.objectFit === "cover" || style.filter !== "none";
    }).map(image => image.dataset.sourceImage));
    expect(failures).toEqual([]);
  }
});

test("preparation and cooking photographs each have their own large frame", async ({ page }) => {
  for (const [width, enlarged] of [[1440, false], [980, false], [390, false], [320, true]]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("about/");
    if (enlarged) await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
    await page.evaluate(() => document.fonts.ready);
    const photos = page.locator('img[data-source-image="../assets/cutting-tuna.jpg"], img[data-source-image="../assets/quote-pan.jpg"]');
    const frames = await photos.evaluateAll(async images => {
      await Promise.all(images.map(image => { image.loading = "eager"; return image.decode(); }));
      return images.map(image => {
        const rect = image.getBoundingClientRect();
        return { width: rect.width, height: rect.height, top: rect.top, bottom: rect.bottom, ratio: image.naturalWidth / image.naturalHeight, framePhotos: image.closest("figure").querySelectorAll("img").length };
      });
    });
    expect(frames).toHaveLength(2);
    for (const frame of frames) {
      expect(frame.framePhotos).toBe(1);
      expect(frame.width).toBeGreaterThan(width * (width > 800 ? 0.4 : 0.7));
      expect(frame.width / frame.height).toBeCloseTo(frame.ratio, 2);
    }
    expect(frames[1].top).toBeGreaterThan(frames[0].bottom);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
});

test("the sea can be paused, stops offscreen, and respects the saved choice across watches", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "no-preference" });
  await context.addInitScript(() => localStorage.setItem("seledkin-theme", "light"));
  const page = await context.newPage();
  await page.goto(baseURL);
  const hero = page.locator("[data-hero-video]");
  await expect.poll(() => hero.evaluate(video => !video.paused && video.currentTime > 0), { timeout: 15000 }).toBe(true);
  await page.locator("#delivery").scrollIntoViewIfNeeded();
  await expect(hero).toHaveJSProperty("paused", true);
  await page.locator("[data-menu-toggle]").click();
  const menuVideo = page.locator("[data-menu-sea-video]");
  await expect.poll(() => menuVideo.evaluate(video => !video.paused && video.currentTime > 0), { timeout: 15000 }).toBe(true);
  const pause = page.locator("[data-menu] [data-sea-toggle]");
  await pause.click();
  await expect(hero).toHaveJSProperty("paused", true);
  await expect(menuVideo).toHaveJSProperty("paused", true);
  await expect(pause).toHaveText("Включить движение");
  await page.getByRole("radio", { name: "Ночная", exact: true }).check();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(menuVideo.locator("source")).toHaveAttribute("src", /hero-sea-night-web\.mp4$/);
  await expect(menuVideo).toHaveJSProperty("paused", true);
  await page.keyboard.press("Escape");
  await page.goto(`${baseURL}journal/`);
  await page.locator("[data-menu-toggle]").click();
  await expect(page.locator("[data-menu] [data-sea-toggle]")).toHaveText("Включить движение");
  expect(await page.locator("[data-menu-sea-video] source").getAttribute("src")).toBeNull();
  await page.locator("[data-menu] [data-sea-toggle]").click();
  await expect.poll(() => page.locator("[data-menu-sea-video]").evaluate(video => !video.paused), { timeout: 15000 }).toBe(true);
  await context.close();
});

test("reduced motion downloads no sea video and the journal prepares only two neighbours @hero-journal", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const requests = [];
  page.on("request", request => requests.push(request.url()));
  await page.goto("");
  await page.evaluate(() => document.fonts.ready);
  expect(requests.filter(url => /\.mp4(?:$|\?)/.test(url))).toEqual([]);
  await expect(page.locator(".source-hero > [data-sea-toggle]")).toBeHidden();
  const pending = page.locator("[data-hero-journal-card] img[data-full-src]");
  await expect(pending).toHaveCount(2);
  for (const position of [0, 1, 2]) {
    const image = page.locator(`[data-hero-journal-card][data-stack-position="${position}"] img`);
    await expect.poll(() => image.evaluate(image => image.complete && image.naturalWidth > 32)).toBe(true);
  }
  for (let index = 2; index <= 5; index++) {
    await page.locator("[data-hero-journal-next]").click();
    const activeImage = page.locator('[data-hero-journal-card][data-stack-position="0"] img');
    await expect.poll(() => activeImage.evaluate(image => image.complete && image.naturalWidth > 32)).toBe(true);
    expect(await activeImage.getAttribute("data-full-src")).toBeNull();
  }
  await expect(page.locator("[data-hero-journal-all]")).toHaveAttribute("href", "journal/");
});


test("a delayed brand image does not block the prioritized poster and sea", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "no-preference" });
  const page = await context.newPage();
  let releaseLogo;
  const logoGate = new Promise(resolve => { releaseLogo = resolve; });
  await page.route("**/logo-redrawn-sea.svg", async route => {
    await logoGate;
    await route.continue();
  });
  try {
    await page.goto(baseURL, { waitUntil: "domcontentloaded" });
    await expect.poll(() => page.locator("[data-hero-video]").evaluate(video => !video.paused && video.currentTime > 0), { timeout: 15000 }).toBe(true);
    expect(await page.locator(".source-header img").evaluate(image => image.complete)).toBe(false);
  } finally {
    releaseLogo();
    await page.waitForLoadState("load");
    await context.close();
  }
});
