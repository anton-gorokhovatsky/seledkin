import { test, expect } from '@playwright/test';

test('action labels stay vertically centred and editorial harpoons stay beside their text @editorial-links', async ({ page }, testInfo) => {
  const evidence = [];
  for (const width of [1440, 1024, 390, 320]) {
    await page.setViewportSize({ width, height: 1000 });
    for (const route of ['', 'catalog/', 'about/', 'recipes/', 'journal/', 'recipes/692/', '404.html']) {
      await page.goto(`${route}?audit=action-centering`);
      await page.evaluate(() => document.fonts.ready);
      const targets = page.locator('.source-hero__actions > .source-hero__journal-link:visible, .editorial-link:visible, .recipe-card__read:visible, .recipe-jump a:visible, .afisha__actions > a:visible, .founder-source__source-link:visible');
      const readings = await targets.evaluateAll(nodes => nodes.map(el => {
        const css = getComputedStyle(el), box = el.getBoundingClientRect();
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        const boxes = [];
        while (walker.nextNode()) {
          const node = walker.currentNode;
          if (!node.textContent.trim() || node.parentElement.closest('svg, [hidden], .visually-hidden')) continue;
          const range = document.createRange(); range.selectNodeContents(node);
          boxes.push(...range.getClientRects());
        }
        const top = Math.min(...boxes.map(b => b.top)), bottom = Math.max(...boxes.map(b => b.bottom));
        const firstLine = boxes.filter(b => Math.abs(b.top - top) < 2);
        const singleLine = boxes.every(b => Math.abs(b.top - top) < 2);
        const arrow = el.matches('.editorial-link') && el.querySelector('svg[viewBox="0 0 32 18"]');
        return { label: el.textContent.trim().replace(/\s+/g, ' '), height: box.height,
          offset: (top + bottom) / 2 - (box.top + box.bottom) / 2,
          clipped: top < box.top - 1 || bottom > box.bottom + 1,
          lineHeight: parseFloat(css.lineHeight),
          arrowGap: arrow && singleLine ? arrow.getBoundingClientRect().left - Math.max(...firstLine.map(b => b.right)) : null,
          intendedGap: parseFloat(css.columnGap) };
      }));
      for (const reading of readings) {
        expect(reading.height, `${width} ${route} ${reading.label}`).toBeGreaterThanOrEqual(44);
        // Text range boxes include the font's ascenders and descenders. Allow
        // their optical asymmetry, but not the former 10px top-pinned line.
        expect(Math.abs(reading.offset), `${width} ${route} ${reading.label}`).toBeLessThan(4);
        expect(reading.clipped, `${width} ${route} ${reading.label}`).toBe(false);
        if (reading.arrowGap != null) {
          expect(reading.arrowGap, `${width} ${route} ${reading.label}`).toBeGreaterThanOrEqual(0);
          expect(reading.arrowGap, `${width} ${route} ${reading.label}`).toBeLessThanOrEqual(reading.intendedGap + 4);
        }
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width} ${route}`).toBeLessThanOrEqual(1);
      evidence.push({width, route, readings});
    }
  }
  await testInfo.attach('action-centering', { body: JSON.stringify(evidence, null, 2), contentType: 'application/json' });
});


test('homepage action controls keep their layout, full labels and first-line harpoon @hero-actions @hero-journal @control-optics', async ({ page }, testInfo) => {
  await page.route(/mc\.yandex|api\.mapbox/, route => route.abort());
  const evidence = [];
  for (const theme of ['light', 'dark']) {
    await page.addInitScript(value => localStorage.setItem('seledkin-theme', value), theme);
    for (const width of [1440, 1024]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.goto('?audit=hero-action-axis');
      await page.evaluate(() => document.fonts.ready);
      for (const enlarged of [false, true]) {
        if (enlarged) await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
        const readings = await page.locator('.source-hero__actions > a').evaluateAll(links => links.map(link => {
          const label = link.querySelector('span'), css = getComputedStyle(label);
          const range = document.createRange(); range.selectNodeContents(label);
          const lines = [...range.getClientRects()].filter(rect => rect.width > 0);
          const lineCount = new Set(lines.map(rect => Math.round(rect.top))).size;
          const probe = document.createElement('span');
          probe.style.cssText = 'display:inline-block;width:0;height:0;margin:0;padding:0;vertical-align:baseline';
          label.prepend(probe);
          const baseline = probe.getBoundingClientRect().top; probe.remove();
          const canvas = document.createElement('canvas').getContext('2d');
          canvas.font = `${css.fontStyle} ${css.fontWeight} ${css.fontSize} ${css.fontFamily}`;
          const cap = canvas.measureText('I').actualBoundingBoxAscent;
          const labelText = label.textContent.trim();
          const ink = canvas.measureText(css.textTransform === 'uppercase' ? labelText.toUpperCase() : labelText);
          const firstCapCentre = baseline - cap / 2;
          const box = link.getBoundingClientRect(), arrow = link.querySelector('svg')?.getBoundingClientRect();
          return { label: label.textContent, lineCount, firstCapCentre,
            inkCentre: baseline + (ink.actualBoundingBoxDescent - ink.actualBoundingBoxAscent) / 2,
            capCentre: firstCapCentre + (lineCount - 1) * parseFloat(css.lineHeight) / 2,
            top: box.top, bottom: box.bottom, height: box.height, width: box.width,
            centre: box.top + box.height / 2,
            arrowAxis: arrow ? arrow.top + arrow.height / 2 : null,
            clipped: lines.some(rect => rect.left < box.left - 1 || rect.right > box.right + 1) };
        }));
        for (const reading of readings) {
          expect(reading.height).toBeGreaterThanOrEqual(44);
          expect(reading.clipped, reading.label).toBe(false);
        }
        if (!enlarged) {
          for (const reading of readings) {
            expect(reading.lineCount, reading.label).toBe(1);
            expect(Math.abs(reading.inkCentre - reading.centre), reading.label).toBeLessThan(1.5);
          }
          expect(Math.abs(readings[0].inkCentre - readings[1].inkCentre)).toBeLessThan(1.5);
        }
        expect(Math.abs(readings[1].arrowAxis - readings[1].firstCapCentre), 'harpoon follows first capital line').toBeLessThan(.75);
        // The aligned physical controls also need to preserve their size and
        // placement when the label wraps at enlarged text.
        if (Math.min(readings[0].bottom, readings[1].bottom) > Math.max(readings[0].top, readings[1].top)) {
          expect(Math.abs(readings[0].centre - readings[1].centre), `${theme} ${width}px control row`).toBeLessThan(.75);
        } else expect(readings[1].top).toBeGreaterThanOrEqual(readings[0].bottom);
        evidence.push({ theme, width, enlarged, readings });
        if (width === 1440) await page.locator('.source-hero__actions').screenshot({ path: testInfo.outputPath(`${theme}-${enlarged ? 'text200' : 'normal'}.png`) });
      }
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('?audit=hero-action-mobile');
  await expect(page.locator('.source-hero__actions')).toBeHidden();
  await expect(page.locator('.afisha__frame')).toBeVisible();
  await testInfo.attach('visible-axis', { body: JSON.stringify(evidence, null, 2), contentType: 'application/json' });
});

// Include the painted pixels: a baseline probe plus the descender of Ц can
// mask a raised label. Sample КАТАЛОГ, before the descending part of ЦЕНЫ.
test.describe('catalog button on a high-density screen', () => {
  test.use({ deviceScaleFactor: 2 });
  test('the capitals have equal visible padding @hero-actions @hero-journal @control-optics', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto('?audit=hero-button-ink');
    const button = page.locator('.source-hero__actions > .source-button');
    await page.evaluate(() => document.fonts.ready);
    const png = await button.screenshot();
    const margins = await page.evaluate(async data => {
      const image = new Image();
      image.src = 'data:image/png;base64,' + data;
      await image.decode();
      const canvas = document.createElement('canvas');
      const { width, height } = image;
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image, 0, 0);
      const { data: pixels } = ctx.getImageData(0, 0, width, height);
      const rows = [];
      for (let y = Math.floor(height / 4); y < height * .75; y++) {
        for (let x = Math.floor(width / 4); x < width / 2; x++) {
          if (pixels[(y * width + x) * 4] < 110) {
            rows.push(y);
            break;
          }
        }
      }
      return { top: rows[0], bottom: height - 1 - rows.at(-1), ink: rows.length };
    }, png.toString('base64'));
    expect(margins.ink).toBeGreaterThan(10);
    expect(Math.abs(margins.top - margins.bottom), JSON.stringify(margins)).toBeLessThanOrEqual(2);
  });

  test('both harpoons balance inside their circles after activation @control-optics', async ({ page }) => {
    await page.setViewportSize({ width: 1512, height: 982 });
    await page.goto('?audit=harpoon-ink');
    const next = page.locator('[data-hero-journal-next]');
    const previous = page.locator('[data-hero-journal-previous]');
    await next.click();
    await page.mouse.move(0, 0);
    await expect(previous).toBeEnabled();
    await expect(page.locator('[data-hero-journal-counter]')).toHaveText('2 из 5');
    const axes = [];
    for (const button of [previous, next]) {
      const shot = await button.screenshot({ animations: 'disabled' });
      const centre = await page.evaluate(async data => {
        const image = new Image();
        image.src = 'data:image/png;base64,' + data;
        await image.decode();
        const canvas = document.createElement('canvas');
        const w = canvas.width = image.width, h = canvas.height = image.height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(image, 0, 0);
        const pixels = ctx.getImageData(0, 0, w, h).data;
        // The middle strip excludes the rim. Weight the head, shaft and
        // hook by contrast against the glass immediately above the mark.
        const paper = pixels[(Math.floor(h / 4) * w + Math.floor(w / 2)) * 4];
        let mass = 0, x = 0, y = 0;
        for (let j = Math.floor(h / 4); j < h * .75; j++) {
          for (let i = Math.floor(w / 5); i < w * .8; i++) {
            // The automatic watch changes the sign of the contrast at closing.
            const ink = Math.max(0, Math.abs(paper - pixels[(j * w + i) * 4]) - 15);
            mass += ink;
            x += ink * (i + .5 - w / 2);
            y += ink * (j + .5 - h / 2);
          }
        }
        return { x: x / mass, y: y / mass, mass };
      }, shot.toString('base64'));
      expect(centre.mass).toBeGreaterThan(1000);
      expect(Math.abs(centre.x), JSON.stringify(centre)).toBeLessThan(2);
      expect(Math.abs(centre.y), JSON.stringify(centre)).toBeLessThan(2);
      axes.push(centre.y);
    }
    expect(Math.abs(axes[0] - axes[1])).toBeLessThan(1.5);
    await previous.click();
    await expect(page.locator('[data-hero-journal-counter]')).toHaveText('1 из 5');
  });
});
