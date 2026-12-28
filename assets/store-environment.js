import { store } from "./store-data.js";
import { storeClock, storeStatus } from "./store-time.js";
import { seaLight } from "./sea-light.js";

const root = document.documentElement;
const statuses = [...document.querySelectorAll("[data-store-status]")];
// Only replace the schedule itself. Contacts also contain a separate status
// and the build markers, and the footer has its own sentence punctuation.
const hoursLabels = [
  document.querySelector("#menu-service-title"),
  document.querySelector("#contacts [data-store-status]")?.parentElement,
  document.querySelector(".source-footer__hours"),
].filter(Boolean).map(element => [...element.childNodes].find(node => node.nodeType === Node.TEXT_NODE && node.data.trim()))
  .filter(Boolean).map(node => ({ node, regular: node.data }));
const deliveryNotice = document.querySelector(".delivery-waybill__notice");
const deliveryThrough = deliveryNotice?.querySelector("[data-delivery-through]")?.dateTime;
const deliveryOffers = document.querySelectorAll("[data-shop-delivery-through]");
const deliverySchedule = deliveryOffers[0]?.dataset;
const deliveryPaused = document.querySelector("[data-shop-delivery-paused]");
let timer, displayedDate;

function update() {
  window.clearTimeout(timer);
  if (document.hidden) return;
  const now = new Date();
  const today = storeClock(now)?.date;
  if (deliveryThrough || deliverySchedule) {
    const resumes = deliverySchedule?.shopDeliveryResumes;
    const resumed = Boolean(today && resumes && today >= resumes);
    const showNotice = Boolean(today && deliveryThrough && today <= deliveryThrough && !resumed);
    if (deliveryNotice) deliveryNotice.hidden = !showNotice;
    if (deliverySchedule) {
      const paused = Boolean(today && today > deliverySchedule.shopDeliveryThrough && !resumed);
      for (const offer of deliveryOffers) offer.hidden = !today || paused;
      if (deliveryPaused) deliveryPaused.hidden = !paused || showNotice;
    }
  }
  const status = storeStatus(now);
  // When today's shift ends, the status can already refer to tomorrow's special opening.
  const next = status && !status.isOpen && !Object.hasOwn(store.exceptions, today)
    ? new Date(now.getTime() + status.nextChange) : now;
  const day = next === now ? today : storeClock(next)?.date;
  if (day !== displayedDate) {
    const hours = store.exceptions[day];
    const date = hours && next.toLocaleDateString("ru-RU", {
      timeZone: store.timeZone, day: "numeric", month: "long",
    }).replace(" ", " ");
    for (const { node, regular } of hoursLabels) {
      node.data = hours ? `${date} с ${hours.open} до ${hours.close}${regular.endsWith(".") ? "." : ""}` : regular;
    }
    displayedDate = day;
  }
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
window.addEventListener("pageshow", update);
update();
