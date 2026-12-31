import { test, expect } from "@playwright/test";
import { olegSources, audioTime, radioHref } from "../../scripts/oleg-content.mjs";

const storyParts = [".about-overview", ".founder-source__inner", ".founder-book", ".about-overview__reasons",
  ".founder-source__sources", ".founder-source__library", ".about-closing"];
const photos = ["flounder", "oleg-gugunava", "gallery-small-1", "about-small-1", "cutting-tuna", "quote-pan"];
const stressStyle = `html { font-size:200% !important; }
  * { line-height:1.5 !important; letter-spacing:.12em !important; word-spacing:.16em !important; }
  p { margin-bottom:2em !important; }`;

async function contextFor(browser, theme, width) {
  const context = await browser.newContext({ viewport: { width, height: 1000 }, reducedMotion: "reduce" });
  await context.route(/mc\.yandex|api\.mapbox/, route => route.abort());
  await context.addInitScript(value => localStorage.setItem("seledkin-theme", value), theme);
  return context;
}

async function readyPhotos(page) {
  await page.evaluate(() => document.fonts.ready);
  await page.locator("main img").evaluateAll(images => Promise.all(images.map(image => {
    image.loading = "eager";
    return image.decode();
  })));
}

test("the selected story continues from Oleg to three reasons and the complete audio archive @about-story", async ({ browser, baseURL }, testInfo) => {
  test.setTimeout(90000);
  for (const theme of ["light", "dark"]) {
    const context = await contextFor(browser, theme, 1440);
    const page = await context.newPage();
    for (const [width, enlarged] of [[1440, false], [390, false], [320, true]]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.goto(`${baseURL}about/?audit=about-story`);
      if (enlarged) await page.addStyleTag({ content: stressStyle });
      await readyPhotos(page);
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      const layout = await page.evaluate(selectors => {
        const parts = selectors.map(selector => document.querySelector(selector));
        return {
          ordered: parts.slice(1).every((part, index) => parts[index].compareDocumentPosition(part) & Node.DOCUMENT_POSITION_FOLLOWING),
          boxes: parts.map(part => { const rect = part.getBoundingClientRect(); return { top: rect.top + scrollY, bottom: rect.bottom + scrollY }; }),
          photos: [...document.querySelectorAll("main img")].map(image => ({
            source: image.dataset.sourceImage,
            naturalRatio: image.naturalWidth / image.naturalHeight,
            visibleRatio: image.getBoundingClientRect().width / image.getBoundingClientRect().height,
            fit: getComputedStyle(image).objectFit,
          })),
          overflow: document.documentElement.scrollWidth - innerWidth,
        };
      }, storyParts);
      expect(layout.ordered).toBe(true);
      for (let index = 1; index < layout.boxes.length; index++) {
        expect(layout.boxes[index].top).toBeGreaterThanOrEqual(layout.boxes[index - 1].bottom - 1);
      }
      expect(layout.photos.map(photo => photo.source)).toEqual(photos.map(photo => `../assets/${photo}.jpg`));
      for (const photo of layout.photos) {
        expect(photo.visibleRatio).toBeCloseTo(photo.naturalRatio, 2);
        expect(photo.fit).not.toBe("cover");
      }
      expect(layout.overflow).toBeLessThanOrEqual(1);
      await expect(page.locator(".about-overview__chapter")).toHaveCount(3);
      await expect(page.locator(".about-overview__chapter h3")).toHaveText([
        "Во-первых, это качество", "Во-вторых, ассортимент", "И это наша третья фирменная фишка",
      ]);
      await expect(page.locator("main details")).toHaveCount(0);
      const library = page.locator(".founder-source__library");
      await expect(page.locator("#book-title")).toHaveText("«Москва и алкаши»");
      await expect(page.getByRole("link", { name: "Книга в «Либроруме»" })).toHaveAttribute("href", "https://libroroom.ru/catalog/knigi/KHudozhestvennaya-literatura/Russkaya-literatura/Moskva-i-alkashi.html");
      for (const [label, url] of [
        ["«Околесица» — рассказ из книги", "https://telegra.ph/Okolesica-01-15"],
        ["«Муха навсегда» — ещё один рассказ Олега", "https://telegra.ph/Muha-navsegda-08-30"],
        ["Как выбрать и почистить селёдку", "https://otr-online.ru/programmy/sreda-obitaniya/seld-nauchim-vybirat-i-pravilno-chistit-46916.html"],
        ["Как выбрать печень трески", "https://otr-online.ru/programmy/sreda-obitaniya/pechen-treski-chto-nam-pytayutsya-prodat-pod-vidom-etogo-delikatesa-49175.html"],
      ]) {
        const link = page.getByRole("link", { name: label });
        await expect(link).toHaveAttribute("href", url);
        await expect(link).toHaveAttribute("target", "_blank");
      }
      const rendered = await library.locator("li").evaluateAll(rows => rows.map(row => ({
        id: row.id,
        station: row.querySelector(".station").href,
        duration: Number(row.dataset.duration),
        chapters: [...row.querySelectorAll("button.subject")].map(topic => ({
          id: topic.id, time: topic.querySelector(".clock").textContent, start: Number(topic.dataset.start),
        })),
      })));
      expect(rendered).toEqual(olegSources.audio.map(audio => ({
        id: "audio-" + audio.id, station: audio.stationUrl ?? audio.url,
        duration: (audio.endAt ?? audio.durationSeconds) - (audio.startAt ?? 0),
        chapters: audio.chapters.map(chapter => ({
          id: "chapter-" + chapter.id, time: audioTime(chapter.start - (audio.startAt ?? 0)),
          start: chapter.start - (audio.startAt ?? 0),
        })),
      })));
      // The same end of the founder's text and the next scene remain comparable.
      await page.evaluate(() => window.scrollTo({ top: document.querySelector(".founder-source__inner").getBoundingClientRect().bottom + scrollY - 430, behavior: "instant" }));
      await page.screenshot({ path: testInfo.outputPath(`story-transition-${width}-${theme}${enlarged ? "-text200-spacing" : ""}.png`) });
      const firstChapter = library.locator("button.subject").first();
      await firstChapter.focus();
      await expect(firstChapter).toBeFocused();
      await expect(firstChapter).toBeInViewport();
      if (enlarged) {
        const times = await library.locator(".subject .clock").evaluateAll(items => items.map(item => ({ height: item.getBoundingClientRect().height, line: parseFloat(getComputedStyle(item).lineHeight) })));
        for (const time of times) expect(time.height).toBeLessThanOrEqual(time.line + 1);
        await page.screenshot({ path: testInfo.outputPath(`audio-focus-320-${theme}-text200-spacing.png`) });
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
    }
    await context.close();
  }
});

test("audio timestamps stay keyboard reachable and catalog return keeps the closing scene available @about-story", async ({ browser, baseURL }, testInfo) => {
  for (const theme of ["light", "dark"]) {
    const context = await contextFor(browser, theme, 390);
    await context.route(/\/assets\/radio\.js/, route => route.abort());
    const audio = olegSources.audio[0], chapter = audio.chapters[0];
    const fragment = radioHref(audio, chapter);
    const visitedAudio = [];
    // Exercise the real link and history when the player script fails and without a live station request.
    await context.route(audio.streamUrl, route => {
      if (route.request().isNavigationRequest()) visitedAudio.push(route.request().url());
      return route.fulfill({ contentType: "text/html", body: "<!doctype html><html lang=ru><title>Audio navigation fixture</title><p>Audio navigation fixture</p></html>" });
    });
    const page = await context.newPage();
    await page.goto(`${baseURL}about/?audit=about-story-return`);
    await readyPhotos(page);
    const link = page.locator(`#audio-${audio.id} a.subject`).first();
    await link.focus();
    await expect(link).toBeFocused();
    await expect(link).toBeInViewport();
    await link.press("Enter");
    await expect(page).toHaveURL(fragment);
    expect(visitedAudio).toEqual([audio.streamUrl]);
    await page.goBack();
    await expect(page).toHaveURL(/\/about\/\?audit=about-story-return$/);
    // A full cross-origin navigation does not restore activeElement in either
    // accepted order. Verify the returning link remains explicitly reachable.
    await link.focus();
    await expect(link).toBeFocused();
    await expect(link).toBeInViewport();
    await page.screenshot({ path: testInfo.outputPath(`audio-refocus-390-${theme}.png`) });
    const catalog = page.locator(".about-closing").getByRole("link", { name: "Каталог и цены", exact: true });
    await catalog.focus();
    // The preceding cross-origin Back created a fresh document. Settle the
    // focused scene before this baseline, just as after the internal return.
    await readyPhotos(page);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expect(catalog).toBeFocused();
    await expect(catalog).toBeInViewport();
    const closing = page.locator(".about-closing");
    const sceneContent = section => ({
      quote: section.querySelector("blockquote").textContent,
      href: section.querySelector('a[href*="catalog/"]').getAttribute("href"),
      source: section.querySelector("img").dataset.sourceImage,
      alt: section.querySelector("img").getAttribute("alt"),
      ratio: section.querySelector("img").getBoundingClientRect().width / section.querySelector("img").getBoundingClientRect().height,
    });
    const beforeScene = await closing.evaluate(sceneContent);
    const beforeCatalog = await catalog.evaluate(link => ({ y: link.getBoundingClientRect().y, scroll: scrollY }));
    await catalog.press("Enter");
    await expect(page).toHaveURL(/\/catalog\/$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/about\/\?audit=about-story-return$/);
    await readyPhotos(page);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    // Native history need not restore an exact pixel. Before any focus or
    // scroll, the same readable scene and its action must still be available.
    await expect(catalog).toBeInViewport({ ratio: 1 });
    await expect(closing.locator("blockquote")).toBeInViewport();
    await expect(closing.locator("img")).toBeInViewport({ ratio: 1 });
    expect(await closing.evaluate(sceneContent)).toEqual(beforeScene);
    const afterCatalog = await catalog.evaluate(link => ({ y: link.getBoundingClientRect().y, scroll: scrollY }));
    await testInfo.attach(`native-return-${theme}`, {
      body: JSON.stringify({ before: beforeCatalog, after: afterCatalog }), contentType: "application/json",
    });
    await page.screenshot({ path: testInfo.outputPath(`catalog-return-context-390-${theme}.png`) });
    await catalog.focus();
    await expect(catalog).toBeFocused();
    await context.close();
  }
});

test("the portrait leads to the radio archive and Back returns to Oleg @about-story", async ({ browser, baseURL }, testInfo) => {
  const nextLink = testInfo.project.name === "webkit" && process.platform === "darwin" ? "Alt+Tab" : "Tab";
  for (const width of [1440, 390]) {
    const mobile = width === 390;
    const page = await browser.newPage({
      viewport: { width, height: 900 }, hasTouch: mobile, javaScriptEnabled: !mobile, reducedMotion: "reduce",
    });
    const url = baseURL + "about/?audit=radio-jump";
    await page.goto(url);
    await readyPhotos(page);
    const jump = page.locator(".founder-source__copy").getByRole("link", { name: "Послушать Олега", exact: true });
    const archive = page.getByRole("heading", { name: "Архив радиоэфиров" });
    await expect(jump).toHaveAccessibleDescription("Архив радиоэфиров");
    await jump.scrollIntoViewIfNeeded();
    expect((await jump.boundingBox()).height).toBeGreaterThanOrEqual(44);
    if (mobile) await jump.tap();
    else await jump.press("Enter");
    await expect(page).toHaveURL(url + "#oleg-audio-title");
    await expect(archive).toBeFocused();
    await expect(archive).toBeInViewport({ ratio: 1 });
    await page.keyboard.press(nextLink);
    await expect(page.locator(".record h4 .listen").first()).toBeFocused();
    await page.goBack();
    await expect(page).toHaveURL(url);
    await expect(jump).toBeInViewport({ ratio: 1 });
    await page.goForward();
    await expect(archive).toBeInViewport({ ratio: 1 });
    await page.reload();
    await expect(archive).toBeInViewport({ ratio: 1 });
    await page.close();
  }
});

// A deterministic media double isolates the player from external services in CI.
function installTestAudio() {
  const tracks = [];
  window.tracks = tracks;
  window.Audio = class extends EventTarget {
    constructor() {
      super();
      this.paused = true;
      this.readyState = 1;
      this.currentTime = 0;
      tracks.push(this);
    }
    async play() {
      this.paused = false;
      this.dispatchEvent(new Event("playing"));
    }
    pause() { this.paused = true; }
    removeAttribute() {}
    load() {}
  };
}

test("one player handles chapter offsets, resume, failure and keyboard controls without fetching on page load @about-story", async ({ page }) => {
  await page.addInitScript(installTestAudio);
  await page.goto("about/?audit=local-player");
  const clip = olegSources.audio.find(audio => audio.startAt);
  const chapter = clip.chapters.at(-1);
  const row = page.locator("#audio-" + clip.id);
  const listen = row.locator(".listen");
  const offset = chapter.start - clip.startAt;
  const position = () => page.evaluate(() => window.tracks.at(-1).currentTime);
  await expect(listen).toHaveRole("button");
  expect(await page.evaluate(() => window.tracks.length)).toBe(0);
  await row.locator("#chapter-" + chapter.id).press("Enter");
  await expect(row.locator("[aria-current]")).toHaveId("chapter-" + chapter.id);
  expect(await position()).toBe(chapter.start);
  await expect(row.locator(".now")).toHaveText(audioTime(offset));
  await row.locator(".rewind").press("Space");
  expect(await position()).toBe(chapter.start - 15);
  await row.locator(".forward").click();
  await row.locator(".seek").press("ArrowRight");
  expect(await position()).toBe(chapter.start + 1);
  await row.locator("select").selectOption("1.5");
  await listen.click();
  await page.reload();
  await expect(row.locator(".seek")).toHaveValue(String(offset + 1));
  expect(await page.evaluate(() => window.tracks.length)).toBe(0);
  await listen.click();
  expect(await position()).toBe(chapter.start + 1);
  expect(await page.evaluate(() => window.tracks[0].playbackRate)).toBe(1.5);
  await row.locator(".restart").click();
  expect(await position()).toBe(clip.startAt);
  await page.evaluate(() => window.tracks[0].dispatchEvent(new Event("error")));
  await expect(row.locator(".failure")).toBeVisible();
  await expect(row.locator(".external")).toHaveAttribute("href", clip.stationUrl ?? clip.url);
  await row.locator(".retry").click();
  await expect(row.locator(".failure")).toBeHidden();
  await page.locator("#audio-smelt .listen").click();
  await expect(page.locator(".deck")).toHaveCount(1);
  expect(await page.evaluate(() => window.tracks.filter(track => !track.paused).length)).toBe(1);
  await page.evaluate(() => window.tracks[1].dispatchEvent(new Event("error")));
  await expect(page.locator("#audio-smelt .failure")).toBeHidden();
  await listen.click();
  await page.evaluate(end => {
    const audio = window.tracks.at(-1);
    audio.currentTime = end;
    audio.dispatchEvent(new Event("timeupdate"));
  }, clip.endAt);
  await expect(row.locator(".now")).toHaveText("0:00");
  expect(await page.evaluate(() => window.tracks.every(track => track.paused))).toBe(true);
});

test("switching episodes keeps the listener in place and cancels unfinished turns @about-story", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.addInitScript(installTestAudio);
  await page.goto("about/?audit=radio-motion");
  await page.evaluate(() => document.fonts.ready);
  const rows = page.locator(".radio .episode");
  const active = page.locator(".radio .episode.active");
  const top = async locator => locator.evaluate(el => el.getBoundingClientRect().top);
  const toStart = async (index, y) => rows.nth(index).evaluate((el, y) => {
    scrollBy({ top: el.getBoundingClientRect().top - y, behavior: "instant" });
  }, y);
  const finish = () => page.locator(".radio").evaluate(root =>
    Promise.allSettled(root.getAnimations({ subtree: true }).map(motion => motion.finished)));

  await page.setViewportSize({ width: 1512, height: 862 });
  await toStart(0, 70);
  const positions = () => rows.evaluateAll(nodes => nodes.slice(0, 3).map(row =>
    row.querySelector(".listen").getBoundingClientRect().top));
  const start = await positions();
  const scroll = await page.evaluate(() => scrollY);
  for (const index of [0, 1, 2, 0, 2, 1]) {
    const point = await rows.nth(index).locator(".round").boundingBox();
    await page.mouse.click(point.x + point.width / 2, point.y + point.height / 2);
    await expect(rows.nth(index)).toHaveClass(/playing/);
    const now = await positions();
    for (const [i, y] of start.entries()) expect(Math.abs(now[i] - y)).toBeLessThan(1);
    expect(await page.evaluate(() => scrollY)).toBe(scroll);
  }
  await finish();
  await expect(page.locator(".departing-wave")).toHaveCount(0);
  await expect(page.locator(".deck")).toHaveCount(1);
  expect(await page.evaluate(() => window.tracks.filter(track => !track.paused).length)).toBe(1);

  // A buffering message can arrive after the panel has finished opening.
  await page.evaluate(() => window.tracks.at(-1).dispatchEvent(new Event("waiting")));
  await expect(active.locator(".notice")).toHaveText("Загружаем запись…");
  expect(await positions()).toEqual(start);
  await page.evaluate(() => window.tracks.at(-1).dispatchEvent(new Event("playing")));
  await expect(active.locator(".notice")).toBeEmpty();
  expect(await positions()).toEqual(start);

  await page.setViewportSize({ width: 390, height: 844 });
  await toStart(2, 240);
  const button = rows.nth(2).locator(".listen");
  const y = await top(button);
  await button.click();
  await finish();
  expect(Math.abs(await top(button) - y)).toBeLessThan(1.1);
  await expect(active).toHaveId(await rows.nth(2).getAttribute("id"));

  // Tapping the topic itself moves the panel above the chosen line. Browser
  // scroll anchoring must not add another displacement (notably in WebKit).
  const topic = rows.nth(1).locator(".subject").first();
  await toStart(1, 198);
  const topicY = await top(topic);
  await topic.click();
  await finish();
  expect(Math.abs(await top(topic) - topicY)).toBeLessThan(1.1);
  await expect(rows.nth(1)).toHaveClass(/playing/);

  const otherTopic = rows.nth(2).locator(".subject").first();
  await otherTopic.focus();
  await otherTopic.press("Enter");
  await expect(otherTopic).toBeFocused();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await rows.nth(0).locator(".listen").press("Enter");
  await expect(rows.nth(0)).toHaveClass(/playing/);
  await toStart(0, -130);
  await expect(rows.nth(0)).toBeInViewport();
  await expect(rows.nth(0).locator(".round")).not.toBeInViewport();
  await expect(page.locator(".radio-dock__toggle")).toBeVisible();
  await toStart(0, 80);
  await expect(page.locator(".radio-dock")).toBeHidden();
  await expect(page.locator(".departing-wave")).toHaveCount(0);
  // WebKit reports completed zero-duration focus transitions until the next paint.
  const moving = await page.locator(".radio").evaluate(el => el.getAnimations({ subtree: true })
    .filter(animation => animation.playState !== "finished").map(animation => animation.effect.target.className));
  expect(moving).toEqual([]);
});

