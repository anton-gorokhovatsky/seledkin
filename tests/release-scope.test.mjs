import { storeModule, withOpeningHours } from "../scripts/store-hours.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyRelease, readReleaseChanges, scopedBrowserTags, selectReleaseChecks, typographyReleasePages } from "../scripts/release-scope.mjs";
import { readFileSync } from "node:fs";

test("manual editorial selection cannot override content-only boundaries", () => {
  const changes = [{ path: "recipes/701/index.html", after: "<h1>Рецепт</h1>" }];
  assert.deepEqual(selectReleaseChecks(changes, "editorial"), { scope: "full", grep: "" });
  assert.deepEqual(selectReleaseChecks(changes), { scope: "full", grep: "" });
  assert.deepEqual(selectReleaseChecks(changes, "full"), { scope: "full", grep: "" });
  assert.deepEqual(selectReleaseChecks(null), { scope: "full", grep: "" });
});

const before = '<footer><a class="credit" href="https://example.com/">Дизайн и разработка</a></footer>';
const after = before.replace("https://example.com/", "https://gorokhovatsky.tech/?point=ks-fish");
const page = (path = "index.html", content = after) => ({ path, before, after: content });

test("soft hyphens and nonbreaking spaces in copy use the focused typographic gate", () => {
  const original = '<main><h3 id="meal">Ужин с морепродуктами</h3></main>';
  assert.equal(classifyRelease([{ path: "recipes/index.html", before: original,
    after: original.replace("с морепродуктами", "с\u00a0морепро\u00adдуктами") },
    { path: "content/recipes.json" }, { path: "tests/browser/recipes.spec.mjs" }]), "typography");
});

test("the typographic gate cannot hide changes to words, attributes, code or CSS", () => {
  const original = '<h3 class="meal">Ужин с морепродуктами</h3><script>const label = "a b";</script><style>.a { color: red; }</style>';
  for (const changed of [original.replace("Ужин", "Обед"), original.replace('class="meal"', 'class="mea\u00adl"'),
    original.replace('"a b"', '"a\u00a0b"'), original.replace("color: red", "color:\u00a0red"), original + "<p>Текст</p>"]) {
    assert.equal(classifyRelease([{ path: "recipes/index.html", before: original, after: changed }]), "full");
  }
  assert.equal(classifyRelease([{ path: "recipes/index.html", before: original, after: original.replace("морепро", "морепро\u00ad") },
    { path: "assets/recipes-editorial.css" }]), "full");
});

test("naming the existing link groups and fixing the typography test use only their scoped browser checks", () => {
  const hero = '<div class="source-hero__actions" aria-label="Основные действия"><a href="catalog/">Каталог</a></div>';
  const footer = '<footer class="source-footer"><div class="source-footer__actions" aria-label="Связаться с лавкой"><a href="tel:+79990000000">Позвонить</a></div></footer>';
  const nameGroup = html => html.replace(' aria-label=', ' role="group" aria-label=');
  const home = { path: "index.html", before: hero + footer, after: nameGroup(hero) + nameGroup(footer) };
  const journal = { path: "journal/702/index.html", before: footer, after: nameGroup(footer) };
  const workflow = { path: ".github/workflows/pages.yml" };
  const typography = { path: "tests/browser/typographic-copy.spec.mjs" };
  assert.deepEqual(selectReleaseChecks([home, journal, workflow, typography]),
    { scope: "scoped", grep: "@link-groups|@typographic-copy" });
  assert.deepEqual(selectReleaseChecks([home, journal]), { scope: "scoped", grep: "@link-groups" });
  for (const after of [home.after.replace('role="group"', 'role="navigation"'),
    home.after.replace('href="catalog/"', 'href="journal/"'), home.after + "<p>Новый текст</p>"]) {
    assert.equal(classifyRelease([{ ...home, after }, journal, workflow, typography]), "full");
  }
});

const aboutStoryFixture = () => {
  const head = '<html><head><link href="../assets/styles.css?v=same"></head><body><main>';
  const story = '<section class="founder-source" aria-labelledby="founder-title"><div class="founder-source__inner source-shell"><h2 id="founder-title">Олег</h2><p>История лавки.</p></div>';
  const archive = '<nav class="founder-source__sources source-shell" aria-labelledby="oleg-interviews-title"><h3 id="oleg-interviews-title">Разговоры с Олегом</h3><a href="https://example.com/interview">Полный разговор</a></nav>\n'
    + '<!-- shared:audio-library:start --><section class="founder-source__library source-shell" aria-labelledby="oleg-audio-title"><h3 id="oleg-audio-title">Радиоархив</h3><img src="radio.webp" width="120" height="80" alt="Эфир"><ul><li id="audio-one"><a href="https://example.com/audio#t=1">О рыбе</a></li><li id="audio-two">Об икре</li></ul><script>const archive = true;</script></section><!-- shared:audio-library:end -->';
  const reasons = '<section class="about-overview__reasons source-section" aria-labelledby="about-reasons-title"><h2 id="about-reasons-title">Три причины</h2><article>Первая причина</article><article>Вторая причина</article><article>Третья причина</article></section>';
  const closing = '<section class="about-closing source-section" aria-labelledby="about-principle"><blockquote id="about-principle">Старая концовка</blockquote></section></main><footer>Контакты</footer></body></html>';
  return { archive, reasons, closing,
    before: `${head}${story}\n${archive}\n</section>\n\n${reasons}\n\n${closing}`,
    after: `${head}${story}\n</section>\n\n${reasons}\n\n${archive}\n\n${closing}` };
};

const aboutStoryChange = after => {
  const fixture = aboutStoryFixture();
  return { path: 'about/index.html', before: fixture.before, after: after ?? fixture.after };
};

test('the accepted about order selects only its story check and preserves literal content', () => {
  const change = aboutStoryChange();
  assert.deepEqual(selectReleaseChecks([change]), { scope: 'scoped', grep: '@about-story' });
  assert.deepEqual(scopedBrowserTags([change]), ['@about-story']);
  assert.deepEqual(typographyReleasePages([change]), []);
  const whitespace = change.after.replace('</div>\n</section>', '</div>\n\n    </section>')
    .replace('\n<nav class=', '\n\n        <nav class=');
  assert.deepEqual(scopedBrowserTags([aboutStoryChange(whitespace)]), ['@about-story']);
  assert.equal(classifyRelease([{ path: 'about/index.html', before: change.after, after: change.before }]), 'full');
  assert.deepEqual(selectReleaseChecks([change], 'full'), { scope: 'full', grep: '' });
});

