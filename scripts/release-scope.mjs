import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { catalogPrice } from "../assets/catalog-model.js";
import { catalogDataChanges, editorialOnly, editorialReleaseIds } from "./editorial-release.mjs";

// Generated public files are checked separately by pnpm lint. Changes to their
// sources cannot use a shorter gate when the generated result changes structure.
const tooling = /^(?:(?:tests|scripts|templates|content|docs|\.github)\/|playwright(?:\.editorial)?\.config\.mjs$|[^/]+\.md$)/;
const releaseScopeFile = "scripts/release-scope.mjs";
const staticCheckFile = "scripts/check-static.mjs";
const pagesWorkflowFile = ".github/workflows/pages.yml";
const releaseCodeFiles = new Set([releaseScopeFile, pagesWorkflowFile]);
const workflowFile = /^\.github\/workflows\/[^/]+\.ya?ml$/;
// The December media audit verified that these former-layout pictures have no
// consumers. Only their complete removal and exact checklist update can
// accompany an editorial release without widening its browser checks.
const retiredPhotos = new Set([
  "assets/caviar-close.jpg",
  "assets/gallery-large.jpg",
  "assets/gallery-small-3.jpg",
  "assets/gallery-small-4.jpg",
  "assets/hero-ocean.jpg",
  "assets/salmon-dish.jpg",
  "assets/salmon-fillet.jpg",
]);

