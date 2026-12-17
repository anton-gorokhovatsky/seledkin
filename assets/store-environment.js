import { storeClock, storeStatus } from "./store-time.js";
import { seaLight } from "./sea-light.js";

const root = document.documentElement;
const statuses = [...document.querySelectorAll("[data-store-status]")];
const deliveryNotice = document.querySelector(".delivery-waybill__notice");
const deliveryThrough = deliveryNotice?.querySelector("[data-delivery-through]")?.dateTime;
const shopDelivery = document.querySelector("[data-shop-delivery-through]");
const deliveryPaused = document.querySelector("[data-shop-delivery-paused]");
let timer;

function update() {
  window.clearTimeout(timer);
  if (document.hidden) return;
  const now = new Date();
  if (deliveryThrough || shopDelivery) {
    const today = storeClock(now)?.date;
    const resumes = shopDelivery?.dataset.shopDeliveryResumes;
    const resumed = Boolean(today && resumes && today >= resumes);
    const showNotice = Boolean(today && deliveryThrough && today <= deliveryThrough && !resumed);
    if (deliveryNotice) deliveryNotice.hidden = !showNotice;
    if (shopDelivery) {
      const paused = Boolean(today && today > shopDelivery.dataset.shopDeliveryThrough && !resumed);
      shopDelivery.hidden = !today || paused;
      if (deliveryPaused) deliveryPaused.hidden = !paused || showNotice;
    }
  }
  const status = storeStatus(now);
  for (const node of statuses) {
    if (status && node.textContent !== status.label) node.textContent = status.label;
    node.hidden = !status;
  }
  const light = seaLight(now);
  if (light) {
    root.dataset.seaLight = light.phase;
    root.style.setProperty("--sea-silver", light.silver);
    root.style.setProperty("--sea-warmth", light.warmth);
    root.style.setProperty("--sea-light-position", `${light.position}%`);
  }
  // One refresh per minute; opening and closing boundaries are handled precisely.
  // No live region: unchanged hours must not repeatedly interrupt screen readers.
  const nextMinute = 60_000 - now.getSeconds() * 1000 - now.getMilliseconds();
  timer = window.setTimeout(update, Math.min(nextMinute, status?.nextChange ?? nextMinute) + 50);
}

document.addEventListener("visibilitychange", update);
if (deliveryThrough || shopDelivery) window.addEventListener("pageshow", update);
update();
