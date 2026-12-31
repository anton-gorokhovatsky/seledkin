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
      $(".notice").textContent = "Загружаем запись…";
    }, 700);
    timeout = setTimeout(() => fail(media), 20000);
  }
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
function activate(next, trigger) {
  if (current === next) return;
  const y = trigger?.getBoundingClientRect().top,
    old = current;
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
  if (trigger) {
    const diff = trigger.getBoundingClientRect().top - y;
    if (Math.abs(diff) > 1) window.scrollBy({ top: diff, behavior: "instant" });
  }
}
function bringIntoView() {
  const area = current.row.querySelector(".record");
  const rect = area.getBoundingClientRect();
  if (rect.top < 0 || rect.bottom > innerHeight) {
    const row = current.row.getBoundingClientRect();
    if (row.height < innerHeight - 48) current.row.scrollIntoView({ block: "nearest", behavior: "instant" });
    else if (rect.height < innerHeight - 32) area.scrollIntoView({ block: "nearest", behavior: "instant" });
  }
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
function play() {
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
    bringIntoView();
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
      bringIntoView();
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
