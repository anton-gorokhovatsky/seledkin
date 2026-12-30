import { readFileSync } from "node:fs";
import { test, expect } from "@playwright/test";

test.use({ timezoneId: "Pacific/Honolulu", reducedMotion: "no-preference" });

async function connection(page, saveData, effectiveType = "4g") {
  await page.addInitScript(({ saveData, effectiveType }) => {
    window.testConnection = Object.assign(new EventTarget(), { saveData, effectiveType });
    Object.defineProperty(navigator, "connection", { value: window.testConnection, configurable: true });
  }, { saveData, effectiveType });
}

test("shop status crosses Moscow boundaries without overriding an explicit watch @store-environment", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-10-01T07:59:00Z") });
  await page.clock.pauseAt(new Date("2026-10-01T07:59:58Z"));
  await page.addInitScript(() => localStorage.setItem("seledkin-theme", "dark"));
  await page.goto("");
  await expect(page.locator("#contacts [data-store-status]")).toHaveText("Откроемся сегодня в 11:00");
  await page.clock.fastForward(3_000);
  await expect(page.locator("#contacts [data-store-status]")).toHaveText("Сегодня открыто до 20:00");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.clock.fastForward(9 * 3_600_000);
  for (const node of await page.locator("[data-store-status]").all()) {
    await expect(node).toHaveText("Откроемся завтра в 11:00");
    await expect(node).not.toHaveAttribute("aria-live");
  }
  await expect(page.locator("#contacts .contacts-source__details")).toContainText("Ежедневно с 11:00 до 20:00");
  await expect(page.locator("#menu-service-title")).toHaveText("Ежедневно с 11:00 до 20:00");
  await expect(page.locator(".source-footer__lead")).toContainText("Каждый день с 11:00 до 20:00");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.clock.fastForward(4 * 3_600_000);
  await expect(page.locator("#contacts [data-store-status]")).toHaveText("Откроемся сегодня в 11:00");
});

test("the New Year schedule agrees in the menu, contacts and footer @store-environment", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.install({ time: new Date("2026-12-30T16:59:00Z") });
  await page.clock.pauseAt(new Date("2026-12-30T16:59:59Z"));
  await page.goto("?audit=holiday-hours");
  const at = async time => page.clock.fastForward(Date.parse(time + "+03:00") - await page.evaluate(() => Date.now()));
  const status = async label => {
    for (const place of ["[data-menu]", "#contacts", ".source-footer"]) {
      await expect(page.locator(place + " [data-store-status]")).toHaveText(label);
    }
  };
  const special = async hours => {
    await expect(page.locator("#menu-service-title")).toHaveText(hours);
    await expect(page.locator("#contacts .contacts-source__details")).toContainText(hours);
    await expect(page.locator(".source-footer__hours")).toHaveText(hours + ".");
  };
  await status("Сегодня открыто до 20:00");
  await at("2026-12-30T20:00:01");
  await status("Откроемся завтра в 11:00");
  await special("31 декабря с 11:00 до 16:00");
  await at("2026-12-31T10:59:59");
  await status("Откроемся сегодня в 11:00");
  await at("2026-12-31T11:00:01");
  await status("Сегодня открыто до 16:00");
  await page.reload();
  await special("31 декабря с 11:00 до 16:00");
  await status("Сегодня открыто до 16:00");
  await at("2026-12-31T16:00:01");
  await status("Откроемся 4 января в 11:00");
  const invitation = page.locator(".source-footer__lead");
  await expect(invitation).toContainText("Можно приехать", { useInnerText: true });
  await at("2027-01-01T00:00:01");
  await expect(page.locator(".source-footer__heading h2")).toHaveText("Лосось на вахте");
  await expect(invitation).toHaveText("1–3 января — выходные.", { useInnerText: true });
  await special("1–3 января — выходные");
  await status("Откроемся 4 января в 11:00");
  await at("2027-01-02T12:00:00");
  await page.reload();
  await special("1–3 января — выходные");
  await status("Откроемся 4 января в 11:00");
  await expect(invitation).toHaveText("1–3 января — выходные.", { useInnerText: true });
  await at("2027-01-03T12:00:00");
  await special("1–3 января — выходные");
  await status("Откроемся завтра в 11:00");
  await at("2027-01-04T00:00:01");
  await status("Откроемся сегодня в 11:00");
  await expect(page.locator("#menu-service-title")).toHaveText("Ежедневно с 11:00 до 20:00");
  await expect(page.locator("#contacts .contacts-source__details")).toContainText("Ежедневно с 11:00 до 20:00");
  await expect(page.locator(".source-footer__hours")).toHaveText("Каждый день с 11:00 до 20:00.");
  await at("2027-01-04T11:00:01");
  await expect(page.locator(".source-footer__heading h2")).toHaveText("Лосось на вахте — заходите в лавку");
  await status("Сегодня открыто до 20:00");
  await expect(invitation).toContainText("Можно приехать за рыбой и деликатесами", { useInnerText: true });
  const delivery = page.locator("main [data-shop-delivery-through]");
  await expect(invitation.locator("[data-shop-delivery-through]")).toBeVisible({ visible: await delivery.isVisible() });
});

