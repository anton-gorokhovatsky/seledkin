import { archive, startNavigation } from "./radio-navigation.js";

// Playback starts with a user gesture. Until then the archive is ordinary HTML.

const root = document.querySelector(".radio");
const storageKey = "ks.fish.oleg.v1.";
const read = (key) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const save = (key, val) => {
  try {
    localStorage.setItem(key, String(val));
    return true;
  } catch {
    return false;
  }
};
const clock = (seconds) => Math.floor(seconds / 60) + ":" + String(Math.floor(seconds % 60)).padStart(2, "0");
const numbers = (n) => (Number.isFinite(n) ? n : 0);
const clamp = (t, duration) => Math.min(duration, Math.max(0, numbers(t)));
const spoken = (sec) => Math.floor(sec / 60) + " мин " + Math.floor(sec % 60) + " с";
function upgrade(link) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = link.className;
  Object.assign(button.dataset, link.dataset);
  if (link.id) button.id = link.id;
  button.append(...link.childNodes);
  link.replaceWith(button);
  return button;
}
const items = Array.from(root.querySelectorAll(".episode"), (row) => {
  const link = row.querySelector(".listen");
  const data = {
    id: row.id.slice("audio-".length),
    title: link.querySelector(".title").textContent,
    date: row.querySelector("time").textContent,
    src: link.href.split("#")[0],
    offset: Number(row.dataset.offset),
    duration: Number(row.dataset.duration),
    profile: row.dataset.profile.split(",").map(Number),
    alternate: row.dataset.alternate,
    source: row.querySelector(".station").href,
    chapters: Array.from(row.querySelectorAll(".subject"), (el) => ({
      start: Number(el.dataset.start),
      end: Number(el.dataset.end),
      label: el.querySelector(".line").textContent,
    })),
  };
  const button = upgrade(row.querySelector(".listen"));
  const chapters = Array.from(row.querySelectorAll(".subject"), upgrade);
  const key = storageKey + data.id;
  const pos = clamp(Number(read(key)), data.duration);
  return { row, data, button, chapters, key, position: pos >= data.duration - 0.5 ? 0 : pos, mode: "idle" };
});
const slot = root.querySelector("#controller").content.firstElementChild.cloneNode(true);
const $ = (selector) => slot.querySelector(selector);
const graph = $(".graph"),
  wave = $(".wave"),
  seek = $(".seek"),
  speed = $("select");
wave.classList.add("rest");
const heard = wave.cloneNode(true);
heard.setAttribute("class", "wave heard");
graph.insertBefore(heard, wave.nextSibling);
let current,
  media = null,
  bufferHint,
  timeout,
  request = 0,
  dragging = false,
  savedSecond = -1;