async function listenAndNavigate(page, route) {
  await page.addInitScript(installTestAudio);
  await page.goto("about/?audit=radio-navigation");
  await page.locator("#chapter-roe-holiday-259").press("Enter");
  await expect(page.locator("#audio-roe-holiday")).toHaveClass(/playing/);
  await page.locator("[data-menu-toggle]").click();
  await page.locator('.site-menu__routes a[href$="/' + route + '/"]').click();
}

test("the same broadcast follows catalogue search, a recipe and history until closed @about-story", async ({ page }) => {
  await listenAndNavigate(page, "catalog");
  const dock = page.locator(".radio-dock");
  await expect(dock).toBeVisible();
  const search = page.locator("[data-catalog-search]");
  await search.fill("икра горбуши");
  await search.press("Enter");
  await page.locator('main a[href*="/recipes/619/"]:visible').first().click();
  await expect(page.locator(".journal-story-main")).toBeVisible();
  await expect(page.locator(".site-menu__routes [aria-current]")).toHaveAttribute("href", /\/recipes\/$/);
  await page.goBack();
  await expect(search).toHaveValue("икра горбуши");
  await page.goForward();
  await expect(page.locator(".journal-story-main")).toBeVisible();
  await dock.locator("a").press("Enter");
  await expect(page.locator("#audio-roe-holiday .listen")).toBeFocused();
  await expect(dock).toBeHidden();
  await page.goBack();
  await expect(dock).toBeVisible();
  const playback = () => page.evaluate(() => window.tracks.map(track => [track.currentTime, track.paused]));
  expect(await playback()).toEqual([[259, false]]);
  await dock.locator(".radio-dock__toggle").press("Space");
  expect(await playback()).toEqual([[259, true]]);
  await dock.locator(".radio-dock__toggle").click();
  expect(await playback()).toEqual([[259, false]]);
  await dock.locator(".radio-dock__close").click();
  await expect(dock).toBeHidden();
  expect(await playback()).toEqual([[259, true]]);
});

