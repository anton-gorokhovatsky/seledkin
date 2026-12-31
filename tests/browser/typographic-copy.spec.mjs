import { test, expect } from "@playwright/test";

const pages = JSON.parse(process.env.TYPOGRAPHY_PAGES || "[]");
const recipeHeading = id => `:is(#recipe-editorial-${id}, #recipe-title-${id}):visible`;

function wordBreaks(element, word) {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const match = [...node.textContent.matchAll(/[\p{L}\u00ad]+/gu)].find(value => value[0].replaceAll("\u00ad", "") === word);
    if (!match) continue;
    const letters = [...match[0].matchAll(/\p{L}/gu)].map(letter => {
      const range = document.createRange();
      range.setStart(node, match.index + letter.index);
      range.setEnd(node, match.index + letter.index + 1);
      return [...range.getClientRects()].filter(rect => rect.width > 0).at(-1);
    });
    return letters.flatMap((rect, index) => index && rect.y > letters[index - 1].y + 5 ? [index] : []);
  }
  throw new Error(`Visible word not found: ${word}`);
}

test("reviewed preview words avoid the awkward short endings at their real measures @typography @typographic-copy", async ({ browser, baseURL }, testInfo) => {
  for (const theme of ["light", "dark"]) {
    const context = await browser.newContext({ reducedMotion: "reduce", viewport: { width: 390, height: 844 } });
    await context.addInitScript(value => localStorage.setItem("seledkin-theme", value), theme);
    await context.route(/mc\.yandex|api\.mapbox/, route => route.abort());
    const page = await context.newPage();
    // Reviewed examples have permanent directory entries. The home picks rotate.
    const examples = [
      ["journal/", "#entry-title-702", "горячего", 6],
      ["recipes/", recipeHeading(627), "счастливой", 4],
    ];
    for (const [route, selector, word, unwantedBreak] of examples) {
      await page.goto(`${baseURL}${route}?audit=reviewed-heading-breaks`);
      await page.evaluate(() => document.fonts.ready);
      const label = page.locator(selector);
      for (const width of [1440, 390, 320]) {
        await page.setViewportSize({ width, height: 900 });
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        await label.scrollIntoViewIfNeeded();
        const breaks = await label.evaluate(wordBreaks, word);
        expect(breaks, `${theme} ${width}px ${word}`).not.toContain(unwantedBreak);
        if (theme === "light" && ((word === "горячего" && width === 390) || (word === "счастливой" && width === 1440))) {
          await page.screenshot({ path: testInfo.outputPath(`reviewed-${width}-${word}.png`) });
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
      }
    }
    for (const [route, word] of [["journal/702/", "горячего"], ["recipes/627/", "счастливой"]]) {
      await page.goto(`${baseURL}${route}?audit=reviewed-heading-stress`);
      await page.addStyleTag({ content: `html { font-size:200% !important; }
        * { line-height:1.5 !important; letter-spacing:.12em !important; word-spacing:.16em !important; }
        p { margin-bottom:2em !important; }` });
      await page.evaluate(() => document.fonts.ready);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const breaks = await page.locator("h1").evaluate(wordBreaks, word);
      const boundaries = [0, ...breaks, word.length];
      const fragments = boundaries.slice(1).map((end, index) => word.slice(boundaries[index], end));
      expect(fragments.every(fragment => fragment.length > 1), `${theme} 320px text200 spacing: ${fragments.join(" / ")}`).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
      await page.screenshot({ path: testInfo.outputPath(`reviewed-320-stress-${theme}-${word}.png`) });
    }
    await context.close();
  }
});

test("mobile editorial previews keep the reviewed words whole @typography @typographic-copy", async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 852 });
  await page.route(/mc\.yandex|api\.mapbox/, route => route.abort());
  await page.goto("?audit=whole-preview-words");
  await page.evaluate(() => document.fonts.ready);
  for (const [selector, reviewedWords] of [
    [".journal-preview__entry h3", /^(?:копчения|осетра)$/iu],
    [".watch-catch__name", /^(?:сковороде|простая|предельно|счастливой)$/iu],
  ]) {
    const previews = page.locator(selector);
    await expect(previews.first()).toBeVisible();
    for (const preview of await previews.all()) {
      await expect(preview).toBeVisible();
      const text = (await preview.textContent()).replaceAll("\u00ad", "");
      const words = text.match(/\p{L}+/gu) ?? [];
      for (const word of words.filter(word => reviewedWords.test(word))) {
        expect(await preview.evaluate(wordBreaks, word), `home ${text}, ${word}`).toEqual([]);
      }
    }
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);

  for (const [route, examples] of [
    ["journal/", [["#entry-title-703", "копчения"], ["#entry-title-702", "копчения"], ["#entry-title-702", "осетра"],
      ["#entry-title-698", "малосольного"], ["#entry-title-698", "каспийского"],
      ["#entry-title-697", "балтийского"], ["#entry-title-688", "куриной"]]],
    ["recipes/", [[recipeHeading(692), "сковороде"], [recipeHeading(664), "простая"],
      [recipeHeading(664), "Предельно"], [recipeHeading(627), "счастливой"]]],
  ]) {
    await page.goto(`${route}?audit=whole-preview-words`);
    await page.evaluate(() => document.fonts.ready);
    for (const [selector, word] of examples) {
      const label = page.locator(selector);
      await expect(label).toBeVisible();
      expect(await label.evaluate(wordBreaks, word), `${route} ${word}`).toEqual([]);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  }
});

