import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";

const textSpacing = `html { font-size: 200% !important; }
  * { line-height: 1.5 !important; letter-spacing: .12em !important; word-spacing: .16em !important; }
  p { margin-bottom: 2em !important; }`;

const rendered = page => page.evaluate(() => new Promise(resolve => {
  requestAnimationFrame(() => requestAnimationFrame(resolve));
}));

const geometry = page => page.locator(".afisha").evaluate(afisha => {
  const box = selector => {
    const element = afisha.querySelector(selector);
    const { x, y, width, height } = element.getBoundingClientRect();
    return { x, y: y + scrollY, width, height };
  };
  const current = afisha.querySelector('.afisha__print[data-position="0"]');
  const image = current.querySelector("img");
  return {
    frame: box(".afisha__frame"), change: box(".afisha__change"), order: box(".afisha__order summary"),
    label: current.dataset.orderLabel, name: current.dataset.caption, price: current.dataset.price,
    fit: getComputedStyle(image).objectFit, overflow: document.documentElement.scrollWidth - innerWidth,
  };
});

async function wholeCycle(page) {
  await page.locator(".afisha__change").scrollIntoViewIfNeeded();
  await rendered(page);
  const first = await geometry(page);
  for (let index = 0; index <= 5; index += 1) {
    const current = await geometry(page);
    for (const role of ["frame", "change", "order"]) {
      for (const axis of ["x", "y", "width", "height"]) {
        expect(Math.abs(current[role][axis] - first[role][axis]), `${role} ${axis}, photo ${index + 1}`).toBeLessThanOrEqual(1);
      }
    }
    expect(current.fit).toBe("contain");
    expect(current.overflow).toBeLessThanOrEqual(1);
    await expect(page.locator(".afisha__name")).toHaveText(current.name);
    await expect(page.locator(".afisha__price")).toHaveText(current.price);
    // The existing disclosure glyph is exposed by some browsers; sizing text must stay absent.
    const label = current.label.split(/\s+/u).map(word => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+");
    await expect(page.locator(".afisha__order summary")).toHaveAccessibleName(new RegExp(`^${label}(?:\\s+[+−])?$`));
    if (index < 5) await page.locator(".afisha__change").press("Enter");
  }
  await expect(page.locator(".afisha")).toHaveAttribute("data-photo-index", "1");
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("seledkin-theme", "dark"));
  await page.route(/mc\.yandex|api\.mapbox/, route => route.abort());
});

test("afisha captions keep the complete photo and controls still through all products, resizing and enlarged text @afisha", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("?audit=afisha-caption-layout");
  await page.evaluate(() => document.fonts.ready);
  // The same page recalculates the slot when available width and user text settings change.
  for (const width of [390, 360, 430, 320]) {
    await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
    await rendered(page);
    await wholeCycle(page);
  }
  await page.route("**/qa-reflow-serif.ttf", async route => route.fulfill({
    body: await readFile(new URL("../fixtures/fonts/DejaVuSerif.ttf", import.meta.url)),
    contentType: "font/ttf",
  }));
  await page.addStyleTag({ content: `
    @font-face { font-family: "QA Reflow Serif"; src: url("/qa-reflow-serif.ttf"); }
    :root { --serif: "QA Reflow Serif", serif; }
  ` });
  await page.addStyleTag({ content: textSpacing });
  await rendered(page);
  await page.evaluate(() => document.fonts.ready);
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
    await rendered(page);
    const overlapsHarpoon = await page.locator(".afisha__catalog").evaluate(link => {
      const text = document.createRange();
      text.selectNodeContents(link.querySelector("span"));
      const harpoon = link.querySelector("svg").getBoundingClientRect();
      return [...text.getClientRects()].some(line =>
        line.top < harpoon.bottom && line.bottom > harpoon.top && line.right > harpoon.left);
    });
    expect(overlapsHarpoon).toBe(false);
    await wholeCycle(page);
    await page.locator(".afisha__order summary").press("Enter");
    await wholeCycle(page);
    await page.locator(".afisha__change").scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath(`afisha-${width}-enlarged.png`) });
    await page.locator(".afisha__order summary").press("Enter");
  }
});