test('about order combines only with typographic pages and reports those pages without about', () => {
  const paths = ['index.html', 'recipes/index.html', 'journal/index.html', 'recipes/627/index.html',
    'recipes/659/index.html', 'recipes/666/index.html', 'recipes/702/index.html'];
  const copy = '<main><h1>Счастливой рыбалки</h1><a href="/catalog/">Цены</a></main>';
  const typography = paths.map(path => ({ path, before: copy, after: copy.replace('Счастливой', 'Счаст\u00adливой') }));
  const changes = [aboutStoryChange(), ...typography, { path: 'scripts/site-content.mjs' }, { path: 'tests/browser/about-story.spec.mjs' }];
  assert.deepEqual(selectReleaseChecks(changes), { scope: 'scoped', grep: '@about-story|@typography' });
  assert.deepEqual(typographyReleasePages(changes), paths);
  assert.deepEqual(selectReleaseChecks(changes, 'editorial'), { scope: 'scoped', grep: '@about-story|@typography' });
  const invalid = [copy.replace('рыбалки', 'готовки'), copy.replace('/catalog/', '/recipes/'),
    copy.replace('h1>', 'h2>'), copy + '<p>Ещё текст</p>', null];
  for (const after of invalid) assert.equal(classifyRelease([aboutStoryChange(), { ...typography[0], after }]), 'full');
  assert.equal(classifyRelease([aboutStoryChange(), { path: 'new/index.html', after: copy }]), 'full');
});

test('about order never covers changed targets, copy, IDs, media, code, nested markup or neighbouring sections', () => {
  const { after, archive, reasons, closing } = aboutStoryFixture();
  const invalid = [after.replace('/interview', '/changed'), after.replace('Полный разговор', 'Новый разговор'),
    after.replace('id="audio-one"', 'id="other"'), after.replace('radio.webp', 'other.webp'),
    after.replace('width="120"', 'width="121"'), after.replace('archive = true', 'archive = false'),
    after.replace('<ul>', '<ul style="display:none">'), after.replace('<li id="audio-one">', '<li id="audio-one"><em>'),
    after.replace('История лавки.', 'Другая история.'), after.replace('Первая причина', 'Иная причина'),
    after.replace('Старая концовка', 'Другая концовка'), after.replace('Контакты', 'Другие контакты'),
    after.replace('styles.css?v=same', 'styles.css?v=changed'),
    after.replace('\n\n' + closing, '\n<p>Extra HTML</p>\n' + closing),
    after.replace(reasons, '<div>' + reasons + '</div>'),
    after.replace(archive, archive + archive), after.replace(archive + '\n\n' + closing, closing + '\n' + archive),
    after.replace('<article>Первая причина</article><article>Вторая причина</article>', '<article>Вторая причина</article><article>Первая причина</article>')];
  for (const changed of invalid) assert.equal(classifyRelease([aboutStoryChange(changed)]), 'full');
  assert.equal(classifyRelease([aboutStoryChange(), aboutStoryChange()]), 'full');
});

test('the about allowance cannot combine with even otherwise scoped runtime or style changes', () => {
  for (const change of [
    { path: 'assets/mobile-hero.js', before: 'old();', after: 'changed();' },
    { path: 'assets/styles.css', before: '.catalog-order{gap:1rem}', after: '.catalog-order{gap:2rem}' },
    { path: 'assets/new.webp', before: 'old', after: 'new' },
    { path: 'catalog/index.html', before: '<main>Каталог</main>', after: '<main>Новый каталог</main>' },
  ]) assert.equal(classifyRelease([aboutStoryChange(), change]), 'full');
});

test("a shared link destination uses the short gate even when generated on every page", () => {
  assert.equal(classifyRelease([
    page(), page("catalog/index.html"), page("journal/698/index.html"),
    page("templates/footer.html"), { path: "tests/site.test.mjs" },
  ]), "links");
});

test("visible text, semantics, layout and resource links still require browsers", () => {
  for (const content of [after.replace("Дизайн", "Автор"), after.replace("credit", "other"),
    after.replace("<a ", '<a target="_blank" '), after + "<p>Ещё текст</p>",
    after.replace("https://gorokhovatsky.tech/?point=ks-fish", "javascript:alert(1)")]) {
    assert.equal(classifyRelease([page("index.html", content)]), "full");
  }
  assert.equal(classifyRelease([{ path: "index.html", before: '<link href="a.css">', after: '<link href="b.css">' }]), "full");
  assert.equal(classifyRelease([{ path: "index.html", before: `<script>const link = '${before}'</script>`, after: `<script>const link = '${after}'</script>` }]), "full");
});

test("runtime, media, routing, added pages and unknown files retain the full gate", () => {
  for (const path of ["assets/styles.css", "assets/site.js", "assets/fish.webp", "CNAME", "sitemap.xml", "unknown.txt"]) {
    assert.equal(classifyRelease([page(), { path }]), "full", path);
  }
  for (const change of [{ path: "journal/new/index.html", after }, { path: "about/index.html", before }]) {
    assert.equal(classifyRelease([change]), "full");
  }
});

test("tooling and documentation do not republish an unchanged site", () => {
  assert.equal(classifyRelease(["AGENTS.md", "ACCESSIBILITY.md", "README.md", ".github/workflows/pages.yml",
    "scripts/release-scope.mjs", "tests/release-scope.test.mjs"].map(path => ({ path }))), "none");
});

const menuPage = routes => `<main>Same content</main><nav aria-label="Меню сайта">${routes.map(([href, label], i) =>
  `<a href="${href}"${href === "catalog/" ? ' aria-current="page"' : ""}><span aria-hidden="true">0${i + 1}</span><span>${label}</span></a>`).join("")}</nav>
<nav class="site-navigation-fallback source-shell" id="site-navigation-fallback" aria-label="Разделы сайта" tabindex="-1" data-menu-fallback>${routes.map(([href, label]) =>
  `<a href="${href}"${href === "catalog/" ? ' aria-current="page"' : ""}>${label}</a>`).join("")}</nav><footer>Same contacts</footer>`;
