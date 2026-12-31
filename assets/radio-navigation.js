// While someone listens, keep the real archive and its Audio object alive.
// Only our ordinary page links participate. Direct visits remain static HTML.
const base = new URL("../", import.meta.url);
const archive = new URL("about/", base);
const root = document.documentElement;
const metadata = 'link[rel="canonical"], meta[name="description"], meta[property^="og:"], meta[name^="twitter:"], script[type="application/ld+json"]';
const route = url => url.pathname.slice(base.pathname.length).replace(/index\.html$/, "");

function pageParts(doc, url = location.href) {
  const main = doc.querySelector("main#main");
  const header = doc.querySelector("header#top");
  const skip = doc.querySelector(".skip-link");
  const section = doc.querySelector(".site-menu__routes [aria-current]")?.getAttribute("href");
  if (!main || !header || !skip || !doc.title) throw new Error("Incomplete shop page");
  return {
    main, header, skip, title: doc.title, bodyClass: doc.body.className,
    sprite: doc.querySelector(".site-icon-sprite"),
    current: section && new URL(section, url).href,
    head: [...doc.head.querySelectorAll(metadata)],
  };
}

// The global menu, contact details and footer stay mounted when the URL changes.
function pinSharedURLs() {
  const attrs = ["href", "src", "poster", "data-src-light", "data-src-dark",
    "data-logo-light", "data-logo-dark", "data-poster-light", "data-poster-dark"];
  for (const parent of document.querySelectorAll("[data-menu], [data-menu-fallback], .source-footer")) {
    for (const el of parent.querySelectorAll("a, use, img, video, source")) {
      for (const attr of attrs) {
        const value = el.getAttribute(attr);
        if (value?.startsWith("../")) el.setAttribute(attr, new URL(value, location.href).href);
      }
      if (el.srcset) el.srcset = el.srcset.split(",").map(part => {
        const [url, size] = part.trim().split(/\s+/);
        return new URL(url, location.href).href + (size ? " " + size : "");
      }).join(", ");
    }
  }
}

const styles = new Map();
function ensureStyle(url) {
  if (!styles.has(url)) {
    const sheet = document.createElement("link");
    sheet.rel = "stylesheet";
    sheet.href = url;
    styles.set(url, new Promise((resolve, reject) => {
      sheet.onload = resolve;
      sheet.onerror = () => {
        sheet.remove();
        styles.delete(url);
        reject(new Error("Missing page styles"));
      };
      document.head.append(sheet);
    }));
  }
  return styles.get(url);
}

async function readPage(url, signal) {
  const response = await fetch(url, { signal, mode: "same-origin" });
  if (!response.ok || new URL(response.url).pathname !== url.pathname ||
      !response.headers.get("content-type")?.includes("text/html")) throw new Error("Unavailable page");
  const doc = new DOMParser().parseFromString(await response.text(), "text/html");
  const page = pageParts(doc, url);
  const runtime = doc.querySelector('script[src*="assets/site.js"]')?.getAttribute("src");
  if (!runtime || new URL(runtime, url).href !== new URL("./site.js", import.meta.url).href) {
    throw new Error("Different site version");
  }
  // Never execute scripts from fetched markup. Only load the shop's own modules.
  const extra = [...doc.querySelectorAll('link[rel="stylesheet"]')].map(el =>
    new URL(el.getAttribute("href"), url)).filter(u => u.origin === base.origin && u.pathname.startsWith(base.pathname));
  await Promise.all(extra.filter(u => ![...document.styleSheets].some(sheet => sheet.href === u.href))
    .map(u => ensureStyle(u.href)));
  return page;
}

// Browsers remember failed module imports for the life of this document.
// Retry only the affected module, keeping the version of this release.
const failedImports = new Map();
async function loadSection(path) {
  const url = new URL(path, import.meta.url);
  const retries = failedImports.get(path) ?? 0;
  if (retries) url.searchParams.set("retry", retries);
  try {
    return await import(url.href);
  } catch (error) {
    failedImports.set(path, retries + 1);
    throw error;
  }
}

// Load the destination's behaviour alongside its HTML, while the reader can
// still use the previous page. Once mounted, filter the catalogue before paint.
async function prepare(key) {
  if (key === "") {
    const [site, sea, orders] = await Promise.all([
      import("./site.js"), import("./sea-motion.js"), import("./order-continuation.js"),
    ]);
    return () => {
      site.setupHome();
      sea.setupHomeSea();
      orders.setupOrderContinuation(document.querySelector("main"));
    };
  }
  if (key === "catalog/") return (await loadSection("../catalog/catalog.js")).setupCatalog;
  if (key === "recipes/") return (await loadSection("./recipes-directory.js")).setupRecipes;
}

function focusTarget(el) {
  if (!el.matches("a[href], button, input, select, [tabindex]")) el.tabIndex = -1;
  el.focus({ preventScroll: true });
}

