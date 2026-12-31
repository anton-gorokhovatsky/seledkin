import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { storeModule, withOpeningHours, validExceptions } from "./store-hours.mjs";
import { catalogPrice } from "../assets/catalog-model.js";
import { catalogDataChanges, editorialOnly, editorialReleaseIds } from "./editorial-release.mjs";

// Generated public files are checked separately by pnpm lint. Changes to their
// sources cannot use a shorter gate when the generated result changes structure.
const tooling = /^(?:(?:tests|scripts|templates|content|docs|\.github)\/|playwright(?:\.editorial)?\.config\.mjs$|[^/]+\.md$)/;
const releaseScopeFile = "scripts/release-scope.mjs";
const staticCheckFile = "scripts/check-static.mjs";
const pagesWorkflowFile = ".github/workflows/pages.yml";
const releaseCodeFiles = new Set([releaseScopeFile, pagesWorkflowFile, "scripts/browser-plan.mjs", "scripts/preview-release.mjs",
  "scripts/confirmed-prices.mjs", "scripts/test-after-lint.mjs", "content/prices/confirmed.json"]);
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

// Retire this migration after the new workflow reaches the published Pages baseline.
// Recognize only the exact replacement of the Node step and the guard
// against verifying the same generated pages twice in a mixed editorial run.
function beforePriceChecks(yaml) {
  return yaml.replace("      - name: Test\n        if: steps.scope.outputs.node_suite != 'none'\n        env:\n          NODE_SUITE: ${{ steps.scope.outputs.node_suite }}\n          PRICE_IDS: ${{ steps.scope.outputs.price_ids }}\n        run: node scripts/test-after-lint.mjs", "      - name: Test\n        if: steps.scope.outputs.code_checks_required == 'true'\n        run: pnpm run test")
    .replace("          if [ \"${{ steps.scope.outputs.code_checks_required }}\" != \"true\" ]; then\n            node scripts/build-site.mjs --check\n            node scripts/build-catalog.mjs --check\n            node scripts/build-media.mjs --check\n          fi", "          node scripts/build-site.mjs --check\n          node scripts/build-catalog.mjs --check\n          node scripts/build-media.mjs --check");
}

