import { store } from "./store-data.js";
import { storeClock, storeStatus } from "./store-time.js";
import { seaLight } from "./sea-light.js";

const root = document.documentElement;
const footerHours = document.querySelector(".source-footer__hours");
const footerLead = footerHours?.parentElement;
const footerTitle = document.querySelector(".source-footer__heading h2");
const regularTitle = footerTitle?.textContent;
// Keep the original invitation, including its live delivery span, for reopening.
const regularLead = footerLead ? [...footerLead.childNodes] : [];
// Only replace the schedule itself. Contacts also contain a separate status
// and the build markers, and the footer has its own sentence punctuation.
const hoursLabels = [
  document.querySelector("#menu-service-title"),
  footerHours,
].filter(Boolean).map(element => [...element.childNodes].find(node => node.nodeType === Node.TEXT_NODE && node.data.trim()))
  .filter(Boolean).map(node => ({ node, regular: node.data }));
const deliverySchedule = document.querySelector("[data-shop-delivery-through]")?.dataset;
let timer, displayedDate;
const trackedContacts = new WeakSet();
function refreshPage() {
  const contacts = document.querySelector("#contacts [data-store-status]")?.parentElement;
  if (contacts && !trackedContacts.has(contacts)) {
    const node = [...contacts.childNodes].find(n => n.nodeType === Node.TEXT_NODE && n.data.trim());
    if (node) hoursLabels.push({ node, regular: node.data });
    trackedContacts.add(contacts);
  }
  displayedDate = undefined;
  update();
}

// These are calendar dates in Moscow. Use UTC for arithmetic on the date
// keys so the viewer's time zone cannot move a holiday to a different day.
function specialHoursLabel(day) {
  const hours = store.exceptions[day];
  if (hours === undefined) return "";
  const date = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", timeZone: "UTC" });
  const stamp = Date.parse(day);
  const label = date.format(stamp).replace(" ", " ");
  if (hours) return `${label} с ${hours.open} до ${hours.close}`;

  const dayMs = 86_400_000;
  const closed = value => store.exceptions[new Date(value).toISOString().slice(0, 10)] === null;
  let first = stamp, last = stamp;
  while (closed(first - dayMs)) first -= dayMs;
  while (closed(last + dayMs)) last += dayMs;
  if (first === last || !date.formatRange) return `${label} — выходной`;
  const range = date.formatRange(first, last).replace(/\s*[–—-]\s*/u, "–").replace(/(\d)\s+/gu, "$1 ");
  return `${range} — выходные`;
}

function update() {
  window.clearTimeout(timer);
  if (document.hidden) return;
  const now = new Date();
  const today = storeClock(now)?.date;
  const deliveryNotice = document.querySelector(".delivery-waybill__notice");
  const deliveryThrough = deliveryNotice?.querySelector("[data-delivery-through]")?.dateTime;
  const deliveryOffers = document.querySelectorAll("[data-shop-delivery-through]");
  const deliveryPaused = document.querySelector("[data-shop-delivery-paused]");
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
    const special = specialHoursLabel(day);
    for (const { node, regular } of hoursLabels) {
      node.data = special ? special + (regular.endsWith(".") ? "." : "") : regular;
    }
    if (footerLead && footerTitle) {
      const closed = store.exceptions[today] === null;
      if (closed && footerHours.nextSibling) {
        footerTitle.textContent = "Лосось на вахте";
        footerLead.replaceChildren(footerHours);
      } else if (!closed && !footerHours.nextSibling) {
        footerTitle.textContent = regularTitle;
        footerLead.replaceChildren(...regularLead);
      }
    }
    displayedDate = day;
  }
  for (const node of document.querySelectorAll("[data-store-status]")) {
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
document.addEventListener("shop:page", refreshPage);
refreshPage();