test("changed typographic copy preserves narrow reflow and enlarged text @typography", async ({ browser, baseURL }) => {
  test.skip(!pages.length, "Only used for a verified typographic-only release");
  test.setTimeout(90000);
  for (const theme of ["light", "dark"]) {
    const context = await browser.newContext({ reducedMotion: "reduce" });
    await context.route("https://mc.yandex.ru/**", route => route.abort());
    await context.addInitScript(value => localStorage.setItem("seledkin-theme", value), theme);
    const page = await context.newPage();
    for (const path of pages) {
      await page.goto(`${baseURL}${path}?audit=typography`);
      await expect(page.locator("main")).toBeVisible();
      for (const width of [1512, 1024, 390, 320]) {
        await page.setViewportSize({ width, height: 900 });
        await page.evaluate(() => document.fonts.ready);
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
      }
      await page.addStyleTag({ content: "html { font-size:200% !important; }" });
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
    }
    await context.close();
  }
});

test("the three recipe previews leave room for whole words at the start of the desktop layout @recipes @typographic-copy", async ({ page }) => {
  await page.setViewportSize({ width: 980, height: 920 });
  await page.goto("?audit=recipe-captions");
  await page.evaluate(() => document.fonts.ready);
  const cards = page.locator(".watch-catch__item");
  await expect(cards).toHaveCount(3);
  await cards.first().evaluate(item => item.scrollIntoView({ block: "center", behavior: "instant" }));
  for (const card of await cards.all()) {
    const label = card.locator(".watch-catch__name");
    await expect(label).toBeInViewport();
    const words = (await label.textContent()).replaceAll("\u00ad", "").match(/\p{L}+/gu) ?? [];
    for (const word of words.filter(word => /^(?:сковороде|Предельно|Командир)$/iu.test(word))) {
      expect(await label.evaluate(wordBreaks, word), word).toEqual([]);
    }
    // Compare both edges in a single frame, even if the viewport moves.
    const frame = await card.evaluate(async item => {
      const img = item.querySelector("img");
      await img.decode();
      const r = img.getBoundingClientRect();
      const caption = item.querySelector(".watch-catch__name").getBoundingClientRect();
      return { difference: Math.abs(r.width / r.height - img.naturalWidth / img.naturalHeight), gap: caption.top - r.bottom };
    });
    expect(frame.difference).toBeLessThan(.01);
    expect(frame.gap).toBeGreaterThan(0);
  }
});