const menuRoutes = [["catalog/", "Продукты и цены"], ["#assortment", "Что продаём"], ["#contacts", "Контакты"]];
const retainedMenuRoutes = menuRoutes.filter(([href]) => href !== "#assortment");

test("changing menu items selects navigation while generated page content stays unchanged", () => {
  for (const routes of [retainedMenuRoutes, [...menuRoutes].reverse(), [...menuRoutes, ["recipes/", "Рецепты"]],
    menuRoutes.map(([href, label]) => [href, label === "Контакты" ? "Адрес лавки" : label])]) {
    const changes = ["index.html", "catalog/index.html", "about/index.html", "journal/700/index.html"]
      .map(path => ({ path, before: menuPage(menuRoutes), after: menuPage(routes) }));
    assert.equal(classifyRelease(changes), "scoped");
    assert.deepEqual(scopedBrowserTags(changes), ["@navigation"]);
  }
});

test("navigation selection cannot hide changed behaviour, layout or content outside its links", () => {
  const before = menuPage(menuRoutes), after = menuPage(retainedMenuRoutes);
  for (const changed of [after.replace("Same content", "New content"), after.replace("Same contacts", "New contacts"),
    after.replace('href="catalog/"', 'href="catalog/" onclick="newBehaviour()"'),
    after.replace('href="catalog/"', 'href="javascript:newBehaviour()"'),
    after.replace('aria-label="Меню сайта"', 'aria-label="Другое меню"'), after + "<script>newBehaviour()</script>",
    after.replace('<span>Контакты</span>', '<strong>Контакты</strong>')]) {
    assert.equal(classifyRelease([{ path: "index.html", before, after: changed }]), "full");
  }
  for (const change of [{ path: "assets/site.js", before: "old();", after: "new();" },
    { path: "assets/styles.css", before: ".site-menu{gap:1rem}", after: ".site-menu{gap:2rem}" }]) {
    assert.equal(classifyRelease([{ path: "index.html", before, after }, change]), "full");
  }
});

const region = (name, text) => `<!-- shared:${name}:start -->${text}<!-- shared:${name}:end -->`;
const journalUpdate = () => [
  { path: "content/journal/700.html", after: "<p>Новая авторская запись</p>" },
  { path: "content/journal.json", before: "[]", after: '[{"id":700}]' },
  { path: "journal/700/index.html", after: "<h1>Новая запись</h1>" },
  { path: "assets/journal-700.jpg" },
  { path: "assets/journal-700-480.webp" },
  { path: "assets/media-variants.json", before: '[{"file":"hero.mp4"}]', after: '[{"file":"hero.mp4"},{"file":"journal-700-480.webp"}]' },
  ...Object.entries({ "index.html": ["journal-hero", "journal-hero-products", "journal-preview"], "catalog/index.html": ["journal-search"], "journal/index.html": ["journal-archive"] })
    .map(([path, names]) => ({ path, before: `<main>${names.map(name => region(name, "old")).join("")}</main>`, after: `<main>${names.map(name => region(name, "new")).join("")}</main>` })),
  { path: "sitemap.xml", before: '<urlset><url><loc>https://ks.fish/</loc></url></urlset>', after: '<urlset><url><loc>https://ks.fish/</loc></url><url><loc>https://ks.fish/journal/700/</loc></url></urlset>' },
];

test("a journal publication and its generated previews use the focused browser suite", () => {
  assert.equal(classifyRelease(journalUpdate()), "editorial");
  assert.equal(classifyRelease([...journalUpdate(), { path: "tests/fixtures/journal-november-2026.json" }, { path: "README.md" }]), "editorial");
});

test("journal updates cannot hide changes to layout, templates, runtime or other media", () => {
  for (const path of ["assets/styles.css", "assets/site.js", "templates/journal-story.html", "scripts/site-content.mjs", "content/site.json", "assets/hero.mp4", ".github/workflows/pages.yml"]) {
    assert.equal(classifyRelease([...journalUpdate(), { path }]), "full", path);
  }
  for (const path of ["index.html", "catalog/index.html", "journal/index.html", "sitemap.xml", "assets/media-variants.json"]) {
    const changes = journalUpdate();
    const change = changes.find(item => item.path === path);
    change.after = path.endsWith(".json") ? '[{"file":"hero.mp4","changed":true}]' : change.after + "<!-- changed outside journal -->";
    assert.equal(classifyRelease(changes), "full", path);
  }
  const scripted = journalUpdate();
  scripted[0].after += "<script>newBehavior()</script>";
  assert.equal(classifyRelease(scripted), "full");
  const deleted = journalUpdate();
  deleted.find(item => item.path === "journal/700/index.html").after = null;
  assert.equal(classifyRelease(deleted), "full");
});

test("missing or unavailable comparison bases cannot skip the full gate", () => {
  for (const base of [undefined, "", "0".repeat(40), "f".repeat(40)]) {
    assert.equal(classifyRelease(readReleaseChanges(base)), "full");
  }
});

test("the footer credit has a bounded gate without covering other footer or shared styles", () => {
  const css = selector => ({ path: "assets/styles.css", before: `${selector}{gap:1rem}`,
    after: `${selector}{gap:2rem}` });
  const changes = [css(".source-footer__base > small"),
    { path: "assets/author-signature.js", before: "old();", after: "new();" }];
  changes[0].after += "@media(max-width:40rem){.source-footer__credit::part(credit){flex-direction:row}}";
  assert.equal(classifyRelease(changes), "scoped");
  assert.deepEqual(scopedBrowserTags(changes), ["@signature"]);
  for (const selector of [".source-footer", ".source-footer::before", ":root",
    ".source-footer__base, .site-menu"]) {
    assert.equal(classifyRelease([css(selector)]), "full", selector);
  }
});