test("retrying a page preserves the broadcast and the order list stays reachable from a product @about-story", async ({ page }) => {
  await page.route("**/journal/", request => request.abort(), { times: 1 });
  await listenAndNavigate(page, "journal");
  const retry = page.locator(".radio-offline .retry");
  await expect(retry).toBeFocused();
  await expect(page).toHaveURL(/\/about\//);
  await retry.press("Enter");
  await expect(retry).toBeHidden();
  await page.locator('.journal-index-entry__link[href$="721/"]').first().click();
  // On a cold visit the small HTML response can arrive before the catalogue
  // module. Do not flash the unfiltered price list at the article's scroll offset.
  const script = /\/catalog\/catalog\.js(?:\?.*)?$/;
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route(script, async route => { await gate; await route.abort(); }, { times: 1 });
  const requested = page.waitForRequest(script);
  const loaded = page.waitForResponse(response => new URL(response.url()).pathname === "/catalog/");
  await page.locator('.meal-product a[href*="catalog/"]').first().click();
  try {
    await Promise.all([requested, loaded]);
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    await expect(page).toHaveURL(/\/journal\/721\/$/);
    await expect(page.locator(".journal-story-main")).toBeVisible();
    await expect(page.locator("[data-catalog-list]")).toHaveCount(0);
  } finally {
    release();
  }
  // A failed dynamic import can be cached independently of the HTML response.
  // The next attempt must actually retrieve the module and open this product.
  await expect(retry).toBeFocused();
  await expect(page.locator(".journal-story-main")).toBeVisible();
  await retry.press("Enter");
  const product = page.locator("#product-prepared-fish-004");
  await expect(product).toBeFocused();
  await product.locator("[data-order-add]").click();
  const shortcut = page.locator(".catalog-order-shortcut");
  const dock = page.locator(".radio-dock");
  await expect(shortcut).toBeVisible();
  const button = await shortcut.boundingBox();
  expect(button.y + button.height).toBeLessThan((await dock.boundingBox()).y);
  await shortcut.click();
  const order = page.locator("#order-list");
  await expect(page).toHaveURL(/#order-list$/);
  await expect(shortcut).toBeHidden();
  await expect(order).toBeFocused();
  await expect(order.locator("input").first()).toBeInViewport();
  expect(await page.evaluate(() => window.tracks.map(track => track.paused))).toEqual([false]);
});