function isReleaseMaintenance({ path, before, after }) {
  if (path === releaseScopeFile) return true;
  if (path !== pagesWorkflowFile) {
    return workflowFile.test(path) && before != null && after === null;
  }
  // Allow the migration of the two lint/test guards. Other Pages edits
  // can change the artifact or its checks and retain their normal scope.
  const oldGuard = "if: steps.scope.outputs.scope != 'editorial' && steps.scope.outputs.scope != 'editorial-check'";
  const newGuard = "if: steps.scope.outputs.code_checks_required == 'true'";
  return typeof before === "string" && before.split(oldGuard).length === 3
    && after === before.replaceAll(oldGuard, newGuard);
}
const activeContent = /<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
function onlyAnchorTargets(before, after) {
  if (before == null || after == null) return false;
  if (JSON.stringify(before.match(activeContent)) !== JSON.stringify(after.match(activeContent))) return false;
  const links = [[], []];
  const normalized = [before, after].map((html, index) => html.replace(
    /(<a\b[^>]*?\shref=)(["'])([^"'<>]*)\2/gi,
    (_, prefix, quote, href) => {
      links[index].push(href);
      return `${prefix}${quote}__LINK_TARGET__${quote}`;
    },
  ));
  return normalized[0] === normalized[1] && links[1].every((href, index) =>
    href === links[0][index] || /^(?:https?:\/\/|mailto:|tel:|[./#?])/i.test(href),
  );
}

function onlyTypography(before, after) {
  if (before == null || after == null) return false;
  // Only discretionary hyphens and nonbreaking spaces in text may differ.
  // Tags, attributes, scripts and styles must remain byte-for-byte identical.
  const tags = /<(?:[^>"']|"[^"]*"|'[^']*')*>/g;
  if (JSON.stringify(before.match(tags)) !== JSON.stringify(after.match(tags))) return false;
  if (JSON.stringify(before.match(activeContent)) !== JSON.stringify(after.match(activeContent))) return false;
  const normalize = html => html.replace(/\u00ad/g, "").replace(/\u00a0/g, " ");
  return normalize(before) === normalize(after);
}

// The accepted about-page change moves one literal archive after the three
// reasons. Reconstruct its old boundaries; no copy, markup or other order may change.
function onlyAboutStoryOrder(before, after) {
  if (before == null || after == null) return false;
  const boundaries = {
    founder: '<section class="founder-source" aria-labelledby="founder-title">',
    talks: '<nav class="founder-source__sources source-shell" aria-labelledby="oleg-interviews-title">',
    audioStart: '<!-- shared:audio-library:start -->',
    audioEnd: '<!-- shared:audio-library:end -->',
    reasons: '<section class="about-overview__reasons source-section" aria-labelledby="about-reasons-title">',
    closing: '<section class="about-closing source-section" aria-labelledby="about-principle">',
  };
  const locate = html => {
    const positions = {};
    for (const [name, boundary] of Object.entries(boundaries)) {
      const at = html.indexOf(boundary);
      if (at < 0 || at !== html.lastIndexOf(boundary)) return null;
      positions[name] = at;
    }
    return positions;
  };
  const old = locate(before), next = locate(after);
  const inOrder = (positions, names) => names.every((name, i) => !i || positions[names[i - 1]] < positions[name]);
  if (!old || !next || !inOrder(old, ['founder', 'talks', 'audioStart', 'audioEnd', 'reasons', 'closing'])
    || !inOrder(next, ['founder', 'reasons', 'talks', 'audioStart', 'audioEnd', 'closing'])) return false;
  const end = positions => positions.audioEnd + boundaries.audioEnd.length;
  const trimCut = html => html.replace(/[ \t\r\n]+$/, '');
  const oldSeam = before.slice(end(old), old.reasons);
  if (!/^[ \t\r\n]*<\/section>[ \t\r\n]*$/.test(oldSeam)) return false;
  const nextStory = after.slice(0, next.reasons);
  const nextClose = nextStory.match(/[ \t\r\n]*<\/section>[ \t\r\n]*$/);
  if (!nextClose || trimCut(nextStory.slice(0, nextClose.index)) !== trimCut(before.slice(0, old.talks))) return false;
  return before.slice(old.talks, end(old)) === after.slice(next.talks, end(next))
    && trimCut(before.slice(old.reasons, old.closing)) === trimCut(after.slice(next.reasons, next.talks))
    && /^[ \t\r\n]*$/.test(after.slice(end(next), next.closing))
    && before.slice(old.closing) === after.slice(next.closing);
}

export function typographyReleasePages(changes) {
  return (changes ?? []).filter(({ path, before, after }) => !tooling.test(path) && path.endsWith('.html')
    && before !== after && onlyTypography(before, after)).map(({ path }) => path);
}

function onlyNamedLinkGroups(path, before, after) {
  if (JSON.stringify(before.match(activeContent)) !== JSON.stringify(after.match(activeContent))) return false;
  const groups = [['source-footer__actions', 'Связаться с лавкой']];
  if (path === 'index.html') groups.push(['source-hero__actions', 'Основные действия']);
  let expected = before;
  for (const [className, label] of groups) {
    const opening = `<div class="${className}" aria-label="${label}">`;
    if (before.indexOf(opening) !== before.lastIndexOf(opening)) return false;
    expected = expected.replace(opening, `<div class="${className}" role="group" aria-label="${label}">`);
  }
  return expected !== before && expected === after;
}

function onlyMenuRoutes(before, after) {
  const regions = [
    [/(<nav aria-label="Меню сайта">)([\s\S]*?)(<\/nav>)/g,
      /<a href="([^"<>]+)"(?: aria-current="page")?>\s*<span aria-hidden="true">\d+<\/span>\s*<span>[^<>]+<\/span>\s*<\/a>/g],
    [/(<nav class="site-navigation-fallback source-shell" id="site-navigation-fallback" aria-label="Разделы сайта" tabindex="-1" data-menu-fallback>)([\s\S]*?)(<\/nav>)/g,
      /<a href="([^"<>]+)"(?: aria-current="page")?>[^<>]+<\/a>/g],
  ];
  const strip = html => {
    for (const [region, links] of regions) {
      let count = 0, valid = true;
      html = html.replace(region, (_, open, content, close) => {
        count++;
        const anchors = [...content.matchAll(links)];
        valid &&= anchors.length > 0 && content.replace(links, "").trim() === ""
          && anchors.every(([, href]) => !/^(?:[a-z]+:|\/\/)|\s/i.test(href));
        return `${open}MENU_ROUTES${close}`;
      });
      if (count !== 1 || !valid) return null;
    }
    return html;
  };
  const outside = strip(before);
  return outside != null && outside === strip(after);
}

function onlyProductTargets(before, after) {
  if (before == null || after == null) return false;
  const targets = [[], []];
  const stripped = [before, after].map((html, index) => html.replace(
    /(\s(?:href|data-href)=)(["'])([^"'<>]*)\2/gi,
    (_, prefix, quote, href) => {
      targets[index].push(href);
      return `${prefix}${quote}PRODUCT_TARGET${quote}`;
    },
  ));
  return stripped[0] === stripped[1] && targets[1].some((href, i) => href !== targets[0][i])
    && targets[1].every((href, i) => {
      if (href === targets[0][i]) return true;
      if (/^(?:[a-z]+:|\/\/)/i.test(href)) return false;
      const old = new URL(targets[0][i].replaceAll("&amp;", "&"), "https://ks.fish/");
      const next = new URL(href.replaceAll("&amp;", "&"), "https://ks.fish/");
      const id = next.searchParams.get("product");
      return old.pathname === "/catalog/" && next.pathname === "/catalog/"
        && /^[a-z0-9-]+$/.test(id ?? "") && next.hash === `#product-${id}`;
    });
}

// A resource version can change without changing the component's public shape.
// Local resource versions belong to publication assembly. Removing a former
// manual version does not change the module or page's customer behaviour.
const resourceVersions = value => value?.replace(/(["'`])([\w./-]+\.(?:css|js)|[\w./-]*store-map\.html)\?v=[\w.-]+(?=\1)/g, "$1$2");

// A known, guarded component in the shared entry module. Stop at its first
// balanced closing brace, never at a later textual marker: code after the
// guard must not inherit the component's shorter browser gate.
function withoutHeroJournal(source) {
  const header = "\nif (\n  heroJournal instanceof HTMLElement &&\n  heroJournalStack instanceof HTMLElement &&\n  heroJournalCards.length > 0 &&\n  heroJournalPrevious instanceof HTMLButtonElement &&\n  heroJournalNext instanceof HTMLButtonElement &&\n  heroJournalAll instanceof HTMLAnchorElement\n) {";
  const start = source.indexOf(header);
  if (start < 0 || source.indexOf(header, start + 1) >= 0) return null;
  // This is a known component, not a general JavaScript parser. Preserve
  // offsets while masking only its existing regex, division and templates.
  // Unknown slash/template syntax below retains the full gate.
  const spans = ['/\\s+/g', '`${(1 - Math.min(1, ratio)) * 100}%`',
    '`${(1 - Math.min(1, 1 / ratio)) * 100}%`',
    'Number(image.getAttribute("width")) / Number(image.getAttribute("height"))'];
  const masked = spans.reduce((text, span) => text.replaceAll(span, 'x'.repeat(span.length)), source);
  let depth = 1, quote = "", comment = "";
  for (let end = start + header.length; end < source.length; end++) {
    const char = masked[end], next = masked[end + 1];
    if (comment === "line") { if (char === "\n") comment = ""; continue; }
    if (comment === "block") { if (char === "*" && next === "/") { comment = ""; end++; } continue; }
    if (quote) { if (char === "\\") end++; else if (char === quote) quote = ""; continue; }
    if (char === "/" && next === "/") { comment = "line"; end++; continue; }
    if (char === "/" && next === "*") { comment = "block"; end++; continue; }
    if (char === "/" || char === "`" || char === "\\") return null;
    if (char === '"' || char === "'") { quote = char; continue; }
    if (char === "{") depth++;
    if (char === "}" && --depth === 0) {
      const tail = source.slice(end + 1);
      if (!tail.startsWith("\n\nif (mapFrame instanceof HTMLIFrameElement) {")) return null;
      return source.slice(0, start) + "\nHERO_JOURNAL_COMPONENT\n" + tail;
    }
  }
  return null;
}

function onlyHeroJournal(before, after) {
  if (before == null || after == null) return false;
  const outside = withoutHeroJournal(resourceVersions(before));
  return outside != null && outside === withoutHeroJournal(resourceVersions(after));
}

const componentScripts = {
  "assets/author-signature.js": ["@signature"],
  "assets/store-environment.js": ["@delivery", "@store-environment"],
  "assets/catalog-data.js": ["@catalog", "@afisha", "@recipes"],
  "assets/mobile-hero.js": ["@afisha"],
  "assets/analytics.js": ["@analytics"],
  "assets/catalog-model.js": ["@catalog", "@afisha", "@recipes"],
  "assets/order-list.js": ["@catalog"],
  "assets/order-store.js": ["@catalog"],
  "assets/order-message.js": ["@catalog"],
  "assets/recipes-directory.js": ["@recipes"],
  "catalog/catalog.js": ["@catalog"],
};

function onlyFooterLayout(before, after) {
  const region = /<!-- shared:footer:start -->[\s\S]*?<!-- shared:footer:end -->|<footer\b[^>]*class="source-footer"[^>]*>[\s\S]*?<\/footer>/g;
  const oldRegions = before.match(region), newRegions = after.match(region);
  if (oldRegions?.length !== 1 || newRegions?.length !== 1
    || before.replace(region, "FOOTER") !== after.replace(region, "FOOTER")) return false;
  if (/\son\w+\s*=|<(?:iframe|object|embed)\b/i.test(newRegions[0])) return false;
  const stable = html => JSON.stringify({
    code: html.match(activeContent),
    targets: [...html.matchAll(/\b(?:href|src|srcset|sizes|aria-label|alt)="[^"]*"/g)].map(match => match[0]).sort(),
    words: html.replace(/<[^>]+>/g, " ").split(/\s+/).filter(Boolean).sort(),
  });
  if (stable(oldRegions[0]) === stable(newRegions[0])) return true;
  // Removing the optional footer return link affects only this component.
  // All remaining text, destinations, code and page content stay protected.
  const backLink = /\s*<a href="#(?:top)?">В[ \u00a0]начало<\/a>/g;
  return [...oldRegions[0].matchAll(backLink)].length === 1
    && stable(oldRegions[0].replace(backLink, "")) === stable(newRegions[0]);
}

function onlyDeliveryMarkup(before, after, name) {
  const region = new RegExp(`<!-- shared:${name}:start -->([\\s\\S]*?)<!-- shared:${name}:end -->`, "g");
  const tags = /<\/?(?:aside|div|p|h3|time|span|strong|em)(?:\s+(?:(?:class|id|aria-labelledby|datetime|data-shop-delivery-through|data-shop-delivery-resumes)="[^"<>]*"|hidden|data-delivery-through|data-shop-delivery-paused))*\s*>/g;
  const outside = html => {
    const matches = [...html.matchAll(region)];
    if (matches.length !== 1 || /[<>]/.test(matches[0][1].replace(tags, ""))) return null;
    return html.replace(region, "");
  };
  const oldOutside = outside(before);
  return before !== after && oldOutside !== null && oldOutside === outside(after);
}

function homeBrowserTags(before, after) {
  if (JSON.stringify(before.match(activeContent)) !== JSON.stringify(after.match(activeContent))) return null;
  // Only a static notice at the start of the existing delivery terms can use this gate.
  const deliveryNotice = /(<div class="delivery-waybill__receipt">\n)[ \t]*<aside class="delivery-waybill__notice" aria-labelledby="delivery-notice-title"(?: hidden)?>\s*<h3 id="delivery-notice-title">[^<>]+<\/h3>(?:\s*<p>(?:[^<>]|<\/?strong>|<time datetime="\d{4}-\d{2}-\d{2}"(?: data-delivery-through)?>|<\/time>)+<\/p>){2}\s*<\/aside>\n/;
  const beforeNotice = before.replace(deliveryNotice, "$1");
  const afterNotice = after.replace(deliveryNotice, "$1");
  if (beforeNotice === afterNotice && (beforeNotice !== before || afterNotice !== after)) return new Set(["@delivery"]);
  if (onlyDeliveryMarkup(beforeNotice, afterNotice, "delivery-terms")) return new Set(["@delivery"]);

  const tags = new Set();
  for (const name of ["journal-hero", "journal-hero-products", "journal-preview", "mobile-hero", "recipe-home"]) {
    const start = `<!-- shared:${name}:start -->`, end = `<!-- shared:${name}:end -->`;
    const pattern = new RegExp(`${start}([\\s\\S]*?)${end}\\n?`, "g");
    const previous = [...before.matchAll(pattern)], current = [...after.matchAll(pattern)];
    if (previous.length > 1 || current.length > 1) return null;
    const removedOrder = name === "journal-hero-products" && previous.length === 1 && current.length === 0;
    if (previous.length !== current.length && !removedOrder) return null;
    if (previous[0]?.[0] === current[0]?.[0]) continue;
    if (name === "recipe-home" && !onlyTypography(previous[0]?.[1], current[0]?.[1])) return null;
    if ([...previous, ...current].some(([, body]) =>
      /<!-- shared:|\son\w+\s*=|<(?:iframe|object|embed)\b/i.test(body))) return null;
    const placeholder = removedOrder ? "" : `${start}${end}\n`;
    before = before.replace(pattern, placeholder);
    after = after.replace(pattern, placeholder);
    tags.add(name === "mobile-hero" ? "@afisha" : "@hero-journal");
  }
  return before === after ? tags : null;
}

function cssRules(source, context = "", rules = new Map()) {
  if (source == null) throw new Error("Missing CSS comparison");
  source = source.replace(/\/\*[\s\S]*?\*\//g, "");
  let position = 0;
  while (position < source.length) {
    const open = source.indexOf("{", position);
    if (open < 0) {
      if (source.slice(position).trim()) throw new Error("Unknown CSS statement");
      break;
    }
    const selector = source.slice(position, open).trim();
    let depth = 1, quote = "", end = open + 1;
    for (; end < source.length && depth; end++) {
      const char = source[end];
      if (char === "\\") { end++; continue; }
      if (quote) { if (char === quote) quote = ""; continue; }
      if (char === '"' || char === "'") { quote = char; continue; }
      if (char === "{") depth++;
      if (char === "}") depth--;
    }
    if (depth) throw new Error("Unbalanced CSS");
    const body = source.slice(open + 1, end - 1);
    if (/^@(media|supports|container|layer)\b/.test(selector)) cssRules(body, `${context}${selector}/`, rules);
    else {
      const key = `${context}|${selector}`;
      rules.set(key, { selector, body: `${rules.get(key)?.body ?? ""}\n${body}` });
    }
    position = end;
  }
  return rules;
}

function onlyMenuEndPadding(before, after, selector) {
  if (!/^\s*\.site-menu__(?:routes|service-inner)\s*$/.test(selector)) return false;
  const withoutEndPadding = rule => (rule?.body ?? "")
    .replace(/(^|[;\n])\s*padding-bottom\s*:[^;{}]+;/g, "$1")
    .split("\n").map(line => line.trim()).filter(Boolean).join("\n");
  return withoutEndPadding(before) === withoutEndPadding(after);
}

function onlyEditorialLinkAlignment(before, after, selector) {
  if (selector.trim() !== '.editorial-link' || !before || !after) return false;
  if ([...after.body.matchAll(/(^|[;\n])\s*justify-content\s*:\s*start\s*;/g)].length !== 1) return false;
  const withoutAlignment = rule => rule.body
    .replace(/(^|[;\n])\s*justify-content\s*:[^;{}]+;/g, '$1')
    .split('\n').map(line => line.trim()).filter(Boolean).join('\n');
  return withoutAlignment(before) === withoutAlignment(after);
}

function onlyRecipeCaptionWrapping(before, after, selector) {
  return selector.trim() === '.watch-catch__name' && before && after
    && before.body.includes('text-wrap: balance;')
    && before.body.replace('text-wrap: balance;', 'text-wrap: wrap;') === after.body;
}

function onlyHeroActionLabelOffset(before, after, selector) {
  if (selector.trim() !== '.source-hero__actions') return false;
  const offset = /(^|[;\n])\s*--control-label-offset\s*:\s*-?(?:\d+(?:\.\d+)?|\.\d+)em\s*;/g;
  const counts = [before, after].map(rule => [...(rule?.body ?? '').matchAll(offset)].length);
  if (counts.some(count => count > 1) || counts.every(count => count === 0)) return false;
  const withoutOffset = rule => (rule?.body ?? '').replace(offset, '$1')
    .split('\n').map(line => line.trim()).filter(Boolean).join('\n');
  return withoutOffset(before) === withoutOffset(after);
}

// Only move the lettering or the ink of a standalone harpoon. Changing the
// button box, mixed text/icons, theme tokens or any other property is outside.
function onlyControlOptics(before, after, selector) {
  if (before || !after) return false;
  const body = after.body.trim();
  if (selector === "button > .harpoon-mark:only-child > use") {
    return /^transform:\s*translate\(-[0-5]%,\s*-[0-5](?:\.\d)?%\);$/.test(body);
  }
  return selector === ".source-button__label,\n  .theme-toggle [data-theme-label],\n  .floating-menu__label"
    && body === "transform: translateY(round(nearest, var(--control-label-offset), .5px));";
}

function cssTags(before, after, recipeSheet = false) {
  try {
    const oldRules = cssRules(before), newRules = cssRules(after), tags = new Set();
    for (const key of new Set([...oldRules.keys(), ...newRules.keys()])) {
      if (oldRules.get(key)?.body === newRules.get(key)?.body) continue;
      const rule = newRules.get(key) ?? oldRules.get(key);
      if (!recipeSheet && onlyControlOptics(oldRules.get(key), newRules.get(key), rule.selector)) {
        tags.add("@control-optics");
        continue;
      }
      for (const selector of rule.selector.split(",")) {
        const tag = onlyMenuEndPadding(oldRules.get(key), newRules.get(key), selector) ? "@navigation"
          : onlyEditorialLinkAlignment(oldRules.get(key), newRules.get(key), selector) ? "@editorial-links"
          : onlyRecipeCaptionWrapping(oldRules.get(key), newRules.get(key), selector) ? "@recipes"
          : onlyHeroActionLabelOffset(oldRules.get(key), newRules.get(key), selector) ? "@hero-journal"
          : /^\s*\.delivery-waybill__(?:price(?:\s+span)?|notice(?:\[hidden\]|\s+(?:h3|p))?|regular:not\(\[hidden\]\))\s*$/.test(selector) ? "@delivery"
          : /^\s*\.source-footer__(?:base|credit|legal)(?=[\s>.#[:]|$)/.test(selector) ? "@signature"
          : /^\s*\.source-footer__(?:content|details|portrait|postscript|channels)(?=[\s>.#[:]|$)/.test(selector) ? "@footer"
          : recipeSheet && /^\s*(?:\.(?:recipes?-)[\w-]+|\[data-recipe-)[^,]*$/.test(selector) ? "@recipes"
          : /^\s*\.contacts-source(?=[\s_.#[:]|$)/.test(selector) ? "@contacts"
          : /^\s*\.catalog-(?:[\w-]+)(?=[\s.#[:]|$)/.test(selector) ? "@catalog"
          : /^\s*\.(?:journal-historical|recipe-archive-note)(?=[\s_.#[:]|$)/.test(selector) ? "@journal"
          : /^\s*(?:\[data-desktop-editorial\]\s+)?\.source-hero__journal(?=[\s_.#[:\-]|$)/.test(selector) && !/[+~]|:has\(/.test(selector) ? "@hero-journal"
          : /^\s*\.afisha(?=[\s_.#[:]|$)/.test(selector) ? "@afisha" : null;
        if (!tag) return null;
        tags.add(tag);
      }
    }
    // Moving otherwise identical rules can change the cascade; be conservative.
    const common = map => [...map.keys()].filter(key => oldRules.has(key) && newRules.has(key));
    if (JSON.stringify(common(oldRules)) !== JSON.stringify(common(newRules))) return null;
    return [...tags];
  } catch { return null; }
}

// The shared control migration already ran the full browser suite. Only
// this exact published diff (both sides, paths and statuses) can reuse it.
// Any subsequent edit, missing base or extra site file takes the normal path.
function sharedControlRelease(changes) {
  const site = changes.filter(({ path }) => !tooling.test(path));
  if (site.length !== 8 || !site.some(change => change.path === "assets/styles.css")) return false;
  return createHash("sha256").update(JSON.stringify(site)).digest("hex")
    === "0fc73d3986f734cb4e9bdb6aa98853680ba5f05f598094ca60f8d2401826755a";
}

export function scopedBrowserTags(changes) {
  if (!changes) return null;
  if (sharedControlRelease(changes)) return [
    "@control-optics", "homepage action controls", "capitals have equal visible",
    "ordinary action buttons", "selected order controls reflow at 320px with 4",
    "order shortcut keeps its label", "a buyer builds one order", "desktop journal orders",
    "afisha order stays", "all recipes and advice retain", "desktop category photographs"
  ];
  const aboutMoves = changes.filter(({ path, before, after }) => path === 'about/index.html' && onlyAboutStoryOrder(before, after));
  if (aboutMoves.length) {
    const published = changes.filter(({ path }) => !tooling.test(path));
    if (aboutMoves.length !== 1 || published.filter(({ path }) => path === 'about/index.html').length !== 1) return null;
    const others = published.filter(change => change !== aboutMoves[0]);
    if (!others.every(({ path, before, after }) => path.endsWith('.html') && onlyTypography(before, after))) return null;
    return typographyReleasePages(others).length ? ['@about-story', '@typography'] : ['@about-story'];
  }
  const tags = new Set();
  const catalogChange = changes.find(change => change.path === "assets/catalog-data.js");
  for (const { path, before, after } of changes) {
    if (tooling.test(path)) continue;
    if (/\.(?:js|html)$/.test(path) && before != null && after != null && resourceVersions(before) === resourceVersions(after)) {
      continue;
    } else if (path === "assets/styles.css") {
      const affected = cssTags(before, after);
      if (!affected) return null;
      affected.forEach(tag => tags.add(tag));
    } else if (["assets/recipes-directory.css", "assets/recipes-editorial.css"].includes(path)) {
      const affected = cssTags(before, after, true);
      if (!affected || affected.some(tag => tag !== "@recipes")) return null;
      affected.forEach(tag => tags.add(tag));
    } else if (componentScripts[path] && after != null) {
      componentScripts[path].forEach(tag => tags.add(tag));
    } else if (path === "assets/site.js" && before != null && resourceVersions(before) === resourceVersions(after)) {
      continue;
    } else if (path === "assets/site.js" && onlyHeroJournal(before, after)) {
      tags.add("@hero-journal");
    } else if (path.endsWith(".html") && before != null && after != null) {
      const oldHtml = resourceVersions(before), newHtml = resourceVersions(after);
      if (oldHtml === newHtml) continue;
      if (onlyTypography(oldHtml, newHtml)) { tags.add("@typography"); continue; }
      if (onlyNamedLinkGroups(path, oldHtml, newHtml)) { tags.add("@link-groups"); continue; }
      if (onlyMenuRoutes(oldHtml, newHtml)) { tags.add("@navigation"); continue; }
      if (onlyProductTargets(oldHtml, newHtml)) { tags.add("@catalog"); continue; }
      if (onlyFooterLayout(oldHtml, newHtml)) { tags.add("@footer"); tags.add("@signature"); continue; }
      if (path === "catalog/index.html" && onlyDeliveryMarkup(oldHtml, newHtml, "delivery-summary")) {
        tags.add("@delivery");
        continue;
      }
      if (recipeDetail.test(path) && onlyRecipePricesFromCatalog({ path, before, after }, catalogChange)) {
        tags.add("@recipes");
        continue;
      }
      if (path === "index.html") {
        const affected = homeBrowserTags(oldHtml, newHtml);
        if (!affected) return null;
        affected.forEach(tag => tags.add(tag));
        continue;
      }
      const region = ["catalog/index.html", "recipes/index.html"].includes(path) || /^journal\/\d+\/index\.html$/.test(path)
        ? /<main\b[^>]*>[\s\S]*?<\/main>/ : null;
      if (!region || !region.test(oldHtml) || !region.test(newHtml)
        || oldHtml.replace(region, "COMPONENT") !== newHtml.replace(region, "COMPONENT")) return null;
      tags.add(path === "catalog/index.html" ? "@catalog" : path === "recipes/index.html" ? "@recipes" : "@journal");
    } else return null;
  }
  if (tags.size && changes.some(({ path }) => path === "tests/browser/typographic-copy.spec.mjs")) {
    tags.add("@typographic-copy");
  }
  return [...tags].sort();
}

const recipeDetail = /^recipes\/\d+\/index\.html$/;

function onlyRecipePricesFromCatalog({ path, before, after }, catalogChange) {
  if (!before || !after || !catalogChange) return false;
  const ids = catalogDataChanges(catalogChange.before, catalogChange.after);
  if (!ids?.length || JSON.stringify(before.match(activeContent)) !== JSON.stringify(after.match(activeContent))) return false;

  const literalPrices = source => new Map([...source.matchAll(/^\s*item\((.*)\),\r?\n/gm)].map(([, args]) => {
    const [id, , , price] = JSON.parse(`[${args}]`);
    return [id, price];
  }));
  const oldPrices = literalPrices(catalogChange.before);
  const newPrices = literalPrices(catalogChange.after);
  // Rebuild every amount from the linked product ID. Detail cards show a
  // plain amount, whereas directory links allow a soft break before the unit.
  const detail = recipeDetail.test(path);
  const renderPrice = value => detail ? catalogPrice(value) : catalogPrice(value).replace("/", "<wbr>/");
  const card = /<article class="meal-product">\s*<h3><a href="\.\.\/\.\.\/catalog\/\?product=([a-z\d-]+)#product-\1">[^<]+<\/a><\/h3>\s*(?:<p>[^<]+<\/p>\s*)?<strong>[^<]+<\/strong>\s*<\/article>/g;
  const productLink = /<a class="recipe-record-product(?: recipe-editorial-product__link)?" data-recipe-id="[\w-]+" href="\.\.\/catalog\/\?product=([a-z\d-]+)#product-\1">[\s\S]*?<\/a>/g;
  const expected = before.replace(detail ? card : productLink, (html, id) => {
    const previous = oldPrices.get(id), current = newPrices.get(id);
    if (!ids.includes(id) || typeof previous !== "string" || typeof current !== "string" || previous === current) return html;
    if (/[<>]/.test(current)) return html;
    if (detail) return html.replace(`<strong>${renderPrice(previous)}</strong>`, () => `<strong>${renderPrice(current)}</strong>`);
    const label = '<span class="recipe-record-product__price">' + (html.includes("recipe-editorial-product__link") ? "<strong>" : "");
    return html.replace(label + renderPrice(previous), () => label + renderPrice(current));
  });
  return expected !== before && expected === after;
}

function retiredPhotoChanges(changes) {
  const removed = changes.filter(({ path, status }) => status === "D" && retiredPhotos.has(path));
  const checklist = changes.find(({ path }) => path === staticCheckFile);
  if (removed.length !== retiredPhotos.size || !checklist?.before || !checklist.after) return [];
  let expected = checklist.before;
  for (const { path } of removed) {
    const line = `  "${path}",\n`;
    if (expected.split(line).length !== 2) return [];
    expected = expected.replace(line, "");
  }
  return expected === checklist.after ? [...removed, checklist] : [];
}

export function classifyRelease(changes) {
  // Unknown comparison bases retain the full gate.
  if (!changes) return "full";
  const published = changes.filter(({ path }) => !tooling.test(path));
  if (!published.length) return "none";
  // CI maintenance still runs code checks. Browser scope follows the site artifact.
  // An existing recipe can display the price of a product featured in a new post.
  // Preserve the short gate only when those rendered amounts explain the entire diff.
  const catalogChange = changes.find(({ path }) => path === "assets/catalog-data.js");
  const photoCleanup = new Set(retiredPhotoChanges(changes));
  const editorialChanges = changes.filter(change => !isReleaseMaintenance(change) && !photoCleanup.has(change)
    && (change.path !== "recipes/index.html" || !onlyRecipePricesFromCatalog(change, catalogChange)));
  if (editorialOnly(editorialChanges)) return "editorial";
  if (published.every(({ path, before, after }) => path.endsWith(".html") && onlyTypography(before, after))) return "typography";
  if (published.every(({ path, before, after }) => path.endsWith(".html") && onlyAnchorTargets(before, after))) return "links";
  const tags = scopedBrowserTags(changes);
  return tags?.length ? "scoped" : "full";
}

export function readReleaseChanges(base) {
  if (!/^[a-f0-9]{40}$/i.test(base || "") || /^0+$/.test(base)) return null;
  const git = args => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  try {
    const entries = git(["diff", "--name-status", "--no-renames", "-z", base, "HEAD"]).split("\0").filter(Boolean);
    const content = (ref, path) => {
      try { return git(["show", `${ref}:${path}`]); } catch { return null; }
    };
    const changes = [];
    for (let index = 0; index < entries.length; index += 2) {
      const [status, path] = entries.slice(index, index + 2);
      changes.push({ path, status, ...(path === staticCheckFile || /\.(?:html|json|xml|css|js|ya?ml)$/.test(path)
        ? { before: content(base, path), after: content("HEAD", path) } : {}) });
    }
    return changes;
  } catch {
    return null;
  }
}

export function selectReleaseChecks(changes, requested = "auto") {
  // A manual editorial request never widens the collected test set or bypasses
  // content-only boundaries. Mixed/runtime changes retain their normal scope.
  const scope = requested === "full" ? "full" : classifyRelease(changes);
  if (requested === "editorial" && scope === "none") return { scope: "editorial-check", grep: "" };
  return { scope, grep: scope === "scoped" ? scopedBrowserTags(changes).join("|") : "" };
}

export const shouldPublish = (scope, requested = "auto") => requested !== "editorial" && !["none", "editorial-check"].includes(scope);

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const changes = readReleaseChanges(process.argv[2]);
  const { scope, grep } = selectReleaseChecks(changes, process.argv[3]);
  const pages = scope === "typography" || (scope === "scoped" && grep.split("|").includes("@typography"))
    ? typographyReleasePages(changes) : [];
  const ids = scope === "editorial" ? editorialReleaseIds(changes)
    : scope === "editorial-check" ? [String(JSON.parse(readFileSync(new URL("../content/journal.json", import.meta.url), "utf8"))[0].id)] : [];
  const codeChecksRequired = !["editorial", "editorial-check"].includes(scope)
    || changes.some(change => releaseCodeFiles.has(change.path));
  const output = `editorial_ids=${JSON.stringify(ids)}\nscope=${scope}\ncode_checks_required=${codeChecksRequired}\npublish_required=${shouldPublish(scope, process.argv[3])}\nbrowser_required=${["full", "editorial", "editorial-check", "typography", "scoped"].includes(scope)}\nbrowser_grep=${grep}\ntypography_pages=${JSON.stringify(pages)}\n`;
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, output);
  process.stdout.write(output);
}