test("footer layout selects its scenarios while preserving content, destinations and the rest of the page", () => {
  const before = '<main>Same page</main>' + region('footer', '<footer><p>Subscribe here</p><a href="https://example.com/">Channel</a><script src="footer.js"></script></footer>');
  const after = before.replace('<p>Subscribe here</p><a href="https://example.com/">Channel</a>', '<div><a href="https://example.com/">Channel</a><p>Subscribe here</p></div>');
  const html = changed => ({path:'about/index.html', before, after:changed});
  assert.deepEqual(scopedBrowserTags([html(after)]), ['@footer', '@signature']);
  assert.deepEqual(scopedBrowserTags([{path:'assets/styles.css', before:'.source-footer__postscript{gap:1rem}', after:'.source-footer__postscript{gap:2rem}'}]), ['@footer']);
  for (const changed of [after.replace('Same page','Changed page'), after.replace('Subscribe','Buy'),
    after.replace('example.com','changed.com'), after.replace('footer.js','new.js'), after.replace('<div>', '<div onclick="run()">')]) {
    assert.equal(classifyRelease([html(changed)]), 'full');
  }
});

test("removing the optional footer return link keeps a bounded footer gate", () => {
  const link = '<a href="#">В\u00a0начало</a>';
  const before = '<main>Same page</main>' + region('footer', `<footer><p>Copyright</p><a href="https://example.com/">Author</a>${link}<script src="footer.js"></script></footer>`);
  const after = before.replace(link, '');
  const html = changed => ({ path: 'about/index.html', before, after: changed });
  assert.deepEqual(selectReleaseChecks([html(after)]), { scope: 'scoped', grep: '@footer|@signature' });
  for (const changed of [after.replace('Same page', 'Changed page'), after.replace('Copyright', 'New copy'),
    after.replace('example.com', 'changed.com'), after.replace('footer.js', 'new.js'),
    after.replace('<p>', '<p onclick="run()">')]) {
    assert.equal(classifyRelease([html(changed)]), 'full');
  }
  assert.equal(classifyRelease([{ path: 'about/index.html', before: after, after: before }]), 'full');
});

test("component changes select customer scenarios, including responsive CSS", () => {
  const changes = [
    { path: "assets/styles.css", before: ':root{--ink:black}.catalog-order{gap:1rem}',
      after: ':root{--ink:black}.catalog-order{gap:2rem}@container contacts (max-width:38rem){.contacts-source__card{display:block}}' },
    { path: "assets/order-list.js", after: "setupOrderList()" },
    { path: "assets/order-message.js", after: "setupProductTelegramOrders()" },
    { path: "assets/mobile-hero.js", after: "setupMobileHero()" },
    { path: "assets/analytics.js", after: "reachGoal()" },
    { path: "about/index.html", before: '<script src="../assets/site.js?v=old"></script>', after: '<script src="../assets/site.js?v=new"></script>' },
    { path: "journal/377/index.html", before: '<header>header</header><main>original</main><footer>footer</footer>', after: '<header>header</header><main>original plus historical context</main><footer>footer</footer>' },
  ];
  assert.equal(classifyRelease(changes), "scoped");
  assert.deepEqual(scopedBrowserTags(changes), ["@afisha", "@analytics", "@catalog", "@contacts", "@journal"]);
});

test("recipe pages, dedicated styles and filtering select recipe journeys", () => {
  const original = '<header>shared</header><main><h1>Recipes</h1></main><footer>shared</footer>';
  const changes = [
    { path: "recipes/index.html", before: original, after: original.replace('Recipes', 'Compact recipe introduction') },
    { path: "assets/recipes-directory.js", before: "oldFilter()", after: "filter()" },
    { path: "assets/recipes-editorial.css", before: '.recipes-intro{gap:2rem}', after: '.recipes-intro{gap:1rem}@media(width<=46rem){.recipe-jump{gap:0}}' },
    { path: "assets/recipes-directory.css", before: '.recipe-chooser{margin:2rem}', after: '.recipe-chooser{margin:1rem}' },
  ];
  assert.equal(classifyRelease(changes), "scoped");
  assert.deepEqual(scopedBrowserTags(changes), ["@recipes"]);
  for (const changed of [original.replace('shared', 'new menu'), original + '<script>newBehavior()</script>']) {
    assert.equal(classifyRelease([{ path: 'recipes/index.html', before: original, after: changed }]), "full");
  }
  assert.equal(classifyRelease([{ path: 'assets/recipes-editorial.css', before: '.recipes-intro{gap:2rem}', after: ':root{--ink:red}.recipes-intro{gap:1rem}' }]), "full");
});

test("menu end spacing selects navigation without hiding overflow or other layout changes", () => {
  const before = '@media (width > 61.1875rem){.site-menu__service-inner{min-height:0;padding-top:0;overflow-y:auto;}}';
  const after = before.replace('padding-top:0;', 'padding-top:0;padding-bottom:0;')
    .replace('{.site-menu__service-inner', '{.site-menu__routes{padding-bottom:0;}.site-menu__service-inner');
  const changes = [{ path: "assets/styles.css", before, after }];
  assert.equal(classifyRelease(changes), "scoped");
  assert.deepEqual(scopedBrowserTags(changes), ["@navigation"]);
  for (const changed of [after.replace('overflow-y:auto', 'overflow-y:hidden'),
    after.replace('min-height:0', 'min-height:100%'), after + ':root{--ink:red}',
    after.replace('.site-menu__routes{padding-bottom:0;', '.site-menu__routes{font-size:1rem;padding-bottom:0;')]) {
    assert.equal(classifyRelease([{ path: "assets/styles.css", before, after: changed }]), "full");
  }
});

test("delivery price styles select their reflow scenario without admitting other components", () => {
  const before = '.delivery-waybill__price{font-size:8rem}.delivery-waybill__price span{font-size:.48em}';
  const after = before.replace('8rem', 'min(8rem,32cqi)');
  const changes = [{ path: "assets/styles.css", before, after }];
  assert.equal(classifyRelease(changes), "scoped");
  assert.deepEqual(scopedBrowserTags(changes), ["@delivery"]);
  for (const extra of [':root{--serif:serif}', '.delivery-waybill{display:block}', '.source-button{display:none}']) {
    assert.equal(classifyRelease([{ path: "assets/styles.css", before, after: after + extra }]), "full");
  }
});