const storedRate = read(storageKey + "rate");
speed.value = Array.from(speed.options).some((o) => o.value === storedRate) ? storedRate : "1";
function stored(it, force = false) {
  const second = Math.floor(it.position);
  if (!force && second === savedSecond) return;
  savedSecond = second;
  if (!save(it.key, Math.floor(it.position * 10) / 10)) it.unavailable = true;
}
function saveLive() {
  if (!current) return;
  if (media && !dragging && !media.seeking && current.mode === "playing")
    current.position = clamp(media.currentTime - current.data.offset, current.data.duration);
  stored(current, true);
}
function active(it) {
  return it.mode === "playing" || it.mode === "loading";
}
function heading(it) {
  const on = active(it),
    label = it.data.title,
    after = it.position >= 1;
  it.row.classList.toggle("playing", it.mode === "playing");
  it.row.classList.toggle("loading", it.mode === "loading");
  const next = on ? "Приостановить" : after ? "Продолжить" : "Слушать";
  it.button.setAttribute(
    "aria-label",
    next +
      " «" +
      label +
      "»" +
      (!on && after ? " с " + clock(it.position) : "") +
      ", " +
      it.data.date +
      ", " +
      spoken(Math.round(it.data.duration)),
  );
  const cont = it.row.querySelector(".continue");
  cont.hidden = it === current || !after;
  if (!cont.hidden) cont.textContent = "Продолжить с " + clock(it.position);
  it.row.querySelector(".length").hidden = it === current || after;
}
function paint() {
  const { position: t, data } = current;
  const pos = clamp(t, data.duration);
  $(".now").textContent = clock(pos);
  if (!dragging) seek.value = String(Math.floor(pos));
  seek.setAttribute("aria-valuetext", spoken(pos) + " из " + spoken(Math.round(data.duration)));
  slot.style.setProperty("--done", ((100 * pos) / data.duration).toFixed(3) + "%");
  current.chapters.forEach((el, i) => {
    const chapter = data.chapters[i];
    if (t >= chapter.start && t < chapter.end) el.setAttribute("aria-current", "true");
    else el.removeAttribute("aria-current");
  });
  updateDock();
  if (current.mode === "error") {
    const link = $(".external");
    link.href = data.alternate
      ? data.alternate + (pos >= 1 ? "#t=" + encodeURIComponent(clock(pos)) : "")
      : data.source;
    link.textContent = data.alternate ? "Открыть в SoundCloud" : "Открыть на сайте радиостанции";
  }
}
function state(name) {
  current.mode = name;
  heading(current);
  clearTimeout(bufferHint);
  clearTimeout(timeout);
  $(".failure").hidden = name !== "error";
  $(".notice").textContent =
    name === "error"
      ? "Не удалось воспроизвести запись."
      : name === "ended"
        ? "Эфир закончился."
        : current.unavailable
          ? "Браузер не сохраняет место прослушивания после закрытия страницы."
          : "";
  if (name === "loading") {
    bufferHint = setTimeout(() => {
      notice.textContent = "Загружаем запись…";
      updateDock();
    }, 700);
    timeout = setTimeout(() => fail(media), 20000);
  }
  updateDock();
}
function clearMedia() {
  request++;
  clearTimeout(bufferHint);
  clearTimeout(timeout);
  const previous = media;
  media = null;
  if (previous) {
    previous.pause();
    previous.removeAttribute("src");
    previous.load();
  }
}
function fail(owner) {
  if (!owner || owner !== media) return;
  stored(current, true);
  clearMedia();
  state("error");
  paint();
}
function diagram() {
  // One stroke per speech window. The two paths share the recording's own amplitudes.
  const profile = current.data.profile;
  const v = Array.from({ length: 150 }, (_, i) => (profile[2 * i] + profile[2 * i + 1]) / 2);
  const d = v
    .map((s, i) => {
      const a = (Math.pow(s / 100, 2.4) * 46 + 2).toFixed(1);
      return "M" + (i * 4 + 2) + " " + (50 - a) + "v" + a * 2;
    })
    .join("");
  for (const path of graph.querySelectorAll("path")) path.setAttribute("d", d);
  const marks = $(".marks");
  marks.replaceChildren();
  for (const c of current.data.chapters) {
    const marker = document.createElement("i");
    marker.style.left = (100 * c.start) / current.data.duration + "%";
    marks.append(marker);
  }
}
const list = root.querySelector(".recordings");
const reduce = matchMedia("(prefers-reduced-motion: reduce)");
const transport = $(".transport");
const scrub = $(".scrub");
const notice = $(".notice");
const turns = new Set();
function settle() {
  for (const move of turns) move.cancel();
  turns.clear();
  root.querySelector(".departing-wave")?.remove();
}
reduce.addEventListener("change", settle);
window.addEventListener("resize", settle);
document.addEventListener("visibilitychange", settle);

// Measure the real controls, including wrapped buttons, plus one status line.
// Keep longer errors local to the affected episode.
function measureDeck() {
  const space = transport.getBoundingClientRect().bottom - slot.getBoundingClientRect().top;
  if (space <= 0) return;
  const height = parseFloat(getComputedStyle(slot).marginTop) + space + parseFloat(getComputedStyle(notice).lineHeight);
  list.style.setProperty("--deck-space", height + "px");
  list.classList.add("measured");
}

function turn(el, frames, duration, easing) {
  const move = el.animate(frames, { duration, easing });
  turns.add(move);
  move.onfinish = () => {
    turns.delete(move);
    if (el.classList.contains("departing-wave")) el.remove();
  };
}