test("the delivery notice expires at midnight in Moscow @delivery", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.install({ time: new Date("2026-12-27T20:59:50Z") });
  await page.clock.pauseAt(new Date("2026-12-27T20:59:58Z"));
  await page.goto("?audit=delivery-expiry#delivery");
  const notice = page.locator(".delivery-waybill__notice");
  await expect(notice).toBeVisible();
  await page.clock.fastForward(1_000);
  await expect(notice).toBeVisible();
  await page.clock.fastForward(1_100);
  await expect(notice).toBeHidden();
  await expect(notice).toHaveCSS("display", "none");
  await expect(page.locator("[data-shop-delivery-paused]")).toBeVisible();
  await page.reload();
  await expect(notice).toBeHidden();
  await expect(page.locator(".delivery-waybill__price")).toBeHidden();
  await expect(page.locator("[data-shop-delivery-paused]")).toBeVisible();
});

test("shop delivery terms pause after the last Moscow day across both pages @delivery", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.install({ time: new Date("2026-12-20T20:59:50Z") });
  await page.clock.pauseAt(new Date("2026-12-20T20:59:58Z"));
  const terms = page.locator("main [data-shop-delivery-through]");
  const invitation = page.locator(".source-footer__lead");
  const visit = "Можно приехать за рыбой и деликатесами";
  const checkInvitation = active => expect(invitation).toContainText(
    active ? `${visit} или заказать доставку.` : `${visit}.`, { useInnerText: true });
  const paused = page.locator("[data-shop-delivery-paused]");
  await page.goto("about/?audit=delivery-pause");
  await checkInvitation(true);
  await page.goto("catalog/?audit=delivery-pause");
  await expect(terms).toBeVisible();
  await expect(terms).toContainText("490 ₽");
  await checkInvitation(true);
  await page.goto("?audit=delivery-pause#delivery");
  await expect(terms).toBeVisible();
  await expect(terms).toContainText("в течение двух часов");
  await checkInvitation(true);
  await page.clock.fastForward(2_100);
  await expect(terms).toBeHidden();
  await checkInvitation(false);
  await expect(page.locator(".delivery-waybill__notice")).toBeVisible();
  await expect(page.locator("#delivery-order a[href^='tel:']")).toBeVisible();
  await page.goto("catalog/?audit=delivery-pause");
  await expect(terms).toBeHidden();
  await expect(paused).toBeVisible();
  await checkInvitation(false);
  const { resumesOn } = JSON.parse(readFileSync(new URL("../../content/site.json", import.meta.url), "utf8")).delivery.holiday;
  const offers = page.locator("[data-shop-delivery-through]");
  expect(await offers.evaluateAll(nodes => nodes.map(node => node.getAttribute("data-shop-delivery-resumes"))))
    .toEqual([resumesOn, resumesOn]);
  const returnDate = resumesOn ?? "2027-01-08";
  const midnight = Date.parse(`${returnDate}T00:00:00+03:00`);
  await page.clock.fastForward(midnight - 2_000 - await page.evaluate(() => Date.now()));
  await expect(terms).toBeHidden();
  await expect(paused).toBeVisible();
  await checkInvitation(false);
  // Only simulate the return when the shop hasn't announced a date yet.
  if (!resumesOn) {
    await offers.evaluateAll((nodes, date) => {
      for (const node of nodes) node.dataset.shopDeliveryResumes = date;
    }, returnDate);
    await page.evaluate(() => window.dispatchEvent(new Event("pageshow")));
    await expect(terms).toBeHidden();
    await expect(paused).toBeVisible();
    await checkInvitation(false);
  }
  await page.clock.fastForward(2_100);
  await expect(terms).toBeVisible();
  await expect(paused).toBeHidden();
  await checkInvitation(true);
});