test("only a verified schedule exception, generated store module and matching JSON-LD use the store checks", () => {
  const ordinary = { timeZone: "Europe/Moscow", hours: { open: "11:00", close: "20:00" }, exceptions: {} };
  const shorter = { ...ordinary, exceptions: { "2030-03-01": { open: "10:00", close: "16:00" } } };
  const html = '<script type="application/ld+json">{"@type":"Store"}</script><main>Магазин</main>';
  const changed = store => [
    { path: "content/site.json", before: JSON.stringify({ store: ordinary }), after: JSON.stringify({ store }) },
    { path: "assets/store-data.js", before: storeModule(ordinary), after: storeModule(store) },
    { path: "index.html", before: withOpeningHours(html, ordinary), after: withOpeningHours(html, store) },
  ];
  const changes = changed(shorter);
  assert.deepEqual(scopedBrowserTags(changes), ["@store-environment"]);
  assert.deepEqual(scopedBrowserTags(changes.map(({ path, before, after }) => ({ path, before: after, after: before }))), ["@store-environment"]);
  const [site, data, home] = changes;
  for (const other of [
    [site, data], [data, home], [site, home],
    [site, { ...data, after: data.after + "update();" }, home],
    [site, data, { ...home, after: home.after.replace("16:00", "16:01") }],
    [site, data, { ...home, after: home.after.replace("Магазин", "Другое") }],
    changed({ ...shorter, timeZone: "UTC" }),
    changed({ ...shorter, hours: { open: "10:00", close: "20:00" } }),
    changed({ ...ordinary, exceptions: { "2030-02-29": shorter.exceptions["2030-03-01"] } }),
    changed({ ...ordinary, exceptions: { "2030-03-01": { open: "16:00", close: "10:00" } } }),
    [...changes, { path: "assets/store-time.js", before: "a", after: "b" }],
  ]) assert.equal(classifyRelease(other), "full");
});

test("the delivery notice runs the delivery checks without hiding unrelated changes", () => {
  const receipt = '<div class="delivery-waybill__receipt">\n';
  const before = `<main>${receipt}<p>Доставка по Москве</p></div></main>`;
  const notice = `  <aside class="delivery-waybill__notice" aria-labelledby="delivery-notice-title">
    <h3 id="delivery-notice-title">Праздничный график</h3>
    <p><strong><time datetime="2026-12-20">20 декабря</time></strong> — последний день доставки.</p>
    <p>До <time datetime="2026-12-27">27 декабря</time> можно вызвать курьера.</p>
  </aside>
`;
  const after = before.replace(receipt, receipt + notice);
  const home = { path: "index.html", before, after };
  const styles = { path: "assets/styles.css", before: "", after: ".delivery-waybill__notice h3{margin:0}" };
  assert.deepEqual(selectReleaseChecks([home, styles]), { scope: "scoped", grep: "@delivery" });
  assert.deepEqual(selectReleaseChecks([{ ...home, before: after, after: before }]), { scope: "scoped", grep: "@delivery" });
  const timed = after.replace('aria-labelledby="delivery-notice-title">', 'aria-labelledby="delivery-notice-title" hidden>')
    .replace('datetime="2026-12-27">', 'datetime="2026-12-27" data-delivery-through>');
  const clock = { path: "assets/store-environment.js", before: "storeStatus(now);", after: "updateNotice(now);" };
  assert.deepEqual(selectReleaseChecks([{ ...home, before: after, after: timed }, clock]), {
    scope: "scoped", grep: "@delivery|@store-environment",
  });
  for (const changed of [
    after.replace("Доставка по Москве", "По всей России"),
    after.replace("<p>До", '<p onclick="alert(1)">До'),
    after.replace("<p>До", "<p><iframe src=\"/map/\"></iframe>До"),
  ]) {
    assert.equal(classifyRelease([{ ...home, after: changed }, styles]), "full");
  }
});

test("matching delivery terms on the homepage and catalog select only their shared checks", () => {
  const region = (name, body) => `<!-- shared:${name}:start -->\n${body}\n<!-- shared:${name}:end -->`;
  const terms = '<p>Доставка 490 ₽</p>';
  const summary = 'Доставка 490 ₽';
  const availability = 'data-shop-delivery-through="2026-12-20" hidden';
  const pause = '<p data-shop-delivery-paused hidden>Доставка временно приостановлена.</p>';
  const home = { path: "index.html",
    before: `<main>${region("delivery-terms", terms)}</main>`,
    after: `<main>${region("delivery-terms", `<div ${availability}>${terms}</div>${pause}`)}</main>` };
  const catalog = { path: "catalog/index.html",
    before: `<main><p>${region("delivery-summary", summary)}</p></main>`,
    after: `<main><p>${region("delivery-summary", `<span ${availability}>${summary}</span>`)}</p></main>` };
  assert.deepEqual(selectReleaseChecks([home, catalog]), { scope: "scoped", grep: "@delivery" });
  assert.equal(classifyRelease([{ ...home, after: home.after.replace("<main>", '<main class="changed">') }, catalog]), "full");
  assert.equal(classifyRelease([{ ...home, after: home.after.replace("<p data-shop-delivery-paused", '<p onclick="alert(1)" data-shop-delivery-paused') }, catalog]), "full");
});

test("the delivery schedule can toggle just the invitation in each shared footer", () => {
  const footer = '<footer class="source-footer"><p class="source-footer__lead">Можно приехать или заказать доставку.</p></footer>';
  const dates = 'data-shop-delivery-through="2026-12-20" hidden';
  const scheduled = footer.replace(" или заказать доставку", `<span ${dates}> или заказать доставку</span>`);
  const page = { path: "about/index.html", before: footer, after: scheduled };
  const expected = { scope: "scoped", grep: "@delivery" };
  assert.deepEqual(selectReleaseChecks([page]), expected);
  const resume = html => html.replaceAll(" hidden", ' data-shop-delivery-resumes="2027-01-08" hidden');
  const changes = [["index.html", "delivery-terms"], ["catalog/index.html", "delivery-summary"]].map(([path, name]) => {
    const before = `<!-- shared:${name}:start --><span ${dates}>Доставка</span><!-- shared:${name}:end -->${scheduled}`;
    return { path, before, after: resume(before) };
  });
  assert.deepEqual(selectReleaseChecks([...changes, { ...page, before: scheduled, after: resume(scheduled) }]), expected);
  for (const after of [
    scheduled.replace("приехать", "позвонить"),
    scheduled.replace(" hidden", ' onclick="run()" hidden'),
    scheduled.replace("доставку", "такси"),
    "<main>Изменили и страницу</main>" + scheduled,
  ]) assert.equal(classifyRelease([{ ...page, after }]), "full");
  assert.equal(classifyRelease([{ ...changes[0], after: changes[0].after + "<script>run()</script>" }]), "full");
});