export function startNavigation(player) {
  pinSharedURLs();
  let current = pageParts(document);
  let key = route(new URL(location.href));
  const pages = new Map([[key, current]]);
  // Keep stateful section pages. Retain only recent articles with their images.
  const articles = new Set();
  const visits = new Map();
  let visit = 0;
  let serial = 0;
  let pending;
  const status = document.createElement("p");
  status.className = "visually-hidden";
  status.setAttribute("role", "status");
  document.body.append(status);
  const failure = document.createElement("div");
  failure.className = "radio-offline";
  failure.hidden = true;
  failure.innerHTML = '<span role="alert"></span><a class="retry"></a><a target="_blank" rel="noopener">Открыть в\u00a0новой вкладке</a>';
  document.body.append(failure);

  function remember(link) {
    const focus = link || document.activeElement;
    const target = focus?.closest("[data-menu]") ? document.querySelector("[data-menu-toggle]") : focus;
    visits.set(visit, { y: scrollY, focus: target && new WeakRef(target) });
  }

  function display(next) {
    document.dispatchEvent(new Event("shop:before-page"));
    root.style.removeProperty("--order-clearance");
    delete document.body.dataset.ingredient;
    delete document.body.dataset.recipeCount;
    document.body.className = next.bodyClass;
    document.title = next.title;
    current.head.forEach(node => node.remove());
    document.head.append(...next.head);
    current.sprite?.remove();
    if (next.sprite) document.body.prepend(next.sprite);
    current.skip.replaceWith(next.skip);
    current.header.replaceWith(next.header);
    current.main.replaceWith(next.main);
    for (const a of document.querySelectorAll(".site-menu__routes a, [data-menu-fallback] a")) {
      if (a.href === next.current) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    }
    current = next;
  }

  function position(url, saved) {
    if (saved) {
      scrollTo({ top: saved.y, behavior: "instant" });
      const focus = saved.focus?.deref();
      if (focus?.isConnected && focus.getClientRects().length && !focus.closest("[inert]")) focusTarget(focus);
      else focusTarget(current.main);
      return;
    }
    const target = document.getElementById(decodeURIComponent(url.hash.slice(1)));
    if (target) {
      target.scrollIntoView({ block: "start", behavior: "instant" });
      focusTarget(target.matches(".episode") ? target.querySelector(".listen") : target);
    } else if (key !== "catalog/" || !url.searchParams.has("product")) {
      scrollTo({ top: 0, behavior: "instant" });
      focusTarget(current.main.querySelector("h1") || current.main);
    }
  }

  async function navigate(url, link, returning = false) {
    pending?.abort();
    const nav = pending = new AbortController();
    const wanted = route(url);
    failure.hidden = true;
    const hint = setTimeout(() => { if (pending === nav) status.textContent = "Открываем страницу…"; }, 500);
    const deadline = setTimeout(() => nav.abort(), 15000);
    let committed = false;
    try {
      const [next, setup] = pages.has(wanted) ? [pages.get(wanted)]
        : await Promise.all([readPage(url, nav.signal), prepare(wanted)]);
      if (pending !== nav) return;
      nav.signal.throwIfAborted();
      remember(link);
      if (!returning) {
        history.replaceState({ ...history.state, radioVisit: visit }, "", location.href);
        history.scrollRestoration = "manual";
        history.pushState({ radioVisit: ++serial }, "", url);
      }
      visit = history.state?.radioVisit ?? 0;
      committed = true;
      if (next !== current) display(next);
      key = wanted;
      if (/^(recipes|journal)\/[^/]+\/$/.test(key)) {
        articles.delete(key);
        articles.add(key);
        if (articles.size > 6) {
          const oldest = articles.values().next().value;
          articles.delete(oldest);
          pages.delete(oldest);
        }
      }
      pages.set(key, next);
      player.update();
      document.dispatchEvent(new CustomEvent("shop:page", { detail: { returning } }));
      setup?.();
      position(url, returning && visits.get(visit));
      status.textContent = document.title;
    } catch (error) {
      if (pending !== nav) return;
      if (committed || returning) {
        // Preserve the URL and the saved audio position if a required module failed.
        location.reload();
        return;
      }
      status.textContent = "";
      failure.querySelector("span").textContent = "Не удалось открыть страницу.";
      for (const a of failure.querySelectorAll("a")) a.href = url.href;
      failure.querySelector(".retry").textContent = "Повторить";
      failure.hidden = false;
      focusTarget(failure.querySelector(".retry"));
    } finally {
      clearTimeout(hint);
      clearTimeout(deadline);
      if (pending === nav) pending = null;
    }
  }

  document.addEventListener("click", event => {
    if (!player.enabled() || event.defaultPrevented || event.button !== 0 ||
        event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const a = event.target.closest("a[href]");
    if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
    const url = new URL(a.href);
    if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) return;
    const path = route(url);
    if (!/^(?:|about\/|catalog\/|(?:recipes|journal)\/(?:[\w-]+\/)?)$/.test(path)) return;
    if (path === key && url.search === location.search && url.hash && !a.closest(".radio-dock")) {
      pending?.abort();
      pending = null;
      failure.hidden = true;
      // Same-page fragments use the browser's own focus and scroll history.
      history.scrollRestoration = "auto";
      return;
    }
    event.preventDefault();
    navigate(url, a);
  });
  window.addEventListener("popstate", () => {
    const url = new URL(location.href);
    if (route(url) !== key || (history.state?.radioVisit != null && history.state.radioVisit !== visit)) {
      navigate(url, null, true);
    } else {
      pending?.abort();
      pending = null;
      failure.hidden = true;
    }
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && !failure.hidden) {
      failure.hidden = true;
      focusTarget(current.main);
    }
  });
}

export { archive };