// The outgoing graphic has no actions or media. Capture the current visible
// positions before cancelling an interrupted turn, including on a quick return.
function beforeSwitch(trigger, next) {
  const top = trigger.getBoundingClientRect().top;
  const motion = !reduce.matches && !document.hidden && typeof slot.animate === "function";
  const previous = root.querySelector(".departing-wave");
  const incoming = previous && next.row.contains(previous) ? Number(getComputedStyle(previous).opacity) : 0;
  const positions = [];
  if (motion) {
    const margin = slot.offsetHeight;
    for (const block of root.querySelectorAll(".record, .topics, .radio-header, .founder-source__channels")) {
      const rect = block.getBoundingClientRect();
      if (rect.bottom > -margin && rect.top < innerHeight + margin) positions.push([block, rect.top]);
    }
  }
  const opacity = Number(getComputedStyle(slot).opacity);
  const y = slot.offsetTop;
  settle();
  if (motion) {
    const wave = document.createElement("div");
    wave.className = "scrub departing-wave";
    wave.setAttribute("aria-hidden", "true");
    wave.style.top = y + "px";
    wave.style.setProperty("--done", slot.style.getPropertyValue("--done"));
    wave.append(graph.cloneNode(true));
    slot.parentElement.append(wave);
    const style = getComputedStyle(root);
    const ms = parseFloat(style.getPropertyValue("--feedback-duration"));
    turn(wave, [{ opacity }, { opacity: 0 }], ms * 0.65, style.getPropertyValue("--ease-exit"));
  }
  return { top, positions, incoming };
}

function afterSwitch(trigger, { top, positions, incoming }) {
  // On small screens the panel and topics stack. Hold the selected command
  // under the pointer and let only the displaced neighbours settle.
  const diff = trigger.getBoundingClientRect().top - top;
  if (Math.abs(diff) > 1) window.scrollBy({ top: diff, behavior: "instant" });
  if (!positions.length) return;
  const style = getComputedStyle(root);
  const duration = parseFloat(style.getPropertyValue("--reveal-duration"));
  const ease = style.getPropertyValue("--ease-state");
  const moves = positions.map(([el, y]) => [el, y - el.getBoundingClientRect().top]);
  for (const [el, dy] of moves) {
    if (Math.abs(dy) > 1) turn(el, [{ transform: "translateY(" + dy + "px)" }, { transform: "none" }], duration, ease);
  }
  turn(slot, [{ opacity: incoming }, { opacity: 1 }], parseFloat(style.getPropertyValue("--feedback-duration")),
    style.getPropertyValue("--ease-enter"));
}