test("shared tokens, mixed selectors, moved rules and unknown modules retain the full gate", () => {
  for (const [before, after] of [
    [':root{--ink:black}', ':root{--ink:blue}'],
    ['.catalog-order, .source-button{color:blue}', '.catalog-order, .source-button{color:red}'],
    ['.catalog-order{color:blue}.catalog-product{color:red}', '.catalog-product{color:red}.catalog-order{color:blue}'],
  ]) assert.equal(classifyRelease([{ path:"assets/styles.css", before, after }]), "full");
  assert.equal(classifyRelease([{ path:"assets/new-runtime.js", after:"newBehavior()" }]), "full");
  assert.equal(classifyRelease([{ path:"catalog/index.html", before:'<main>catalog</main><footer>old</footer>', after:'<main>catalog</main><footer>new</footer>' }]), "full");
});

test("recipe detail prices must match both catalog versions for the linked product", () => {
  const product = value => `  item("roe", "pack", "Икра форели", "${value} ₽/0,250 кг", "Банка"),\n`;
  const catalog = { path: "assets/catalog-data.js", before: product(4990), after: product(5990) };
  const page = '<main><article class="meal-product"><h3><a href="../../catalog/?product=roe#product-roe">Икра форели</a></h3>'
    + '<p>Банка</p><strong>4 990 ₽ за 250 г</strong></article></main>';
  const change = { path: "recipes/42/index.html", before: page, after: page.replace("4 990", "5 990") };
  assert.deepEqual(selectReleaseChecks([change, catalog]), { scope: "scoped", grep: "@afisha|@catalog|@recipes" });
  assert.equal(classifyRelease([change]), "full");
  assert.equal(selectReleaseChecks([change, catalog], "full").scope, "full");
  for (const after of [change.after.replace("5 990", "6 990"), change.after.replace("250", "125"),
    change.after.replace("Банка", "Пачка"), change.after.replace("#product-roe", "#product-other"),
    change.after + "<script>extra()</script>"]) {
    assert.equal(classifyRelease([{ ...change, after }, catalog]), "full");
  }
  for (const original of [page.replace("4 990", "3 990"), page.replaceAll("product-roe", "product-other").replace("product=roe", "product=other")]) {
    assert.equal(classifyRelease([{ ...change, before: original, after: original.replace(/(3|4) 990/, "5 990") }, catalog]), "full");
  }
});

test("automatic publication versions do not turn a catalog change into a full-site pass", () => {
  assert.deepEqual(scopedBrowserTags([
    { path: "assets/catalog-data.js", before: "old catalog", after: "catalog with permanent IDs" },
    { path: "assets/theme.js", before: 'import "./store-time.js?v=old";', after: 'import "./store-time.js";' },
    { path: "assets/site.js", before: 'const map = "assets/store-map.html?v=old";', after: 'const map = "assets/store-map.html";' },
    { path: "about/index.html", before: '<link href="../assets/styles.css?v=old">', after: '<link href="../assets/styles.css">' },
  ]), ["@afisha", "@catalog", "@recipes"]);
  assert.equal(classifyRelease([{ path: "assets/theme.js", before: 'import "./store-time.js?v=old"; oldLogic();', after: 'import "./store-time.js"; newLogic();' }]), "full");
  assert.equal(classifyRelease([{ path: "assets/theme.js", before: 'import "https://external.example/module.js?v=old";', after: 'import "https://external.example/module.js?v=new";' }]), "full");
});

test("exact catalog links and gallery destinations select the catalog journey without hiding other changes", () => {
  const original = '<main><a href="../../catalog/?q=икра">Цена</a><img data-href="../../catalog/?q=икра"></main>';
  const exact = original.replaceAll("../../catalog/?q=икра", "../../catalog/?product=caviar-001#product-caviar-001");
  assert.deepEqual(scopedBrowserTags([{ path: "journal/700/index.html", before: original, after: exact }]), ["@catalog"]);
  const home = '<a href="catalog/?q=икра">Цена</a><img data-href="catalog/?q=икра">';
  const exactHome = home.replaceAll("catalog/?q=икра", "catalog/?product=caviar-001#product-caviar-001");
  assert.deepEqual(scopedBrowserTags([{ path: "index.html", before: home, after: exactHome }]), ["@catalog"]);
  for (const changed of [exactHome.replace("Цена", "Другая цена"), exactHome.replace("#product-caviar-001", "#other"), exactHome.replaceAll("catalog/?", "journal/?")]) {
    assert.equal(classifyRelease([{ path: "index.html", before: home, after: changed }]), "full");
  }
});

const heroRuntime = readFileSync(new URL('../assets/site.js', import.meta.url), 'utf8');
const changedHeroRuntime = heroRuntime.replace('let currentIndex = 0;', 'let currentIndex = 1;');

test("only the guarded desktop journal and its own CSS select the journal focus journeys", () => {
  const changes = [
    { path: 'assets/site.js', before: heroRuntime, after: changedHeroRuntime },
    { path: 'assets/styles.css', before: '.source-hero__journal-card img { filter: none; }',
      after: '@media (prefers-reduced-motion: reduce) { .source-hero__journal-card img { transition: none; } }' },
  ];
  assert.equal(classifyRelease(changes), 'scoped');
  assert.deepEqual(scopedBrowserTags(changes), ['@hero-journal']);
  assert.equal(selectReleaseChecks(changes, 'full').scope, 'full');
});