test("afisha keeps its disclosure sign and counter with their labels without repeating accessible names @afisha", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("?audit=afisha-counter-layout");
  await page.evaluate(() => document.fonts.ready);
  await rendered(page);
  // A nonzero duration, even 0.001ms, can leave these captions black on blue
  // in WebKit before the normal contrast audit sees the settled colours.
  const captions = page.locator(".afisha__name, .afisha__price, .afisha__count, .afisha__order-label");
  await expect(captions).toHaveCount(4);
  const delayed = await captions.evaluateAll(nodes => nodes.filter(node =>
    getComputedStyle(node).transitionDuration.split(",").some(time => parseFloat(time) > 0)
  ).map(node => node.className));
  expect(delayed).toEqual([]);
  for (const index of [0, 3]) {
    if (index) for (let step = 0; step < index; step += 1) await page.locator(".afisha__change").press("Enter");
    const gap = await page.locator(".afisha__order-label").evaluate(label => {
      const range = document.createRange();
      range.selectNodeContents(label.firstChild);
      const before = [...range.getClientRects()].filter(rect => rect.width > 0);
      const pseudo = getComputedStyle(label, "::after");
      const content = pseudo.content;
      // Temporarily materialize the inline pseudo-element to measure its last
      // glyph. Original text rectangles must stay identical during the probe.
      const probe = document.createElement("span");
      probe.setAttribute("aria-hidden", "true");
      probe.textContent = content.slice(1, -1);
      for (const property of ["display", "fontFamily", "fontSize", "fontWeight", "fontStyle", "lineHeight", "whiteSpace", "marginInlineStart", "letterSpacing", "wordSpacing"]) probe.style[property] = pseudo[property];
      const canvas = document.createElement("canvas").getContext("2d");
      canvas.font = pseudo.font;
      const expected = parseFloat(pseudo.marginInlineStart) + canvas.measureText("\u00a0").width + (parseFloat(pseudo.letterSpacing) || 0) + (parseFloat(pseudo.wordSpacing) || 0);
      const style = document.createElement("style");
      style.textContent = '.afisha__order-label[data-inline-probe]::after { content: none !important; }';
      document.head.append(style);
      label.dataset.inlineProbe = "";
      label.append(probe);
      const after = [...range.getClientRects()].filter(rect => rect.width > 0);
      const last = after.at(-1);
      const glyph = document.createRange();
      glyph.setStart(probe.firstChild, probe.textContent.length - 1);
      glyph.setEnd(probe.firstChild, probe.textContent.length);
      const sign = glyph.getBoundingClientRect();
      const actual = sign.left - last.right;
      probe.remove();
      delete label.dataset.inlineProbe;
      style.remove();
      return { expected, actual, lineDelta: Math.abs(sign.top - last.top),
        textMoved: before.length !== after.length ? Infinity : Math.max(...before.map((rect, i) => Math.max(Math.abs(rect.width - after[i].width), Math.abs(rect.top - after[i].top)))),
        content,
        detachedContent: getComputedStyle(label.closest("summary"), "::after").content };
    });
    expect(gap.textMoved).toBeLessThanOrEqual(1);
    expect(gap.actual).toBeGreaterThanOrEqual(0);
    expect(Math.abs(gap.actual - gap.expected)).toBeLessThanOrEqual(1);
    expect(gap.lineDelta).toBeLessThanOrEqual(1);
    expect(gap.content).toBe('"\u00a0+"');
    expect(gap.detachedContent).toBe("none");
  }
  await page.locator(".afisha__frame").press("ArrowRight");
  await page.locator(".afisha__frame").press("ArrowRight");
  await page.setViewportSize({ width: 320, height: 568 });
  await page.addStyleTag({ content: textSpacing });
  await page.evaluate(() => document.fonts.ready);
  await rendered(page);
  const titleLines = await page.locator(".afisha__title").evaluate(title => {
    const walker = document.createTreeWalker(title, NodeFilter.SHOW_TEXT);
    const lines = [];
    while (walker.nextNode()) {
      const range = document.createRange();
      range.selectNodeContents(walker.currentNode);
      for (const rect of range.getClientRects()) if (rect.width) lines.push({ left: rect.left, right: rect.right });
    }
    return { lines, width: innerWidth };
  });
  for (const line of titleLines.lines) {
    expect(line.left).toBeGreaterThanOrEqual(-1);
    expect(line.right).toBeLessThanOrEqual(titleLines.width + 1);
  }
  const change = page.locator(".afisha__change");
  await expect(change).toHaveAccessibleName("Ещё из лавки");
  await expect(page.locator(".afisha__name")).toHaveCount(1);
  await expect(page.locator(".afisha__price")).toHaveCount(1);
  await expect(page.locator(".afisha__order-label")).toHaveCount(1);
  for (const copy of await page.locator(".afisha__caption-size, .afisha__order-label-size").all()) {
    await expect(copy).toHaveAttribute("aria-hidden", "true");
    expect(await copy.evaluate(element => getComputedStyle(element).visibility)).toBe("hidden");
  }
  const position = page.locator(".afisha__change-position");
  const count = await position.locator(".afisha__count").boundingBox();
  const arrow = await position.locator("svg").boundingBox();
  expect(arrow.y).toBeLessThan(count.y + count.height);
  expect(count.y).toBeLessThan(arrow.y + arrow.height);
  expect(arrow.x).toBeGreaterThan(count.x + count.width);
  await change.scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath("afisha-counter-320-enlarged.png") });
  await change.press("Enter");
  await expect(page.locator(".afisha")).toHaveAttribute("data-photo-index", "2");
});