function activate(next, trigger) {
  if (current === next) return;
  const old = current;
  const change = trigger && beforeSwitch(trigger, next);
  if (old) {
    saveLive();
    clearMedia();
    old.mode = "idle";
    old.row.classList.remove("active");
    for (const c of old.chapters) c.removeAttribute("aria-current");
  }
  current = next;
  dragging = false;
  savedSecond = -1;
  if (old) heading(old);
  if (trigger) save(storageKey + "active", next.data.id);
  next.row.classList.add("active");
  next.row.querySelector(".record").append(slot);
  seek.max = String(Math.round(next.data.duration));
  $(".end").textContent = clock(Math.round(next.data.duration));
  slot.setAttribute("aria-label", "Эфир «" + next.data.title + "»");
  diagram();
  state("paused");
  paint();
  if (change) afterSwitch(trigger, change);
}
function positionMedia() {
  if (!media) return;
  const dur = media.duration;
  // Some files contain several interviews. All controls use Oleg's local timeline.
  const absolute = current.data.offset + current.position;
  const t = Number.isFinite(dur) && dur > 0 ? Math.min(absolute, dur - 0.05) : absolute;
  try {
    media.currentTime = Math.max(0, t);
  } catch {}
}
function finish() {
  current.position = 0;
  stored(current, true);
  clearMedia();
  state("ended");
  paint();
}
function makeMedia() {
  const a = new Audio();
  media = a;
  a.preload = "none";
  a.defaultPlaybackRate = Number(speed.value);
  // All listeners refer to this instance, so late callbacks from a discarded episode are harmless.
  const on = (key, f) =>
    a.addEventListener(key, () => {
      if (media === a) f();
    });
  on("error", () => fail(a));
  on("loadedmetadata", () => {
    if (Math.abs(a.currentTime - current.data.offset - current.position) > 0.35) positionMedia();
    a.playbackRate = Number(speed.value);
  });
  on("playing", () => {
    if (!a.paused) state("playing");
  });
  on("waiting", () => {
    if (!a.paused && current.mode !== "loading") state("loading");
  });
  on("pause", () => {
    if (a.paused && active(current) && !a.ended) {
      saveLive();
      state("paused");
    }
  });
  on("timeupdate", () => {
    if (dragging || a.seeking || a.readyState < 1 || a.ended) return;
    if (current.data.offset && a.currentTime >= current.data.offset + current.data.duration) {
      finish();
      return;
    }
    current.position = clamp(a.currentTime - current.data.offset, current.data.duration);
    paint();
    stored(current);
  });
  on("ended", finish);
  a.src = current.data.src;
  positionMedia();
  return a;
}
// The archive owns playback. The compact controls always operate on that same
// instance, including while a different section occupies the main element.
let dock, dockTitle, dockTime, dockToggle, watchedRow;
let listening = false;
let onScreen = true;
let visibility;
function measureDock() {
  const html = document.documentElement;
  if (dock.hidden) html.style.removeProperty("--radio-height");
  else html.style.setProperty("--radio-height", Math.ceil(dock.getBoundingClientRect().height) + "px");
  document.dispatchEvent(new Event("shop:radio-resize"));
}
function updateDock() {
  if (!dock || !current) return;
  if (current !== watchedRow) {
    watchedRow = current;
    visibility?.disconnect();
    // A long list of topics can remain visible well after Pause scrolls away.
    visibility?.observe(current.button.querySelector(".round"));
    onScreen = true;
    dockTitle.querySelector("span").textContent = current.data.title;
    dockTitle.href = new URL("#" + current.row.id, archive).href;
    dockTitle.setAttribute("aria-label", "Вернуться к\u00a0эфиру «" + current.data.title + "»");
  }
  const hide = !listening || (root.isConnected && onScreen);
  if (dock.hidden !== hide) {
    dock.hidden = hide;
    measureDock();
  }
  if (hide) return;
  const playing = active(current);
  const text = current.mode === "error" ? "Не удалось воспроизвести запись" :
    current.mode === "ended" ? "Эфир закончился" :
    current.mode === "loading" && notice.textContent ? notice.textContent :
    clock(current.position) + " / " + clock(Math.round(current.data.duration));
  if (dockTime.textContent !== text) dockTime.textContent = text;
  const label = playing ? "Приостановить эфир" : current.mode === "error" ? "Повторить воспроизведение" :
    current.mode === "ended" ? "Слушать с\u00a0начала" : "Продолжить эфир";
  if (dockToggle.getAttribute("aria-label") !== label) {
    dockToggle.setAttribute("aria-label", label);
    dockToggle.querySelector("path").setAttribute("d", playing ? "M8 6h6v20H8zM18 6h6v20h-6z" : "M11 5 28 16 11 27Z");
  }
}