test("sunlight shares one state between the hero and menu, below their text @store-environment", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.setFixedTime(new Date("2026-10-01T15:00:00Z"));
  await page.addInitScript(() => localStorage.setItem("seledkin-theme", "light"));
  await page.goto("");
  await expect(page.locator("html")).toHaveAttribute("data-sea-light", "evening");
  // WebKit can expose the new root state before painting its inherited styles.
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const heroField = await page.locator(".source-hero").evaluate(node => getComputedStyle(node, "::before").backgroundImage);
  await page.locator("[data-menu-toggle]").click();
  await expect.poll(() => page.locator(".site-menu__layout").evaluate(node => getComputedStyle(node, "::before").backgroundImage)).toBe(heroField);
  await page.getByRole("radio", { name: "Ночная", exact: true }).check();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator("html")).toHaveAttribute("data-sea-light", "evening");
  await expect.poll(() => page.locator(".site-menu__layout").evaluate(node => getComputedStyle(node, "::before").opacity)).toBe("0.25");
  await page.emulateMedia({ contrast: "more" });
  await expect.poll(() => page.locator(".site-menu__layout").evaluate(node => getComputedStyle(node, "::before").display)).toBe("none");
});

test("save-data prevents video requests through theme changes and navigation until an explicit start", async ({ page }) => {
  await connection(page, true);
  const requests = [];
  page.on("request", request => { if (/\.mp4(?:\?|$)/.test(request.url())) requests.push(request.url()); });
  await page.goto("");
  await page.locator("[data-menu-toggle]").click();
  await page.getByRole("radio", { name: "Ночная", exact: true }).check();
  const toggle = page.locator("[data-menu] [data-sea-toggle]");
  await expect(toggle).toHaveText("Включить движение");
  expect(await page.locator("[data-theme-video-source][src]").count()).toBe(0);
  await page.goto("journal/698/");
  await page.locator("[data-menu-toggle]").click();
  await expect(toggle).toHaveText("Включить движение");
  expect(requests).toEqual([]);
  await toggle.focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => page.locator("[data-menu-sea-video]").evaluate(video => !video.paused && video.readyState >= 2)).toBe(true);
  expect(requests.length).toBeGreaterThan(0);
  await toggle.click();
  await expect.poll(() => page.locator("[data-menu-sea-video]").evaluate(video => video.paused)).toBe(true);
  await toggle.click();
  await page.evaluate(() => testConnection.dispatchEvent(new Event("change")));
  await expect.poll(() => page.locator("[data-menu-sea-video]").evaluate(video => !video.paused)).toBe(true);
  await page.evaluate(() => {
    testConnection.saveData = false;
    testConnection.dispatchEvent(new Event("change"));
    testConnection.saveData = true;
    testConnection.dispatchEvent(new Event("change"));
  });
  await expect(toggle).toHaveText("Включить движение");
  expect(await page.locator("[data-theme-video-source][src]").count()).toBe(0);
  const beforeReload = requests.length;
  await page.reload();
  await page.locator("[data-menu-toggle]").click();
  await expect(toggle).toHaveText("Включить движение");
  expect(requests.length).toBe(beforeReload);
});

test("2G also uses the poster and reduced motion stays the stronger preference", async ({ page }) => {
  await connection(page, false, "2g");
  const requests = [];
  page.on("request", request => { if (/\.mp4(?:\?|$)/.test(request.url())) requests.push(request.url()); });
  await page.goto("");
  await page.locator("[data-menu-toggle]").click();
  await expect(page.locator("[data-menu] [data-sea-toggle]")).toHaveText("Включить движение");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(page.locator("[data-menu] [data-sea-toggle]")).toBeHidden();
  await page.getByRole("radio", { name: "Ночная", exact: true }).check();
  expect(await page.locator("[data-theme-video-source][src]").count()).toBe(0);
  expect(requests).toEqual([]);
});