test("homepage journal and mobile selections run the affected browser journeys", () => {
  const region = (name, body) => `<!-- shared:${name}:start -->${body}<!-- shared:${name}:end -->\n`;
  const oldOrder = region("journal-hero-products", "<button>Заказать</button>");
  const before = "<main>\n"
    + region("journal-hero", "<a>Запись</a>") + oldOrder
    + region("journal-preview", "<a>Запись</a>")
    + region("mobile-hero", "<a>Снимок</a>")
    + region("recipe-home", "<a>Командир счастливой «Щуки»</a>") + "</main>";
  const after = before.replace(oldOrder, "").replaceAll("Запись", "Форель").replace("Снимок", "Ряпушка")
    .replace("Командир", "Коман\u00adдир");
  const change = { path: "index.html", before, after };
  const css = { path: "assets/styles.css", before: "[data-desktop-editorial] .source-hero__journal {grid-template-rows:auto auto auto}",
    after: "[data-desktop-editorial] .source-hero__journal {grid-template-rows:auto auto}" };
  assert.deepEqual(scopedBrowserTags([change, css]), ["@afisha", "@hero-journal"]);
  for (const changed of [
    after.replace("</main>", "<footer>Новый подвал</footer></main>"),
    after.replace("Форель", "<script>init()</script>"),
    after.replace("Форель", '<span onclick="init()">Форель</span>'),
    after.replace("Коман\u00adдир", "Капитан"),
    after.replace("</main>", region("journal-hero", "<a>Дубль</a>") + "</main>"),
  ]) {
    assert.equal(classifyRelease([{ ...change, after: changed }]), "full");
  }
});

test("journal focus scope rejects a changed guard, escaped code, duplicates and missing boundaries", () => {
  for (const after of [
    changedHeroRuntime.replace('heroJournal instanceof HTMLElement &&', 'true &&'),
    changedHeroRuntime.replace('let currentIndex = 1;', '}\nmenuGlobalSideEffect();\nif (true) {\nlet currentIndex = 1;'),
    changedHeroRuntime.replace('const titles = heroJournalCards.map((card) =>',
      'const braceOpen = /{/;\n}\nconsole.log("escaped guard");\nif (true) {\nconst braceClose = /}/;\nconst titles = heroJournalCards.map((card) =>'),
    changedHeroRuntime.replace('let currentIndex = 1;', 'const nested = `a${`b`}`; let currentIndex = 1;'),
    changedHeroRuntime.replace('if (mapFrame instanceof HTMLIFrameElement)', 'if (true)'),
    changedHeroRuntime + '\nmenuGlobalSideEffect();',
    changedHeroRuntime.replace('const keyboardNavigationKeys = new Set([', 'const keyboardNavigationKeys = new Set(["Other",'),
    changedHeroRuntime + changedHeroRuntime,
  ]) {
    assert.equal(classifyRelease([{ path: 'assets/site.js', before: heroRuntime, after }]), 'full');
  }
});

test("journal focus CSS cannot reach siblings, global tokens, other components or unknown runtime", () => {
  for (const selector of [':root', '.source-hero', '.source-hero__journal + .catalog-product',
    '.source-hero__journal ~ footer', '.source-hero__journal:has(+ .catalog-product)', '.floating-menu']) {
    assert.equal(classifyRelease([{ path: 'assets/styles.css', before: '', after: `${selector} { color: red; }` }]), 'full', selector);
  }
  assert.equal(classifyRelease([
    { path: 'assets/site.js', before: heroRuntime, after: changedHeroRuntime },
    { path: 'assets/theme.js', before: 'oldTheme()', after: 'changedTheme()' },
  ]), 'full');
});

test('only editorial-link start alignment selects its existing consumer check', () => {
  const before = '.editorial-link {\n gap: .8rem;\n min-height: 44px;\n}';
  const after = before.replace(' gap:', ' justify-content: start;\n gap:');
  const changes = [{ path: 'assets/styles.css', before, after }];
  assert.equal(classifyRelease(changes), 'scoped');
  assert.deepEqual(scopedBrowserTags(changes), ['@editorial-links']);
  for (const changed of [after.replace('44px', '20px'), after.replace('start', 'end'),
    after.replace('.editorial-link', '.editorial-link + main'), after + ':root { color: red; }']) {
    assert.equal(classifyRelease([{ path: 'assets/styles.css', before, after: changed }]), 'full');
  }
});


test("whole-word caption wrapping combines its recipe check with exact typographic copy", () => {
  const copy = { path: "index.html", before: '<main><h3>Простая паста</h3></main>',
    after: '<main><h3>Прос\u00adтая паста</h3></main>' };
  const css = { path: "assets/styles.css", before: '.watch-catch__name{font-size:inherit;text-wrap: balance;}',
    after: '.watch-catch__name{font-size:inherit;text-wrap: wrap;}' };
  assert.deepEqual(selectReleaseChecks([copy, css]), { scope: "scoped", grep: "@recipes|@typography" });
  assert.deepEqual(typographyReleasePages([copy, css]), ["index.html"]);
  for (const extra of [css.after.replace('inherit', '1rem'), css.after.replace('wrap;', 'pretty;')]) {
    assert.equal(classifyRelease([copy, { ...css, after: extra }]), "full");
  }
  assert.equal(classifyRelease([{ ...copy, after: copy.after.replace('паста', 'рыба') }, css]), "full");
  assert.equal(classifyRelease([copy, css, { path: "assets/unknown.js", after: "newRuntime()" }]), "full");
});