function isReleaseMaintenance({ path, before, after }) {
  if (path !== pagesWorkflowFile && releaseCodeFiles.has(path)) return true;
  if (path !== pagesWorkflowFile) {
    return workflowFile.test(path) && before != null && after === null;
  }
  if (typeof before === "string" && typeof after === "string") {
    before = beforePriceChecks(before);
    after = beforePriceChecks(after);
    if (before === after) return true;
  }
  // A release-only change remains in the Pages diff until the next post.
  // Limit this migration to the existing build and Chrome gate. Do not
  // accept new build commands or an alternative upload/deployment target.
  if (typeof before === "string" && typeof after === "string" && !before.includes("\n  browser:") && after.includes("\n  browser:")) {
    const build = after.split("\n  browser:")[0];
    const checks = yaml => yaml.match(/      - name: Checkout\n[\s\S]*?        run: pnpm install --frozen-lockfile --ignore-scripts\n/)?.[0];
    const chrome = yaml => yaml.match(/      - name: Verify the selected post using preinstalled Chrome\n(?:        [^\n]*\n)+/)?.[0];
    const commands = text => text.match(/^ *(?:- )?(?:uses|run): .*$/gm) ?? [];
    const original = checks(before), post = chrome(before);
    const deploy = before.slice(before.indexOf("    environment:\n")).replace("    needs: build\n", "").trimEnd();
    const upload = before.slice(before.indexOf("        uses: actions/upload-pages-artifact@"), before.indexOf("\n  deploy:"))
      .replace("          path: _site", "          name: ${{ steps.artifact.outputs.name }}\n          path: _site");
    if (original && original === checks(build) && post && post === chrome(build)
      && build.trimEnd().endsWith(upload.trimEnd()) && upload.includes("path: _site")
      && after.endsWith(deploy + "\n        with:\n          artifact_name: ${{ needs.build.outputs.artifact_name }}\n")
      && JSON.stringify(commands(build)) === JSON.stringify([
        ...commands(original), "        run: node scripts/browser-plan.mjs", ...commands(post),
        "        uses: actions/upload-artifact@v7.0.2",
        '        run: echo "name=site-${{ github.run_attempt }}" >> "$GITHUB_OUTPUT"',
        ...commands(upload),
      ])) return true;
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

// The portrait gains one in-page link and a programmatically focusable
// destination. Keep all other markup, including the audio URLs, byte-identical.
function onlyAboutAudioJump(before, after) {
  const caption = /(<div class="founder-source__copy">\s*<h2 id="founder-title">[^<]+<\/h2>\s*<p class="source-caption">[^<]+<\/p>)(\n[ \t]+)<p>/;
  const link = '<a class="founder-source__source-link" href="#oleg-audio-title" aria-describedby="oleg-audio-title">Послушать Олега</a>';
  const heading = '<h3 id="oleg-audio-title">';
  if (!before || !after || !caption.test(before) || before.includes('href="#oleg-audio-title"')
    || !before.includes(heading) || before.split('id="oleg-audio-title"').length !== 2) return false;
  return after === before.replace(caption, '$1$2' + link + '$2<p>')
    .replace(heading, '<h3 id="oleg-audio-title" tabindex="-1">');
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

// The same schedule can change both the footer invitation and the delivery
// terms. Unwrap only the exact suffix, preserving all other text and markup.
function onlyFooterDelivery(path, before, after) {
  const footer = /<footer class="source-footer"[^>]*>[\s\S]*?<\/footer>/;
  const lead = /<p class="source-footer__lead">[\s\S]*?<\/p>/;
  const offer = /<span(?: data-shop-delivery-through="\d{4}-\d{2}-\d{2}"(?: data-shop-delivery-resumes="\d{4}-\d{2}-\d{2}")? hidden)?>( или заказать доставку)<\/span>\.(?=\s*<\/p>)/;
  const unwrap = html => html.replace(footer, block => block.replace(lead, text => text.replace(offer, "$1.")));
  const oldHtml = unwrap(before), newHtml = unwrap(after);
  if (oldHtml === before && newHtml === after) return false;
  if (oldHtml === newHtml) return true;
  if (path === "index.html") return onlyDeliveryMarkup(oldHtml, newHtml, "delivery-terms");
  return path === "catalog/index.html" && onlyDeliveryMarkup(oldHtml, newHtml, "delivery-summary");
}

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
  if (!after) return false;
  const body = after.body.trim();
  const control = selector.replace(/\s+/g, " ");
  if (before && [
    ":where(button, summary, .source-button, .floating-menu, .catalog-order-shortcut, .source-hero__journal-link, .source-hero__journal-control)",
    ":where(.source-button, .floating-menu, .theme-toggle)",
  ].includes(control)) {
    const offset = /(^|;)\s*--control-label-offset\s*:\s*-?0?\.0\d+em\s*;/g;
    const mask = rule => rule.body.replace(offset, "$1OFFSET;");
    return mask(before) === mask(after) && mask(after) !== after.body;
  }
  if (selector === "button > .harpoon-mark:only-child > use") {
    const ink = /^transform:\s*translate\(-[0-5](?:\.\d)?%,\s*-[0-5](?:\.\d)?%\);$/;
    return (!before || ink.test(before.body.trim())) && ink.test(body);
  }
  return !before && selector === ".source-button__label,\n  .theme-toggle [data-theme-label],\n  .floating-menu__label"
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
          : onlyHeroActionLabelOffset(oldRules.get(key), newRules.get(key), selector) ? "@hero-actions"
          : /^\s*\.delivery-waybill__(?:price(?:\s+span)?|notice(?:\[hidden\]|\s+(?:h3|p))?|regular:not\(\[hidden\]\))\s*$/.test(selector) ? "@delivery"
          : /^\s*\.source-footer__(?:base|credit|legal)(?=[\s>.#[:]|$)/.test(selector) ? "@signature"
          : /^\s*\.source-footer__(?:content|details|portrait|postscript|channels)(?=[\s>.#[:]|$)/.test(selector) ? "@footer"
          : recipeSheet && /^\s*(?:\.(?:recipes?-)[\w-]+|\[data-recipe-)[^,]*$/.test(selector) ? "@recipes"
          : /^\s*\.contacts-source(?=[\s_.#[:]|$)/.test(selector) ? "@contacts"
          : /^\s*\.catalog-(?:[\w-]+)(?=[\s.#[:]|$)/.test(selector) ? "@catalog"
          : /^\s*\.founder-source__(?:copy \.(?:source-caption|founder-source__source-link)|library)\s*$/.test(selector) ? "@about-story"
          : /^\s*\.journal-preview__(?:list|entry(?:\s+img)?|media)\s*$/.test(selector) ? "@hero-journal"
          : /^\s*\.watch-catch__(?:item\s+a|photo(?:\s+img)?)\s*$/.test(selector) ? "@recipes"
          : [".journal-reading", ".journal-story .journal-reading > h2"].includes(selector.trim()) ? "@journal"
          : selector.trim() === ".journal-story .recipe-current > h2" ? "@recipes"
          : /^\s*\.(?:journal-historical|recipe-archive-note)(?=[\s_.#[:]|$)/.test(selector) ? "@journal"
          : /^\s*(?:\[data-desktop-editorial\]\s+)?\.source-hero__journal(?=[\s_.#[:\-]|$)/.test(selector) && !/[+~]|:has\(/.test(selector) ? "@hero-journal"
          : /^\s*\.afisha(?=[\s_.#[:]|$)/.test(selector) ? "@afisha" : null;
        if (!tag) return null;
        if (selector.trim() === ".journal-story .recipe-current > h2") tags.add("@journal");
        if (/^\s*\.(?:journal-preview|watch-catch)__(?:list|entry|media|item|photo)\b/.test(selector)) tags.add("@typographic-copy");
        tags.add(tag);
      }
    }
    // Moving otherwise identical rules can change the cascade; be conservative.
    const common = map => [...map.keys()].filter(key => oldRules.has(key) && newRules.has(key));
    if (JSON.stringify(common(oldRules)) !== JSON.stringify(common(newRules))) return null;
    return [...tags];
  } catch { return null; }
}

// A special opening day changes two public files. Compare both against the
// same generator used by the build. Regular hours also affect theme and layout.
function specialHoursOnly(changes) {
  const site = changes.find(change => change.path === "content/site.json");
  const data = changes.find(change => change.path === "assets/store-data.js");
  const home = changes.find(change => change.path === "index.html");
  if (!site || !data || !home) return false;
  try {
    const before = JSON.parse(site.before), after = JSON.parse(site.after);
    const previous = before.store, current = after.store;
    const expected = { ...before, store: { ...previous, exceptions: current.exceptions } };
    if (JSON.stringify(expected) !== JSON.stringify(after) ||
        JSON.stringify(previous.exceptions) === JSON.stringify(current.exceptions)) return false;
    return validExceptions(current.exceptions)
      && data.before === storeModule(previous) && data.after === storeModule(current)
      && home.before === withOpeningHours(home.before, previous)
      && home.before !== home.after && home.after === withOpeningHours(home.before, current);
  } catch {
    return false;
  }
}

// The album sheet belongs only to /journal/. Keep shared styles, new media,
// active markup and everything outside its generated region on their own gates.
function onlyAtlasStyles(source) {
  if (!source?.trim() || /@import|url\s*\(|:has\(/i.test(source)) return false;
  try {
    const rules = [...cssRules(source).values()];
    return rules.length > 0 && rules.every(({ selector, body }) => !/[{}]/.test(body)
      && selector.replaceAll(":is(:hover, :focus-visible)", "").replaceAll(":is(h2, h3)", "").split(",")
        .every(part => /^\s*\.(?:journal-atlas(?:__[\w-]+)?|journal-album|atlas-record[\w-]*|album-(?:row|photo|quote)[\w-]*)(?=[\s.:>#\[]|$)/.test(part)
          && !/[+~;]/.test(part)));
  } catch { return false; }
}

function onlyAtlasMarkup(before, after) {
  const region = /<!-- shared:journal-archive:start -->([\s\S]*?)<!-- shared:journal-archive:end -->/g;
  const outside = html => {
    const blocks = [...html.matchAll(region)];
    if (blocks.length !== 1 || /<!-- shared:|<(?:script|style|link|iframe|object|embed|form|base)\b|\son\w+\s*=|javascript:/i.test(blocks[0][1])) return null;
    return html.replace(region, "");
  };
  const old = outside(before);
  return old !== null && old === outside(after);
}

export function scopedBrowserTags(changes, explain = () => {}) {
  if (!changes) return null;
  const aboutMoves = changes.filter(({ path, before, after }) => path === 'about/index.html' && onlyAboutStoryOrder(before, after));
  if (aboutMoves.length) {
    const published = changes.filter(({ path }) => !tooling.test(path));
    if (aboutMoves.length !== 1 || published.filter(({ path }) => path === 'about/index.html').length !== 1) return null;
    const others = published.filter(change => change !== aboutMoves[0]);
    if (!others.every(({ path, before, after }) => path.endsWith('.html') && onlyTypography(before, after))) return null;
    return typographyReleasePages(others).length ? ['@about-story', '@typography'] : ['@about-story'];
  }
  const tags = new Set();
  const specialHours = specialHoursOnly(changes);
  const catalogChange = changes.find(change => change.path === "assets/catalog-data.js");
  const prices = catalogPriceIds(changes);
  for (const { path, before, after } of changes) {
    const unknown = () => { explain(path); return null; };
    if (tooling.test(path)) continue;
    if (specialHours && (path === "assets/store-data.js" || path === "index.html")) {
      tags.add("@store-environment");
      continue;
    }
    if (prices.length && ["assets/catalog-data.js", "catalog/index.html"].includes(path)) {
      tags.add("@prices");
      continue;
    }
    if (prices.length && (path === "recipes/index.html" || path === "index.html" || /^(recipes|journal)\/\d+\/index\.html$/.test(path))
      && onlyLinkedPrices({ path, before, after }, catalogChange, changes)) continue;
    if (/\.(?:js|html)$/.test(path) && before != null && after != null && resourceVersions(before) === resourceVersions(after)) {
      continue;
    } else if (path === "about/index.html" && onlyAboutAudioJump(before, after)) {
      tags.add("@about-story");
    } else if ((path === "journal/atlas.css" && onlyAtlasStyles(before) && onlyAtlasStyles(after))
      || (path === "journal/index.html" && before != null && after != null && onlyAtlasMarkup(before, after))) {
      tags.add("@journal");
      tags.add("@typographic-copy");
    } else if (path === "assets/styles.css") {
      const affected = cssTags(before, after);
      if (!affected) return unknown();
      affected.forEach(tag => tags.add(tag));
    } else if (["assets/recipes-directory.css", "assets/recipes-editorial.css"].includes(path)) {
      const affected = cssTags(before, after, true);
      if (!affected || affected.some(tag => tag !== "@recipes")) return unknown();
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
      if (onlyFooterDelivery(path, oldHtml, newHtml)) { tags.add("@delivery"); continue; }
      if (onlyFooterLayout(oldHtml, newHtml)) { tags.add("@footer"); tags.add("@signature"); continue; }
      if (path === "catalog/index.html" && onlyDeliveryMarkup(oldHtml, newHtml, "delivery-summary")) {
        tags.add("@delivery");
        continue;
      }
      if (recipeDetail.test(path) && onlyLinkedPrices({ path, before, after }, catalogChange)) {
        tags.add("@recipes");
        continue;
      }
      if (path === "index.html") {
        const affected = homeBrowserTags(oldHtml, newHtml);
        if (!affected) return unknown();
        affected.forEach(tag => tags.add(tag));
        continue;
      }
      const region = ["catalog/index.html", "recipes/index.html"].includes(path) || /^journal\/\d+\/index\.html$/.test(path)
        ? /<main\b[^>]*>[\s\S]*?<\/main>/ : null;
      if (!region || !region.test(oldHtml) || !region.test(newHtml)
        || oldHtml.replace(region, "COMPONENT") !== newHtml.replace(region, "COMPONENT")) return unknown();
      tags.add(path === "catalog/index.html" ? "@catalog" : path === "recipes/index.html" ? "@recipes" : "@journal");
    } else return unknown();
  }
  if (tags.size && changes.some(({ path }) => path === "tests/browser/typographic-copy.spec.mjs")) {
    tags.add("@typographic-copy");
  }
  return [...tags].sort();
}

const recipeDetail = /^recipes\/\d+\/index\.html$/;

// A price-only catalog update must reproduce every changed card, including
// both encoded messenger drafts. Keep other products and package units intact.
const productRows = source => new Map([...source.matchAll(/^\s*item\((.*)\),\r?\n/gm)].map(([, args]) => {
  const row = JSON.parse(`[${args}]`);
  return [row[0], row];
}));

export function catalogPriceIds(changes) {
  const data = changes?.find(change => change.path === "assets/catalog-data.js");
  const page = changes?.find(change => change.path === "catalog/index.html");
  if (!data?.before || !data.after || !page?.before || !page.after) return [];
  const ids = catalogDataChanges(data.before, data.after);
  if (!ids?.length) return [];
  const old = productRows(data.before), next = productRows(data.after);
  const invariant = ([id, unit, name, price, description, metadata = {}]) => {
    const { priceSource, ...other } = metadata ?? {};
    return JSON.stringify([id, unit, name, price.replace(/^\d+/, ""), description, other]);
  };
  const amounts = new Map();
  for (const id of ids) {
    const a = old.get(id), b = next.get(id);
    if (!/^[a-z0-9-]+$/.test(id) || !a || !b || ![a, b].every(row => typeof row[3] === "string" && /^[1-9]\d* ₽\//.test(row[3]))
      || a[3] === b[3] || invariant(a) !== invariant(b)) return [];
    amounts.set(id, [catalogPrice(a[3]), catalogPrice(b[3])]);
  }
  const card = /<article class="catalog-product" id="product-([a-z0-9-]+)" tabindex="-1" data-product-id="\1"[^>]*>[\s\S]*?<\/article>/g;
  const expected = page.before.replace(card, (html, id) => {
    if (!amounts.has(id)) return html;
    const [previous, current] = amounts.get(id);
    if (!html.includes(`<strong>${previous}</strong>`) || html.split(encodeURIComponent(previous)).length !== 3) return html;
    amounts.delete(id);
    return html.replaceAll(previous, current).replaceAll(encodeURIComponent(previous), encodeURIComponent(current));
  });
  return amounts.size === 0 && expected !== page.before && expected === page.after ? ids : [];
}

// A price update can also archive the old amount in the original journal
// text. Require the exact source wrapper and reproduce the public removal.
function onlyArchivedPrice(path, changes, previousPrices, expected, after) {
  const id = path.match(/^journal\/(\d+)\/index\.html$/)?.[1];
  if (!id) return false;
  const source = changes.find(change => change.path === `content/journal/${id}.html`);
  if (!source?.before || !source.after) return false;
  const body = expected.match(/<div class="ship-log-entry__body">[\s\S]*?<\/div>/)?.[0];
  for (const price of previousPrices) {
    const [amount, pack] = price.split(" за ");
    if (!pack) continue;
    const phrase = `Банка ${pack} стоит ${amount}.`;
    const archived = `<span class="journal-historical-price">${phrase}</span>`;
    if (!body?.includes(phrase) || source.before.replace(phrase, archived) !== source.after) continue;
    const parts = expected.split(phrase);
    if (parts.length === 2 && parts[0].replace(/ $/, "") + parts[1].replace(/^ /, "") === after) return true;
  }
  return false;
}

function onlyLinkedPrices({ path, before, after }, catalogChange, changes = []) {
  if (!before || !after || !catalogChange) return false;
  const ids = catalogDataChanges(catalogChange.before, catalogChange.after);
  if (!ids?.length || JSON.stringify(before.match(activeContent)) !== JSON.stringify(after.match(activeContent))) return false;

  const oldPrices = productRows(catalogChange.before);
  const newPrices = productRows(catalogChange.after);
  // Rebuild each amount from the linked product ID. Detail and homepage cards show a
  // plain amount, whereas directory links allow a soft break before the unit.
  const detail = path !== "recipes/index.html";
  const renderPrice = value => catalogPrice(value).replace("/", "<wbr>/");
  const card = /<article class="meal-product">\s*<h3><a href="\.\.\/\.\.\/catalog\/\?product=([a-z\d-]+)#product-\1">[^<]+<\/a><\/h3>\s*(?:<p>[^<]+<\/p>\s*)?<strong>[^<]+<\/strong>\s*<\/article>/g;
  const productLink = /<a class="recipe-record-product(?: recipe-editorial-product__link)?" data-recipe-id="[\w-]+" href="\.\.\/catalog\/\?product=([a-z\d-]+)#product-\1">[\s\S]*?<\/a>/g;
  const preview = /<h4><a href="catalog\/\?product=([a-z\d-]+)#product-\1"><span class="catalog-product-name">[^<]+<\/span><\/a><\/h4><strong>[^<]+<\/strong>/g;
  const directoryCard = /<article class="meal-product">\s*<h4><a href="\.\.\/catalog\/\?product=([a-z\d-]+)#product-\1">[^<]+<\/a><\/h4>\s*(?:<p>[^<]+<\/p>\s*)?<strong>[^<]+<\/strong>\s*<\/article>/g;
  const previousPrices = new Set();
  const replacePrice = (html, id) => {
    const previous = oldPrices.get(id)?.[3], current = newPrices.get(id)?.[3];
    if (!ids.includes(id) || typeof previous !== "string" || typeof current !== "string" || previous === current) return html;
    if (/[<>]/.test(current)) return html;
    if (!html.startsWith("<a ")) return html.replace(`<strong>${catalogPrice(previous)}</strong>`, () => {
      previousPrices.add(catalogPrice(previous));
      return `<strong>${catalogPrice(current)}</strong>`;
    });
    const label = '<span class="recipe-record-product__price">' + (html.includes("recipe-editorial-product__link") ? "<strong>" : "");
    return html.replace(label + renderPrice(previous), () => label + renderPrice(current));
  };
  const expected = detail ? before.replace(path === "index.html" ? preview : card, replacePrice)
    : before.replace(productLink, replacePrice).replace(directoryCard, replacePrice);
  return expected !== before && (expected === after || onlyArchivedPrice(path, changes, previousPrices, expected, after));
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
    && (change.path !== "recipes/index.html" || !onlyLinkedPrices(change, catalogChange)));
  if (editorialOnly(editorialChanges)) return "editorial";
  if (editorialChanges.some(({ path }) => path === pagesWorkflowFile)
    && editorialOnly(editorialChanges.filter(({ path }) => path !== pagesWorkflowFile))) return "full";
  if (published.every(({ path, before, after }) => path.endsWith(".html") && onlyTypography(before, after))) return "typography";
  if (published.every(({ path, before, after }) => path.endsWith(".html") && onlyAnchorTargets(before, after))) return "links";
  const tags = scopedBrowserTags(changes);
  return tags?.length ? "scoped" : "full";
}

export function readReleaseChanges(base, head = "HEAD") {
  if (!/^[a-f0-9]{40}$/i.test(base || "") || /^0+$/.test(base)) return null;
  const git = args => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  try {
    const entries = git(["diff", "--name-status", "--no-renames", "-z", base, head]).split("\0").filter(Boolean);
    const content = (ref, path) => {
      try { return git(["show", `${ref}:${path}`]); } catch { return null; }
    };
    const changes = [];
    for (let index = 0; index < entries.length; index += 2) {
      const [status, path] = entries.slice(index, index + 2);
      changes.push({ path, status, ...(path === staticCheckFile || /\.(?:html|json|xml|css|js|ya?ml)$/.test(path)
        ? { before: content(base, path), after: content(head, path) } : {}) });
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
  if (requested === "browser-check" && scope === "none") return { scope: "browser-check", grep: "@hero-actions|@prices" };
  if (requested === "editorial" && scope === "none") return { scope: "editorial-check", grep: "" };
  return { scope, grep: scope === "scoped" ? scopedBrowserTags(changes).join("|") : "" };
}

export const shouldPublish = (scope, requested = "auto") => !["editorial", "browser-check"].includes(requested) && !["none", "editorial-check", "browser-check"].includes(scope);

// Code or test changes in this push require the full Node suite. Maintenance
// that was already checked can remain in the Pages diff until the next release.
// Always classify the public files against the entire published baseline.
export function pushedPaths(head = "HEAD") {
  try {
    let base = "origin/main";
    if (process.env.GITHUB_ACTIONS === "true") {
      if (process.env.GITHUB_EVENT_NAME !== "push") return null;
      base = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8")).before;
      if (!/^[0-9a-f]{40}$/i.test(base) || /^0+$/.test(base)) return null;
      // A multi-commit push can start before the two commits in the checkout.
      try { execFileSync("git", ["cat-file", "-e", `${base}^{commit}`], { stdio: "ignore" }); }
      catch { execFileSync("git", ["fetch", "--no-tags", "--depth=1", "origin", base], { stdio: "ignore" }); }
    }
    return execFileSync("git", ["diff", "--name-only", "-z", base, head],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).split("\0").filter(Boolean);
  } catch { return null; }
}

function nodeSuite(scope, grep, codeChecks, changes, paths) {
  if (!codeChecks) return "none";
  if (scope === "browser-check") return "prices";
  if (scope !== "scoped" || !grep.split("|").every(tag => ["@prices", "@hero-actions"].includes(tag))) return "all";
  const code = path => /^(?:scripts\/|templates\/|tests\/|\.github\/|playwright.*\.mjs$)/.test(path);
  const prices = grep.split("|").includes("@prices");
  const extraData = path => path.startsWith("content/") && !(prices
    && (path === "content/prices/confirmed.json" || /^content\/journal\/\d+\.html$/.test(path)));
  if (!paths || paths.some(path => code(path) || extraData(path)) || changes.some(change => code(change.path)
      && !change.path.startsWith("tests/") && !isReleaseMaintenance(change))) return "all";
  return prices ? "prices" : "none";
}

export function releasePlan(changes, requested = "auto", paths = changes?.map(change => change.path)) {
  const { scope, grep } = selectReleaseChecks(changes, requested);
  const hasTag = name => grep.split("|").includes(name);
  const pages = scope === "typography" || hasTag("@typography") ? typographyReleasePages(changes) : [];
  const ids = scope === "editorial" ? editorialReleaseIds(changes)
    : scope === "editorial-check" ? [String(JSON.parse(readFileSync(new URL("../content/journal.json", import.meta.url), "utf8"))[0].id)] : [];
  const codeChecks = !["editorial", "editorial-check"].includes(scope)
    || changes.some(change => releaseCodeFiles.has(change.path));
  return {
    node_suite: nodeSuite(scope, grep, codeChecks, changes, paths),
    editorial_ids: ids, scope, code_checks_required: codeChecks, publish_required: shouldPublish(scope, requested),
    browser_required: ["full", "editorial", "editorial-check", "browser-check", "typography", "scoped"].includes(scope),
    browser_grep: scope === "typography" ? "@typography" : grep, typography_pages: pages,
    // Only the no-change rehearsal uses examples. A release always takes IDs from the diff.
    price_ids: scope === "browser-check" ? ["caviar-005", "coho-roe-2026", "trout-roe"]
      : scope === "full" || hasTag("@prices") ? catalogPriceIds(changes) : [],
  };
}

export function printPlan(plan) {
  const output = Object.entries(plan).map(([key, value]) => `${key}=${Array.isArray(value) ? JSON.stringify(value) : value}\n`).join("");
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, output);
  process.stdout.write(output);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const changes = readReleaseChanges(process.argv[2]);
  printPlan(releasePlan(changes, process.argv[3], pushedPaths() ?? undefined));
}