function beginListening() {
  listening = true;
  if (dock) return;
  dock = document.createElement("aside");
  dock.className = "radio-dock";
  dock.hidden = true;
  dock.setAttribute("aria-label", "Радиоэфир с\u00a0Олегом");
  dock.innerHTML = '<div class="source-shell">' +
    '<button type="button" class="radio-dock__toggle"><svg viewBox="0 0 32 32" aria-hidden="true"><path/></svg></button>' +
    '<a><span></span><span class="radio-dock__short">К\u00a0эфиру</span><small></small></a>' +
    '<button type="button" class="radio-dock__close" aria-label="Остановить эфир и\u00a0закрыть плеер">' +
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M5 19 19 5" stroke="currentColor" fill="none" stroke-width="1.7"/></svg>' +
    '</button></div>';
  document.body.append(dock);
  dockToggle = dock.querySelector(".radio-dock__toggle");
  dockTitle = dock.querySelector("a");
  dockTime = dock.querySelector("small");
  dockToggle.addEventListener("click", () => active(current) ? pause() : play());
  dock.querySelector(".radio-dock__close").addEventListener("click", () => {
    pause();
    clearMedia();
    listening = false;
    updateDock();
    document.querySelector("main").focus({ preventScroll: true });
  });
  if ("ResizeObserver" in window) new ResizeObserver(measureDock).observe(dock);
  if ("IntersectionObserver" in window) {
    visibility = new IntersectionObserver(entries => {
      const entry = entries.at(-1);
      if (!current.button.contains(entry.target)) return;
      onScreen = entry.intersectionRatio >= 0.5;
      updateDock();
    }, { threshold: 0.5 });
  }
  document.addEventListener("focusin", event => {
    if (document.documentElement.dataset.inputModality !== "keyboard" || dock.hidden ||
        event.target.closest(".radio-dock, [data-menu], .radio-offline")) return;
    requestAnimationFrame(() => {
      if (document.activeElement !== event.target || dock.hidden) return;
      const rect = event.target.getBoundingClientRect();
      const limit = dock.getBoundingClientRect().top;
      if (rect.bottom > limit && rect.height < limit) {
        window.scrollBy({ top: rect.bottom - limit + 12, behavior: "instant" });
      }
    });
  });
  startNavigation({ enabled: () => listening, update: updateDock });
}

function play() {
  beginListening();
  const a = media || makeMedia(),
    token = ++request;
  a.playbackRate = Number(speed.value);
  save(storageKey + "active", current.data.id);
  state("loading");
  a.play().catch(() => {
    if (a === media && token === request) fail(a);
  });
}
function pause() {
  ++request;
  saveLive();
  media?.pause();
  state("paused");
  paint();
}
function seekTo(to, apply = true) {
  save(storageKey + "active", current.data.id);
  current.position = clamp(to, current.data.duration);
  if (apply) positionMedia();
  if (current.mode === "ended") state("paused");
  if (!active(current)) heading(current);
  paint();
  stored(current, true);
}
for (const item of items) {
  heading(item);
  item.button.addEventListener("click", () => {
    activate(item, item.button);
    if (active(item)) pause();
    else play();
  });
  item.chapters.forEach((button, i) => {
    const chapter = item.data.chapters[i];
    button.setAttribute(
      "aria-label",
      "Слушать «" + chapter.label.replaceAll("«", "„").replaceAll("»", "“") + "» с " + clock(chapter.start),
    );
    button.addEventListener("click", () => {
      activate(item, button);
      seekTo(chapter.start);
      if (!active(item)) play();
    });
  });
}
seek.addEventListener("pointerdown", () => {
  dragging = true;
});
seek.addEventListener("input", () => seekTo(Number(seek.value), !dragging));
function release() {
  if (!dragging) return;
  dragging = false;
  seekTo(Number(seek.value));
}
seek.addEventListener("change", release);
seek.addEventListener("pointerup", release);
seek.addEventListener("pointercancel", release);
seek.addEventListener("blur", release);
$(".rewind").addEventListener("click", () => seekTo(current.position - 15));
$(".forward").addEventListener("click", () => seekTo(current.position + 15));
$(".restart").addEventListener("click", () => seekTo(0));
speed.addEventListener("change", () => {
  if (media) media.playbackRate = Number(speed.value);
  save(storageKey + "rate", speed.value);
});
$(".retry").addEventListener("click", () => {
  current.button.focus({ preventScroll: true });
  play();
});
const target = document.getElementById(location.hash.slice(1))?.closest(".episode");
activate(
  items.find((t) => t.row === target) ||
    items.find((t) => t.data.id === read(storageKey + "active")) ||
    items[0],
);
if ("ResizeObserver" in window) {
  measureDeck();
  const observer = new ResizeObserver(measureDeck);
  observer.observe(transport);
  observer.observe(scrub);
  observer.observe(notice);
}
if (target)
  requestAnimationFrame(() =>
    document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: "start", behavior: "instant" }),
  );
window.addEventListener("pagehide", () => {
  if (active(current)) pause();
  else saveLive();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) saveLive();
});