test('the homepage action optical offset keeps its exact component gate', () => {
  const before = '.source-hero__actions{display:flex;align-items:center;gap:1rem}';
  const after = '.source-hero__actions{--control-label-offset:-0.06em;display:flex;align-items:center;gap:1rem}';
  const css = { path: 'assets/styles.css', before, after };
  assert.deepEqual(selectReleaseChecks([css]), { scope: 'scoped', grep: '@hero-actions' });
  assert.deepEqual(selectReleaseChecks([{ ...css, before: '.kept{color:black}', after: '.kept{color:black}@supports(font:-apple-system-body){.source-hero__actions{--control-label-offset:-0.03em;}}' }]), { scope: 'scoped', grep: '@hero-actions' });
  assert.deepEqual(selectReleaseChecks([{ ...css, before: '.kept{color:black}@supports(font:-apple-system-body){.source-hero__actions{--control-label-offset:-0.03em;}}', after: '.kept{color:black}' }]), { scope: 'scoped', grep: '@hero-actions' });
  assert.equal(classifyRelease([{ ...css, before: undefined, after }]), 'full');
  for (const changed of [after.replace('center', 'start'), after.replace('gap:1rem', 'gap:2rem'),
    after.replace('.source-hero__actions', ':root'), after.replace('-0.06em', 'var(--other)')]) {
    assert.equal(classifyRelease([{ ...css, after: changed }]), 'full');
  }
});

test("only the shared label and standalone harpoon ink can use the button optics checks", () => {
  const icon = 'button > .harpoon-mark:only-child > use { transform: translate(-4%, -4.5%); }';
  const labels = '.source-button__label,\n  .theme-toggle [data-theme-label],\n  .floating-menu__label';
  const trim = `@supports (transform: translateY(round(nearest, 1em, .5px))) { ${labels} { transform: translateY(round(nearest, var(--control-label-offset), .5px)); } }`;
  const css = { path: "assets/styles.css", before: ".kept { color: red; }" };
  const change = after => selectReleaseChecks([{ ...css, after: css.before + after }]);
  assert.deepEqual(change(icon + trim), { scope: "scoped", grep: "@control-optics" });
  for (const other of [icon.replace(":only-child", ""), icon.replace("-4%", "-40%"),
    icon.replace("4.5%);", "4.5%); width: 3em;"), trim.replace(".5px));", "1em));"),
    trim.replace(".floating-menu__label", "body"), icon + " :root { --ink: blue; }"]) {
    assert.equal(change(other).scope, "full");
  }
});

test("only the journal album and its own styles use the journal and caption checks", () => {
  const area = content => `<main><!-- shared:journal-archive:start -->${content}<!-- shared:journal-archive:end --></main>`;
  const html = { path: "journal/index.html", before: area("<p>Снимок</p>"), after: area('<div class="journal-album">Снимок</div>') };
  const css = { path: "journal/atlas.css", before: ".journal-atlas { display:block }", after: "@media (max-width: 52rem) { .album-row { display: contents; gap: calc(1rem + .5vw) } }" };
  for (const changes of [[html], [css], [html, css]]) {
    assert.deepEqual(selectReleaseChecks(changes), { scope: "scoped", grep: "@journal|@typographic-copy" });
  }
  for (const extra of ["<script>init()</script>", '<img onload="start()">', "<style>body{display:none}</style>"]) {
    assert.equal(classifyRelease([css, { ...html, after: area(extra) }]), "full");
  }
  for (const after of [html.after + "<footer></footer>", html.after.repeat(2), null]) {
    assert.equal(classifyRelease([css, { ...html, after }]), "full");
  }
  for (const after of [":root { --ink: red }", ".album-photo, body { color:red }", ".album-row + footer { display:none }",
    ".album-row { background:url(image.jpg) }", null]) {
    assert.equal(classifyRelease([html, { ...css, after }]), "full");
  }
  for (const path of ["journal/archive.js", "assets/new.webp", "assets/site.js"]) {
    assert.equal(classifyRelease([html, css, { path }]), "full");
  }
});

test("the home photo groups and journal reading links stay within their own browser scenarios", () => {
  const css = after => ({ path: "assets/styles.css", before: "", after });
  const journal = css(".journal-preview__entry img { width: 100%; }");
  const recipe = css("@media (min-width:61.25rem) { @container (max-width:21.5rem) { .watch-catch__item a { display:grid; } } }");
  const reading = css(".journal-reading { display:grid; } .journal-story .journal-reading > h2, .journal-story .recipe-current > h2 { margin:0; }");
  assert.deepEqual(selectReleaseChecks([journal]), { scope: "scoped", grep: "@hero-journal|@typographic-copy" });
  assert.deepEqual(selectReleaseChecks([recipe]), { scope: "scoped", grep: "@recipes|@typographic-copy" });
  assert.deepEqual(selectReleaseChecks([reading]), { scope: "scoped", grep: "@journal|@recipes" });
  for (const selector of [".journal-preview__entry + footer", ".journal-preview__media:has(nav)",
    ".watch-catch__photo ~ header", ".watch-catch__name", ".journal-reading a, body", ".recipe-current > h2"]) {
    assert.equal(classifyRelease([css(selector + " { color:red; }")]), "full", selector);
  }
});

test("only the portrait shortcut, archive focus and local spacing use the about story checks", () => {
  const before = '<div class="founder-source__copy"><h2 id="founder-title">Олег</h2><p class="source-caption">Владелец</p>\n  <p>Рассказ</p></div>'
    + '<h3 id="oleg-audio-title">Архив</h3><a href="https://soundcloud.com/example">Эфир</a>';
  const after = before.replace('  <p>', '  <a class="founder-source__source-link" href="#oleg-audio-title" aria-describedby="oleg-audio-title">Послушать Олега</a>\n  <p>')
    .replace('id="oleg-audio-title"', 'id="oleg-audio-title" tabindex="-1"');
  const jump = { path: "about/index.html", before, after };
  const css = { path: "assets/styles.css", before: "", after: ".founder-source__copy .founder-source__source-link { margin-bottom: 1rem; }" };
  assert.deepEqual(selectReleaseChecks([jump, css]), { scope: "scoped", grep: "@about-story" });
  for (const edited of [after.replace("#oleg-audio-title", "#other"), after.replace("Рассказ", "Иной текст"),
    after.replace("example", "wrong"), after.replace("-1", "0"), after.replace("<a ", "<a onclick=\"run()\" ")]) {
    assert.equal(classifyRelease([{ ...jump, after: edited }, css]), "full");
  }
  for (const selector of [".founder-source__source-link", ".founder-source__library + footer", ".founder-source__copy .source-caption, h2"]) {
    assert.equal(classifyRelease([jump, { ...css, after: selector + " { color:red; }" }]), "full");
  }
});
