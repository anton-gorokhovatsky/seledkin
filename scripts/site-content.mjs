import { validDate, validHours, validExceptions } from "./store-hours.mjs";
import { readFileSync } from "node:fs";
import { countNoun, typographText } from "../assets/typography.js";
import { catalog, inventory } from "../assets/catalog-data.js";
import { catalogPrice, productNotes, productDescription, orderLinks, productHref, positionCount, groupCatalogProducts } from "../assets/catalog-model.js";
import { recipeContent, recipes, recipeOpening, recipeIngredients, resolveProduct, currentSelections, productCatalogHref, productRecipeLinks, recipeForEntry, editorialPath } from "./recipe-content.mjs";
import { olegSources, audioTime, radioHref } from "./oleg-content.mjs";

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const site = JSON.parse(read("content/site.json"));
export const store = site.store;
if (store.timeZone !== "Europe/Moscow" || !validHours(store.hours)) throw new Error("Invalid regular shop hours");
if (!validExceptions(store.exceptions)) throw new Error("Invalid shop-hours exception");
const holidayDelivery = site.delivery.holiday;
if (holidayDelivery) {
  const { lastDeliveryDay, courierThrough, resumesOn } = holidayDelivery;
  if (!validDate(lastDeliveryDay) || !validDate(courierThrough) || courierThrough < lastDeliveryDay
    || (resumesOn !== null && (!validDate(resumesOn) || resumesOn <= lastDeliveryDay))) {
    throw new Error("Invalid holiday delivery dates");
  }
}
export const regularHours = `Ежедневно с&nbsp;${store.hours.open} до&nbsp;${store.hours.close}`;
const media = JSON.parse(read("assets/media-variants.json"));
export const entries = JSON.parse(read("content/journal.json")).map(entry => ({
  ...entry,
  body: read(`content/journal/${entry.id}.html`).trim(),
}));

export const journalEntries = entries.filter(entry => !recipeForEntry(entry.id));
const heroJournalProductId = entry => entry.catalogProductIds?.[0];

function selectDistinctProducts(entries, productId) {
  const used = new Set();
  const selected = [];
  for (const entry of entries) {
    const id = productId(entry);
    if (id && used.has(id)) continue;
    if (id) used.add(id);
    selected.push(entry);
    if (selected.length === 5) break;
  }
  return selected;
}

// Each homepage card represents the photographed product. A journal article can link to several products.
export function selectHomeEntries(list) {
  const newest = [...list].sort((a, b) => b.date.localeCompare(a.date));
  for (const entry of newest) {
    if (typeof entry.mobileHero?.eligible !== "boolean" || !entry.mobileHero.reason?.trim()) {
      throw new Error(`Review mobile homepage suitability for publication ${entry.id}`);
    }
    if (entry.editorialOnly && entry.mobileHero.eligible) throw new Error(`A non-product story cannot enter the mobile product gallery: ${entry.id}`);
  }
  const journal = newest.filter(entry => !recipeForEntry(entry.id) && entry.homeJournal !== false);
  const photos = newest.filter(entry => entry.mobileHero.eligible);
  return {
    desktop: selectDistinctProducts(journal, heroJournalProductId),
    mobile: selectDistinctProducts(photos, entry => resolveHomeProduct(entry).product.id),
  };
}
export const { desktop: homeJournalEntries, mobile: mobileHomeEntries } = selectHomeEntries(entries);

export function resolveHomeProduct(entry) {
  const recipe = recipeForEntry(entry.id);
  const ids = recipe ? recipe.products.map(selection => resolveProduct(selection).product.id) : entry.catalogProductIds ?? [];
  const id = entry.mobileHero?.productId ?? (ids.length === 1 ? ids[0] : null);
  const category = catalog.find(category => category.items.some(product => product.id === id));
  const product = category?.items.find(product => product.id === id);
  if (!id || !ids.includes(id) || !product?.price || !entry.heroOrderName?.trim()) {
    throw new Error(`Homepage publication ${entry.id} needs a current product and order caption`);
  }
  return { product, category: category.slug };
}

const escape = value => String(value).replaceAll("&", "&amp;").replaceAll('"', "&quot;")
  .replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const plain = value => value.replaceAll("&nbsp;", "\u00a0").replaceAll("&amp;", "&").replaceAll("&quot;", '"');
const text = value => escape(typographText(plain(value)));

function renderHolidayDeliveryNotice({ lastDeliveryDay, courierThrough }) {
  return `            <aside class="delivery-waybill__notice" aria-labelledby="delivery-notice-title" hidden>
              <h3 id="delivery-notice-title">Праздничный график</h3>
              <p><strong><time datetime="${lastDeliveryDay}">${date({ date: lastDeliveryDay }, false)}</time></strong> — последний день доставки из лавки.</p>
              <p>Затем <strong>до <time datetime="${courierThrough}" data-delivery-through>${date({ date: courierThrough }, false)}</time></strong> можно вызвать курьера самостоятельно. Заранее согласуйте и оплатите заказ.</p>
            </aside>`;
}

const deliverySchedule = holidayDelivery
  ? ` data-shop-delivery-through="${holidayDelivery.lastDeliveryDay}"${holidayDelivery.resumesOn ? ` data-shop-delivery-resumes="${holidayDelivery.resumesOn}"` : ""} hidden`
  : "";

export function renderDelivery(view) {
  const { area, priceRub, timing, minimumOrderRub } = site.delivery;
  const price = text(`${priceRub} ₽`);
  const paused = "Доставка лавки временно приостановлена.";
  if (view === "waybill") {
    const terms = `<p class="delivery-source__lead">${text("Мы доставляем нашу продукцию домой или в офис")} <em>${text(`${timing[0].toLowerCase()}${timing.slice(1)}.`)}</em></p>
            <div class="delivery-waybill__charge">
              <p class="delivery-waybill__price">${price.replace(/( ₽)$/, "<span>$1</span>")}</p>
              <p class="delivery-waybill__area">${text(`${site.address.city}, ${area}`)}</p>
            </div>
            <p class="delivery-source__terms">${minimumOrderRub === 0
    ? "Минимальной суммы заказа нет, это удобно."
    : `Минимальная сумма заказа — ${text(`${minimumOrderRub} ₽`)}.`}</p>`;
    return holidayDelivery ? `${renderHolidayDeliveryNotice(holidayDelivery)}
            <div class="delivery-waybill__regular"${deliverySchedule}>
${terms}
            </div>
            <p class="delivery-source__terms" data-shop-delivery-paused hidden>${paused}</p>` : terms;
  }
  if (view === "home") return `Стоимость доставки ${text(area)} — <strong>${price}.</strong> ${minimumOrderRub === 0
    ? "Минимальной суммы заказа нет, это удобно."
    : `Минимальная сумма заказа — ${text(`${minimumOrderRub} ₽`)}.`}`;
  const summary = `Доставка по Москве ${text(area)} — ${price}, ${minimumOrderRub === 0
    ? "без минимальной суммы заказа."
    : `от ${text(`${minimumOrderRub} ₽`)} за заказ.`}`;
  return holidayDelivery ? `<span${deliverySchedule}>${summary}</span><span data-shop-delivery-paused hidden>${paused}</span>` : summary;
}

export function renderPricePreview() {
  return site.pricePreview.map(selection => {
    const category = catalog.find(item => item.slug === selection.category);
    // When sizes share a name, the first listed size is the homepage example.
    const product = category?.items.find(item => item.name === selection.name);
    if (!product) throw new Error(`Missing preview product: ${selection.name}`);
    const notes = productNotes(product);
    return `              <article class="catalog-product">
                <div class="catalog-product-head">
                  <h4><a href="${escape(productHref(product))}"><span class="catalog-product-name">${text(selection.label ?? product.name)}</span></a></h4><strong>${escape(catalogPrice(product.price))}</strong>
                </div>
                <p>${text(selection.description ?? productDescription(product))}</p>${notes ? `
                <p>${escape(notes)}</p>` : ""}
              </article>`;
  }).join("\n");
}

function template(name, values) {
  return read(`templates/${name}.html`).trimEnd().replace(/{{(\w+)}}/g, (_, key) => {
    if (!(key in values)) throw new Error(`Missing ${name} template value: ${key}`);
    return values[key];
  });
}

function contactActions({ phone = true, phoneName = false, classes = "", catalogOrder = false } = {}) {
  const actions = [
    ...(phone ? [{ href: "tel:+79166751452", label: "Позвонить", variant: "secondary", name: phoneName ? "Позвонить в лавку: +7 916 675‑14‑52" : "" }] : []),
    { href: "https://t.me/+79166751452", label: "Заказать в Телеграме", variant: "primary", channel: "Телеграме" },
    { href: "https://wa.me/79166751452", label: "Заказать в WhatsApp", variant: "primary", channel: "WhatsApp" },
  ];
  return actions.map(({ href, label, variant, name, channel }) => template("button", {
    href, label: text(label), variant, classes: classes ? ` ${classes}` : "",
    attributes: name ? ` aria-label="${text(name)}"` : "",
    labelAttributes: catalogOrder ? ` data-catalog-order-channel="${channel}"` : "",
  })).join("\n");
}

export const renderDeliveryActions = () => contactActions({ phoneName: true, classes: "delivery-source__order" });
export const renderCatalogOrderActions = () => contactActions({ phone: false, catalogOrder: true });

export function renderAboutPreview(root = "", shell = true, excerpt = false) {
  let html = template("about-preview", {
    root, shell: shell ? "source-shell " : "",
    action: template("button", {
      href: `${root}about/`, label: "О лавке и капитане", variant: "outline",
      classes: "", attributes: "", labelAttributes: "",
    }),
  });
  if (excerpt) {
    // The home page quotes the final paragraph; the complete story stays inside.
    const paragraphs = html.match(/^[ \t]*<p>[\s\S]*?<\/p>\n/gm);
    for (const paragraph of paragraphs.slice(0, -1)) html = html.replace(paragraph, "");
    html = html.replace(paragraphs.at(-1), paragraphs.at(-1).replace(/(<p>\s*)/, "$1«…"));
    html = html.replace("Как появилась лавка", "Олег о лавке");
  }
  return html;
}

const street = `${site.address.city}, ${site.address.street}`;
const metroDirections = `Метро ${site.address.metro}. Можно также дойти <span class="metro-route">от метро ${site.address.additionalMetro}.</span>`;
export const contactAddress = `${street}. ${metroDirections}`;

function routeLinks(page, root, numbered) {
  return site.routes.map(({ href, label }, index) => {
    const current = href === `${page}/` ? ' aria-current="page"' : "";
    return numbered
      ? `              <a href="${root}${href}"${current}>
                <span aria-hidden="true">${String(index + 1).padStart(2, "0")}</span>
                <span>${label}</span>
              </a>`
      : `      <a href="${root}${href}"${current}>${label}</a>`;
  }).join("\n");
}

export function renderMenu(page, root) {
  return template("menu", {
    root,
    brandOpen: page === "home"
      ? '<div class="site-menu__brand brand-jelly brand-jelly--panel">'
      : `<a class="site-menu__brand brand-jelly brand-jelly--panel" href="${root}">`,
    brandClose: page === "home" ? "</div>" : "</a>",
    routes: routeLinks(page, root, true),
    regularHours,
    menuActions: contactActions({ phoneName: true }),
    menuAddress: `${street}<br />\n                ${metroDirections}`,
  });
}

export function renderFooter(page, root) {
  const fallback = `    <nav class="site-navigation-fallback source-shell" id="site-navigation-fallback" aria-label="Разделы сайта" tabindex="-1" data-menu-fallback>
${routeLinks(page, root, false)}
    </nav>`;
  return `${fallback}\n${template("footer", {
    deliverySchedule,
    caseUrl: "https://gorokhovatsky.tech/?point=ks-fish",
    root, footerId: page === "catalog" ? "catalog-footer-title" : "footer-title",
    regularHours: `Каждый день с ${store.hours.open} до ${store.hours.close}`,
    footerAddress: `<span class="source-footer__address">${street}.</span> <span class="source-footer__directions">${metroDirections}</span>`,
    footerActions: contactActions({ classes: "source-button--footer-contact" }),
  })}`;
}

export function renderTheme(page) {
  return template("theme-bootstrap", {
    themeSchedule: JSON.stringify({ timeZone: store.timeZone, ...store.hours }),
    baseSetup: page === "404" ? `        const base = document.querySelector("base");
        base.href = window.location.hostname.endsWith(".github.io")
          ? "/seledkin/"
          : "/";` : "",
    posterPreload: page === "home" ? `        const posterPreload = document.createElement("link");
        posterPreload.rel = "preload";
        posterPreload.as = "image";
        posterPreload.fetchPriority = "high";
        posterPreload.href = isDark ? "assets/hero-sea-night-poster.webp" : "assets/hero-sea-poster.webp";
        document.head.append(posterPreload);` : "",
  }).replaceAll(/\n\n/g, "\n");
}

export function renderAnalytics(root) {
  return `    <script type="module" src="${root}assets/analytics.js"></script>`;
}

function date(entry, year = true) {
  const parts = new Intl.DateTimeFormat("ru-RU", {
    day: "numeric", month: "long", ...(year ? { year: "numeric" } : {}), timeZone: "UTC",
  }).formatToParts(new Date(`${entry.date}T12:00:00Z`));
  return parts.filter(part => ["day", "month", "year"].includes(part.type)).map(part => part.value).join(" ");
}

function journalVariants(entry) {
  const variants = media.filter(item => item.source === entry.image && item.width > 32).sort((a, b) => a.width - b.width);
  if (!variants.length) throw new Error(`No media variants for journal entry ${entry.id}`);
  return variants;
}

function journalPhotoRatio(entry) {
  const { width, height } = journalVariants(entry).at(-1);
  return width / height;
}

export function image(entry, root, sizes, deferred = false, hero = false, { journalStack = false } = {}) {
  const variants = journalVariants(entry);
  const srcset = variants.map(item => `${root}assets/${item.file} ${item.width}w`).join(", ");
  const { width, height } = variants.at(-1);
  const source = `${root}assets/${entry.image}`;
  const src = `${root}assets/${variants[0].file}`;
  const attrs = deferred
    ? `src="${media.find(item => item.source === entry.image && item.width === 32) ? source.replace(/\.jpg$/, "-32.webp") : "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='1' height='1'/%3E"}" data-full-src="${src}" data-full-srcset="${srcset}"`
    : `src="${src}" srcset="${srcset}"`;
  const layout = journalStack ? ` style="--journal-photo-empty-height: ${(1 - Math.min(1, height / width)) * 100}%"` : "";
  return `<img ${attrs} sizes="${sizes}" data-source-image="${source}" decoding="async" alt="${entry.alt}" width="${width}" height="${height}"${layout}${hero ? (deferred ? "" : ' fetchpriority="high"') : ' loading="lazy"'} />`;
}

export function renderMobileHero(list = mobileHomeEntries) {
  const photos = list.map(entry => {
    const { product, category } = resolveHomeProduct(entry);
    return { ...entry, item: product, category, orderName: entry.heroOrderName };
  });
  if (!photos.length) throw new Error("Homepage product selection is empty");
  const arrow = '<svg viewBox="0 0 32 18" aria-hidden="true" focusable="false"><use href="#icon-harpoon"></use></svg>';
  const prints = photos.map((photo, i) => {
    const product = photo.item;
    if (!product.id) throw new Error(`Hero product needs a stable anchor: ${product.name}`);
    const href = productHref(product, "", "afisha");
    const links = orderLinks(product);
    if (!photo.orderName) throw new Error(`Hero product needs an order label: ${product.name}`);
    const variants = media.filter(item => item.source === photo.image && item.width > 32);
    const { width, height } = variants.at(-1);
    let img = image({ ...photo, alt: text(photo.alt) }, "", "(max-width: 61.1875rem) calc(100vw - 60px), 1px", i > 0, true);
    if (i === 0) {
      // The full first photograph is needed only on mobile; the tiny fallback avoids a desktop download.
      const srcset = img.match(/srcset="([^"]+)"/)[1];
      img = `<picture><source media="(max-width: 61.1875rem)" srcset="${srcset}">${img.replace(/ srcset="[^"]+"/, "").replace(/src="[^"]+"/, `src="assets/${photo.image.replace(/\.jpg$/, "-32.webp")}"`)}</picture>`;
    }
    return `              <span class="afisha__print" style="--photo-ratio: ${width} / ${height}" data-position="${i}" data-journal-id="${photo.id}" data-caption="${text(product.name)}" data-category="${photo.category}" data-product-id="${product.id}" data-source="${escape(photo.source?.url ?? `https://t.me/kapitanseledkin/${photo.id}`)}" data-href="${escape(href)}" data-price="${escape(catalogPrice(product.price))}" data-order-label="${text(`Заказать ${photo.orderName}`)}" data-telegram="${escape(links.telegram)}" data-whatsapp="${escape(links.whatsapp)}"${i ? ' hidden aria-hidden="true"' : ""}>${img}</span>`;
  }).join("\n");
  const first = photos[0].item;
  const firstHref = productHref(first, "", "afisha");
  const firstOrder = orderLinks(first);
  // Overlapping hidden variants reserve the real maximum at every text size and width.
  const captionSizes = photos.map(photo => {
    const product = photo.item;
    return `<span class="afisha__caption-size" aria-hidden="true"><span>${text(product.name)}</span><span>${escape(catalogPrice(product.price))}</span></span>`;
  }).join("");
  const orderSizes = photos.map(photo => `<span class="afisha__order-label-size" aria-hidden="true">${text(`Заказать ${photo.orderName}`)}</span>`).join("");
  return `          <div class="afisha" data-product-name="${text(first.name)}" data-product-category="${photos[0].category}" data-product-id="${first.id}" data-photo-index="1">
            <div class="afisha__brand brand-jelly brand-jelly--sea"><img src="assets/logo-redrawn-sea.svg" alt="Рыбная лавка капитана Селедкина" width="3600" height="1784"></div>
            <p class="afisha__title">Каче&shy;ствен&shy;ная рыба <em>на&nbsp;каж&shy;дый день,</em> море&shy;про&shy;дукты и&nbsp;рыб&shy;ные дели&shy;ка&shy;тесы в&nbsp;Мос&shy;кве</p>
            <figure class="afisha__gallery">
              <a class="afisha__frame" href="${escape(firstHref)}" aria-label="Открыть ${text(first.name)} в каталоге">
${prints}
              </a>
              <figcaption>
                <div class="afisha__caption"><span class="afisha__caption-current"><span class="afisha__name">${text(first.name)}</span><span class="afisha__price">${escape(catalogPrice(first.price))}</span></span>${captionSizes}</div><button class="afisha__change" type="button" hidden><span class="control-label">Ещё из лавки</span><span class="afisha__change-position" aria-hidden="true"><span class="afisha__count">1/${photos.length}</span>${arrow}</span></button>
                <details class="afisha__order">
                  <summary><span class="afisha__order-label-wrap control-label"><span class="afisha__order-label">${text(`Заказать ${photos[0].orderName}`)}</span>${orderSizes}</span></summary>
                  <div class="afisha__order-channels"><a class="afisha__order-telegram" href="${escape(firstOrder.telegram)}">В Телеграме</a><a class="afisha__order-whatsapp" href="${escape(firstOrder.whatsapp)}">В WhatsApp</a></div>
                </details>
              </figcaption>
              <span class="afisha__status" role="status" aria-live="polite"></span>
            </figure>
            <nav class="afisha__actions" aria-label="Основные действия">
              <a class="afisha__catalog" href="catalog/"><span>Ката­лог и цены</span>${arrow}</a>
            </nav>
          </div>`;
}

function journalBody(entry) {
  // Social hashtag rows are not site navigation. The archived source remains
  // unchanged; inline hashtags keep their words without the social prefix.
  // Keep the original amount in the archive. The linked product shows today's price.
  const body = entry.body.replace(/ ?<span class="journal-historical-price">[^<]+<\/span> ?/g, "")
    .replace(/<p class="journal-source-signature">[\s\S]*?<\/p>/g, "").replace(/<p\b[^>]*>([\s\S]*?)<\/p>/g, (paragraph, content) => {
    const visible = plain(content.replace(/<[^>]*>/g, "")).trim();
    return /^(?:#[\p{L}\p{N}_]+\s*)+$/u.test(visible) ? "" : paragraph;
  }).split(/(<[^>]*>)/g).map(part => part.startsWith("<") ? part
    : part.replace(/(^|[^\p{L}\p{N}_])#(?=[\p{L}])/gu, "$1")).join("");
  const lines = body.split("\n").filter(line => line.trim());
  const historical = recipes.some(recipe => recipe.id === entry.id)
    ? lines.findIndex(line => /Заказы принимаются только.*WhatsApp|class="journal-historical-contacts"/.test(line)) : -1;
  if (historical < 0) return lines.map(line => `                  ${line}`).join("\n");
  // Approved recipe presentation omits the old ordering/contact tail. The
  // archived source stays intact in content and remains linked from the page.
  return lines.slice(0, historical).map(line => `                  ${line}`).join("\n");
}

function journalTitle(value, { hyphenate = false } = {}) {
  // Preview titles wrap at spaces; discretionary syllable breaks are reserved
  // for full page headings that also support enlarged-text reading measures.
  // Keep only the emergency breaks needed by the compact recipe captions
  // at 320px / 200% text, including the wider fallback serif. Compact recipe
  // captions use ordinary wrapping so these breaks do not balance short lines.
  if (!hyphenate) return text(value)
    .replace(/(?<=на\u00a0)сковороде/gu, "ско\u00adво\u00adро\u00adде")
    .replace(/Предельно/gu, "Пре\u00adдельно")
    .replace(/счастливой/gu, "счастли\u00adвой");
  const hyphens = {
    Охлажденная: "Ох\u00adлаж\u00adден\u00adная", эталонная: "эта\u00adлон\u00adная", Карелии: "Ка\u00adре\u00adлии",
    малосольного: "ма\u00adло\u00adсоль\u00adно\u00adго", каспийского: "кас\u00adпий\u00adско\u00adго", паштеты: "паш\u00adте\u00adты",
    копченого: "коп\u00adче\u00adно\u00adго", балтийского: "бал\u00adтий\u00adско\u00adго", Диаметр: "Диа\u00adметр",
    тарелки: "та\u00adрел\u00adки", сантиметров: "сан\u00adти\u00adмет\u00adров",
    Рулетики: "Ру\u00adле\u00adти\u00adки", печенью: "пе\u00adче\u00adнью",
    брюшков: "брю\u00adшков", осетра: "осет\u00adра", горячего: "горя\u00adчего", копчения: "коп\u00adче\u00adния",
    Ряпушка: "Ря\u00adпуш\u00adка", ряпушка: "ря\u00adпуш\u00adка", холодного: "хо\u00adлод\u00adно\u00adго",
    трески: "трес\u00adки", Первая: "Пер\u00adвая", форели: "фо\u00adре\u00adли", форель: "фо\u00adрель",
    новый: "но\u00adвый", залома: "за\u00adло\u00adма", Риеты: "Рие\u00adты",
    Нежнейшая: "Неж\u00adней\u00adшая", Нежнейший: "Неж\u00adней\u00adший", Напилили: "На\u00adпи\u00adли\u00adли",
    крупного: "круп\u00adно\u00adго", чилийского: "чи\u00adлий\u00adско\u00adго", лосося: "ло\u00adсо\u00adся",
    судовой: "су\u00adдо\u00adвой", заморозки: "за\u00adмо\u00adроз\u00adки", Радужная: "Ра\u00adдуж\u00adная", Ирана: "Ира\u00adна",
    Скумбрия: "Скум\u00adбрия", Получили: "По\u00adлу\u00adчи\u00adли", якутскую: "якут\u00adскую",
    паштет: "паш\u00adтет", охлажденной: "ох\u00adлаж\u00adден\u00adной", куриной: "ку\u00adри\u00adной", печени: "пе\u00adче\u00adни",
    нужно: "нуж\u00adно", Черноморский: "Чер\u00adно\u00adмор\u00adский", бычок: "бы\u00adчок", коже: "ко\u00adже",
    Икряная: "Ик\u00adря\u00adная", камбала: "кам\u00adба\u00adла", Селёдкине: "Се\u00adлёд\u00adки\u00adне",
    новинка: "но\u00adвин\u00adка", сельди: "сель\u00adди", Датски: "Дат\u00adски",
    царского: "цар\u00adско\u00adго", тугунка: "ту\u00adгун\u00adка", дикого: "ди\u00adко\u00adго", кижуча: "ки\u00adжу\u00adча", сезона: "се\u00adзо\u00adна",
    малосольная: "ма\u00adло\u00adсоль\u00adная", черноморская: "чер\u00adно\u00adмор\u00adская", барабуля: "ба\u00adра\u00adбу\u00adля", снова: "сно\u00adва",
    Предельно: "Пре\u00adдель\u00adно", простая: "прос\u00adтая", Командир: "Ко\u00adман\u00adдир", счастливой: "счаст\u00adли\u00adвой", Щуки: "Щу\u00adки",
    выбирать: "вы\u00adби\u00adрать", красную: "крас\u00adную", Почему: "По\u00adче\u00adму", важна: "важ\u00adна", упаковка: "упа\u00adков\u00adка",
    выбрать: "вы\u00adбрать", палтуса: "пал\u00adту\u00adса", Мидии: "Ми\u00adдии", рисом: "ри\u00adсом", судака: "су\u00adда\u00adка",
    Патагонские: "Па\u00adта\u00adгон\u00adские", креветки: "кре\u00adвет\u00adки", чесноком: "чес\u00adно\u00adком", разделать: "раз\u00adде\u00adлать", камбалу: "кам\u00adба\u00adлу",
    Перепелиные: "Пе\u00adре\u00adпе\u00adли\u00adные", креветочной: "кре\u00adве\u00adточ\u00adной", икрой: "ик\u00adрой",
    Дымос: "Ды\u00adмос", Креветос: "Кре\u00adве\u00adтос", Камбала: "Кам\u00adба\u00adла", белобрюшка: "бе\u00adло\u00adбрю\u00adшка", сковороде: "ско\u00adво\u00adро\u00adде",
    Тунец: "Ту\u00adнец", васаби: "ва\u00adса\u00adби", Осьминог: "Ось\u00adми\u00adног", секретов: "сек\u00adре\u00adтов", Стейки: "Стей\u00adки",
    Корюшка: "Ко\u00adрюш\u00adка", солнышком: "сол\u00adныш\u00adком", Горбуша: "Гор\u00adбу\u00adша", винном: "вин\u00adном", томатном: "то\u00adмат\u00adном",
    подать: "по\u00adдать", северную: "се\u00adвер\u00adную", креветку: "кре\u00adвет\u00adку", вчера: "вче\u00adра",
    Нерка: "Нер\u00adка", серебряночка: "се\u00adреб\u00adря\u00adноч\u00adка", селедке: "се\u00adлед\u00adке", блины: "бли\u00adны", нужны: "нуж\u00adны",
  };
  return text(value.replace(/\p{L}+/gu, word => hyphens[word] ?? word));
}

function pageTitle(value) {
  // Only very narrow title measures expose these breaks. Ordinary headings
  // retain the typographic ties; enlarged text can move a whole word instead
  // of cutting its first syllable after a bound preposition.
  return journalTitle(value, { hyphenate: true }).replaceAll("\u00a0", '\u00a0<wbr class="page-intro__word-break">');
}

// Editorial matches to current catalog positions; historical post prices are
// never used as selling prices. Stories without an exact match stay editorial.
function renderHeroJournalProduct(entry, index) {
  if (!entry.heroOrderName) return "";

  const productId = heroJournalProductId(entry);
  const orderName = entry.heroOrderName;
  const product = catalog.flatMap(category => category.items).find(item => item.id === productId);
  if (!product) {
    if (inventory.some(category => category.items.some(item => item.id === productId && item.price === null))) return "";
    throw new Error(`Missing hero journal product: ${productId}`);
  }
  const links = orderLinks(product);
  const panelId = `hero-journal-order-${entry.id}`;
  const price = escape(catalogPrice(product.price));
  const orderLabel = text(`Заказать по ${catalogPrice(product.price)}`);
  const orderMarkup = orderLabel.replace(price, `<span class="hero-journal-product__amount">${price}${harpoon}</span>`);
  return `          <div class="hero-journal-products">
            <div class="hero-journal-product" data-hero-journal-product="${entry.id}" data-journal-id="${entry.id}"${index ? ' hidden inert aria-hidden="true"' : ""}>
              <button class="source-hero__journal-link hero-journal-product__toggle" type="button" popovertarget="${panelId}" aria-label="${text(`Заказать по ${catalogPrice(product.price)}. ${product.name}`)}" aria-expanded="false"><span class="control-label">${orderMarkup}</span></button>
              <div class="hero-journal-product__choices" id="${panelId}" popover="auto" role="group" aria-label="${text(`Заказать ${orderName}`)}">
                <a class="source-button source-button--primary" href="${escape(links.telegram)}" data-hero-order-telegram><span class="source-button__label">В Телеграме</span></a>
                <a class="source-button source-button--primary" href="${escape(links.whatsapp)}" data-hero-order-whatsapp><span class="source-button__label">В WhatsApp</span></a>
                <a class="hero-journal-product__catalog" href="${escape(productHref(product, "", "hero-journal"))}">${text(`${product.name} в каталоге`)}</a>
                <label class="hero-journal-product__draft" hidden><span>Текст для сообщения</span><textarea readonly rows="6"></textarea></label>
                <p class="hero-journal-product__status" role="status"></p>
              </div>
            </div>
          </div>`;
}

export function renderJournal(list, view) {
  return list.map((entry, index) => {
    const { id, title } = entry;
    if (view === "hero") return `            <div class="source-hero__journal-slide">
              <a class="source-hero__proof source-hero__journal-card" href="journal/${id}/" aria-label="Перейти к&nbsp;записи в&nbsp;журнале: ${title}"${index ? ' aria-hidden="true" tabindex="-1"' : ""} data-hero-journal-card data-entry-id="${id}" data-stack-position="${index}">
                <figure>
                  ${image(entry, "", "(max-width: 61.1875rem) 1px, (max-width: 100rem) 30vw, 480px", index > 0, true, { journalStack: true })}
                  <figcaption><span class="source-hero__proof-meta">Судовой журнал, <time datetime="${entry.date}">${date(entry, false)}</time></span><strong>${journalTitle(title)}</strong></figcaption>
                </figure>
              </a>
${renderHeroJournalProduct(entry, index)}
            </div>`;
    if (view === "preview") return `            <a class="journal-preview__entry" href="journal/${id}/" aria-labelledby="journal-preview-${id}" style="--photo-ratio: ${journalPhotoRatio(entry).toFixed(5)}">
              <div class="journal-preview__media">
                ${image(entry, "", "(max-width: 22rem) calc(100vw - 36px), (max-width: 61.1875rem) min(32vw, 224px), min(43vw, 40rem)")}
              </div>
              <div class="journal-preview__copy">
                <time datetime="${entry.date}">${date(entry)}</time>
                <h3 id="journal-preview-${id}">${journalTitle(title)}</h3>
                <span class="journal-preview__link">Читать запись</span>
              </div>
            </a>`;
    if (view === "search") {
      const root = "../";
      return `            <article class="journal-index-entry" id="journal-entry-${id}" tabindex="-1" data-journal-result data-journal-products="${journalProducts(entry).map(({ product }) => product.id).join(" ")}" data-search-text="${text(`${entry.title} ${entry.product}`)}" hidden>
              <a class="journal-index-entry__link" href="../journal/${id}/" aria-labelledby="entry-title-${id}">
                ${image(entry, root, "(max-width: 61.1875rem) min(26vw, 192px), 192px")}
                <div>
                  <time datetime="${entry.date}">${date(entry)}</time>
                  <h3 id="entry-title-${id}">${journalTitle(title)}</h3>
                  <span class="journal-index-entry__read">Читать запись</span>
                </div>
              </a>
            </article>`;
    }
    if (view !== "article") throw new Error(`Unknown journal view: ${view}`);
    const source = entry.source?.url ?? `https://t.me/kapitanseledkin/${id}`;
    const recipe = recipeForEntry(id);
    const byline = recipe ? `${recipe.kind === "recipe" ? "Рецепт" : "Совет"} · Олег Гугунава` : "Судовой журнал Олега Гугунавы";
    const inquiry = entry.editorialOnly ? `Здравствуйте! Пишу по поводу записи Олега: ${source}`
      : `Здравствуйте! Подскажите, пожалуйста, есть ли в наличии:\n${entry.product}\n${recipe ? "Из материала Олега" : "Увидел(а) в Судовом журнале"}: ${source}`;
    const telegram = !entry.source || entry.source.name === "Телеграм";
    const archiveNote = entry.source?.excerpt
      ? `<p class="recipe-archive-note">Рецепт из авторской публикации Олега. <a href="${escape(source)}">Полный текст в ${text(entry.source.name)}</a>.</p>`
      : recipe ? `<p class="recipe-archive-note">Цены и условия в авторском тексте относятся к дате публикации. Действующие цены — <a href="../../catalog/">в каталоге</a>.</p>` : "";
    const actions = `<div class="ship-log-entry__actions">
      <a class="source-button source-button--telegram" href="https://t.me/+79166751452?text=${encodeURIComponent(plain(inquiry))}"><span class="source-button__label">${entry.editorialOnly ? "Написать Олегу в Телеграме" : `Спросить о наличии<span class="visually-hidden"> в Телеграме: ${text(entry.product)}</span>`}</span></a>
    </div>`;
    const reading = (body, { first = true, last = true, heading = "" } = {}) => `<div class="ship-log-entry__content">
      ${first && entry.imageCaption ? `<p class="source-caption">${text(entry.imageCaption)}</p>` : ""}${heading}${first ? archiveNote : ""}
      <div class="ship-log-entry__body">${body}</div>
      ${last ? renderCurrentCatalogContext(entry) + actions + (recipe ? "" : renderJournalReading(entry)) : ""}
    </div>`;
    const body = journalBody(entry);
    let story;
    if (recipe?.scenes) {
      const paragraphs = body.match(/<p\b[^>]*>[\s\S]*?<\/p>/g) ?? [];
      if (body.replace(/<p\b[^>]*>[\s\S]*?<\/p>/g, "").trim()
        || recipe.scenes.reduce((sum, scene) => sum + scene.paragraphs, 0) !== paragraphs.length) {
        throw new Error(`Story scenes must retain the full author text: ${id}`);
      }
      let cursor = 0;
      story = recipe.scenes.map((scene, index) => {
        const shot = scene.image ? scene : entry;
        const sectionBody = paragraphs.slice(cursor, cursor += scene.paragraphs).join("\n");
        return `<section class="journal-story__scene" aria-labelledby="story-${id}-scene-${index}">
          <figure>${image(shot, "../../", "(max-width: 61.1875rem) calc(100vw - 36px), 42vw", false, index === 0)}${scene.caption ? `<figcaption>${text(scene.caption)}</figcaption>` : ""}</figure>
          ${reading(sectionBody, { first: index === 0, last: index === recipe.scenes.length - 1,
            heading: `<h2 class="journal-story__scene-title" id="story-${id}-scene-${index}">${text(scene.title)}</h2>` })}
        </section>`;
      }).join("\n");
    } else {
      story = `${image(entry, "../../", "(max-width: 61.1875rem) calc(100vw - 36px), 42vw", false, true)}
        ${reading(body)}`;
    }
    return `            <article class="ship-log-entry journal-story${recipe?.scenes ? " journal-story--scenes" : ""}" data-journal-id="${id}" id="journal-entry-${id}" tabindex="-1">
              <header class="journal-story__header page-intro">
                <p class="page-intro__eyebrow">${byline}</p>
                <h1 class="page-intro__title">${pageTitle(title)}</h1>
                <p class="ship-log-entry__meta"><time datetime="${entry.date}">${date(entry)}</time> <a class="ship-log-entry__source" href="${escape(source)}">${telegram ? '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><use href="../../assets/social-icons.svg#telegram"></use></svg>' : ""}<span>${telegram ? "Из телеграм-канала" : `Из ${text(entry.source.name)}`}</span></a></p>
              </header>
              ${story}
            </article>`;
  }).join("\n");
}

// Keep the chosen photograph and its original proportions at every size.
// Work from the oldest end so a new post only regroups the start of the album.
function albumRows(entries) {
  const photos = entries.map(entry => ({ entry, ratio: journalPhotoRatio(entry), length: plain(entry.title).length }));
  // Give quotations and long captions their own line on small screens.
  const needsRoom = photo => photo.entry.albumQuote || photo.length >= 54;
  for (let i = photos.length - 1; i >= 0;) {
    const current = photos[i], previous = photos[i - 1];
    current.wide = !previous || i === photos.length - 1 || needsRoom(current) || needsRoom(previous)
      || (Math.abs(current.ratio - previous.ratio) > .52 && current.length > 35 && previous.length > 35);
    i -= current.wide ? 1 : 2;
  }

  const rows = [];
  while (photos.length) {
    // Occasional pairs punctuate the triples. Split a final four into two pairs.
    const count = photos.length === 4 || (photos.length > 4 && [6, 8].includes(rows.length % 11)) ? 2 : 3;
    rows.unshift(photos.splice(-count));
  }
  return rows;
}

function albumQuote(entry) {
  if (!entry.albumQuote) return "";
  // Only an explicitly selected opening paragraph, preserving Oleg's line breaks.
  const opening = journalBody(entry).trim().match(/^<p>((?:[^<]|<br\s*\/?>)+)<\/p>/)?.[1];
  if (entry.albumQuote !== "opening" || !opening) throw new Error(`Review the album quotation for ${entry.id}`);
  const quote = opening.replace(/<br\s*\/?>\s*/g, "<br>").trim();
  return `<blockquote class="album-quote" cite="${entry.id}/">«${quote.replace(/\.$/, "")}»${quote.endsWith(".") ? "." : ""}</blockquote>`;
}

function atlasCard(entry, { index, sizes, month, photo }) {
  const id = entry.id;
  const heading = photo ? "h3" : "h2";
  const cardClass = photo ? `album-photo${photo.wide ? " album-photo--wide" : ""}` : `atlas-record atlas-record--${index + 1}`;
  const quote = photo ? albumQuote(entry) : "";
  return `            <article class="journal-index-entry ${cardClass}" id="journal-entry-${id}" tabindex="-1"${photo ? ` style="--photo-ratio: ${photo.ratio.toFixed(5)}"` : ""}>
              <a class="journal-index-entry__link"${month ? ` id="m-${month}"` : ""} href="${id}/" aria-labelledby="entry-title-${id}" aria-describedby="entry-date-${id}">
                <figure>
                  ${image(entry, "../", sizes, false, index === 0)}
                  <figcaption>
                    <time id="entry-date-${id}" datetime="${entry.date}">${date(entry)}</time>
                    <${heading} id="entry-title-${id}">${journalTitle(entry.title)}</${heading}>${quote ? `\n                    ${quote}` : ""}
                    <span class="atlas-record__read">Читать запись${harpoon}</span>
                  </figcaption>
                </figure>
              </a>
            </article>`;
}

function renderAlbumRow(row, monthFor) {
  const ratio = row.reduce((sum, photo) => sum + photo.ratio, 0);
  const slots = row.map(photo => `minmax(0, ${photo.ratio.toFixed(5)}fr)`).join(" ");
  const limit = Math.min(84, Math.max(43, ratio * (row.length === 2 ? 34 : 31) + 2.5 * (row.length - 1)));
  const cards = row.map(photo => {
    const portion = photo.ratio / ratio;
    const sizes = `(max-width: 22.7rem) 100vw, (max-width: 52rem) ${photo.wide ? "100vw" : "48vw"}, min(${Math.ceil(94 * portion)}vw, ${Math.ceil(limit * portion)}rem)`;
    return atlasCard(photo.entry, { photo, sizes, month: monthFor.get(photo.entry) });
  });
  return `            <div class="album-row${row.length === 2 ? " album-row--pair" : ""}" style="--album-columns: ${slots}; --album-width: ${limit.toFixed(1)}rem">
${cards.join("\n")}
            </div>`;
}

export function renderJournalAtlas(list) {
  const recent = list.slice(0, 5);
  const earlier = list.slice(recent.length);
  const monthFor = new Map();
  const years = new Set(list.map(entry => entry.date.slice(0, 4)));
  const monthName = new Intl.DateTimeFormat("ru-RU", { month: "long", timeZone: "UTC" });
  const months = list.flatMap((entry, index) => {
    const month = entry.date.slice(0, 7);
    if (index && list[index - 1].date.startsWith(month)) return [];
    monthFor.set(entry, month);
    const name = monthName.format(new Date(`${month}-01T12:00:00Z`));
    const year = years.size > 1 ? ` ${month.slice(0, 4)}` : "";
    return [`<a href="#m-${month}">${name[0].toUpperCase()}${name.slice(1)}${year}</a>`];
  });
  const sizes = ["(max-width: 34rem) calc(100vw - 36px), (max-width: 52rem) 62vw, 55vw",
    "(max-width: 34rem) calc(100vw - 36px), (max-width: 52rem) 62vw, 31vw",
    "(max-width: 34rem) calc(100vw - 36px), (max-width: 52rem) 70vw, 31vw",
    "(max-width: 34rem) calc(100vw - 36px), (max-width: 52rem) 70vw, 40vw",
    "(max-width: 34rem) calc(100vw - 36px), (max-width: 52rem) calc(100vw - 36px), 62vw"];
  return `          <header class="journal-atlas__header">
            <div>
              <p class="page-intro__eyebrow">Записи Олега Гугунавы</p>
              <h1 class="page-intro__title" id="journal-title">Су­до­вой <em>жур­нал</em></h1>
            </div>
            <div class="journal-atlas__introduction">
              <p>${text("Пять последних записей. Рыба, детали, жизнь лавки — в авторском кадре.")}</p>
              ${earlier.length ? `<a class="editorial-link" href="#journal-earlier"><span>Ранее в журнале</span>${harpoon}</a>` : ""}
              ${months.length > 1 ? `<nav class="journal-atlas__months" aria-label="Записи по месяцам">${months.join("")}</nav>` : ""}
            </div>
          </header>
          <div class="journal-atlas__grid">
${recent.map((entry, index) => atlasCard(entry, { index, sizes: sizes[index], month: monthFor.get(entry) })).join("\n")}
          </div>
${earlier.length ? `          <section class="journal-atlas__earlier" id="journal-earlier" aria-labelledby="journal-earlier-title" tabindex="-1">
            <h2 class="visually-hidden" id="journal-earlier-title">Ранее в журнале</h2>
            <div class="journal-album">
${albumRows(earlier).map(row => renderAlbumRow(row, monthFor)).join("\n")}
            </div>
          </section>` : ""}
          <nav class="journal-atlas__source" aria-label="Журнал на сайте и в соцсетях">
            <p>${text("Поставки, рецепты и жизнь лавки — от самого капитана. Свежие записи — в телеграм-канале, ранние — на странице лавки в Facebook.")}</p>
            ${earlier.length ? `<a class="editorial-link" href="#journal"><span>${text("К свежим записям")}</span>${harpoon}</a>` : ""}
            <a class="editorial-link" href="https://t.me/kapitanseledkin"><span>${text("Читать весь журнал в Телеграме")}</span>${harpoon}</a>
            <a class="editorial-link" href="https://www.facebook.com/kapitanseledkin"><span>${text("Ранние записи в Facebook")}</span>${harpoon}</a>
          </nav>`;
}

export function renderJournalPage(entry) {
  const recipe = recipeForEntry(entry.id);
  const section = recipe ? "recipes" : "journal";
  const sequence = recipe ? recipes.map(recipeEntry) : journalEntries;
  const url = `https://ks.fish/${editorialPath(entry.id)}`;
  const native = media.filter(item => item.source === entry.image).sort((a, b) => b.width - a.width)[0];
  const index = sequence.findIndex(item => item.id === entry.id);
  const harpoon = `<svg viewBox="0 0 32 18" aria-hidden="true" focusable="false"><path d="M23 9H8.5C4.6 9 2.5 10.8 2.5 13.2c0 2.1 1.7 3.4 3.7 2.6" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="1.5" /><path d="M19.5 3 30 9l-10.5 6 3.1-6-3.1-6Z" fill="currentColor" /></svg>`;
  const neighbors = [sequence[index + 1], sequence[index - 1]].filter(Boolean).map(item => {
    const previous = sequence.indexOf(item) > index;
    const label = previous ? `${harpoon}${recipe ? "Предыдущий материал" : "Предыдущая запись"}` : `${recipe ? "Следующий материал" : "Следующая запись"}${harpoon}`;
    return `<a href="../${item.id}/" rel="${previous ? "prev" : "next"}"><span class="journal-story__direction">${label}</span><span class="journal-story__neighbor-title">${item.title}</span></a>`;
  }).join("\n");
  return template("journal-page", {
    theme: renderTheme(section), analytics: renderAnalytics("../../"), menu: renderMenu(section, "../../"), footer: renderFooter(section, "../../"),
    article: renderJournal([entry], "article") + renderEditorialContext(entry), neighbors,
    sectionLabel: recipe ? "Рецепты и советы" : "Судовой журнал",
    backLabel: recipe ? "Все рецепты и советы" : "Все записи журнала",
    neighborsLabel: recipe ? "Другие рецепты и советы" : "Другие записи журнала",
    skipLabel: recipe ? (recipe.kind === "recipe" ? "Перейти к рецепту" : "Перейти к совету") : "Перейти к записи",
    url, title: text(entry.title), description: text(`${plain(entry.title).replace(/[.!?]+$/u, "")}. ${recipe ? (recipe.kind === "recipe" ? "Рецепт" : "Совет") : "Запись"} Олега Гугунавы от ${date(entry)}. Рыбная лавка капитана Селедкина.`),
    shareImage: `https://ks.fish/assets/${entry.image}`, alt: text(entry.alt),
    imageWidth: native.width, imageHeight: native.height, published: entry.date,
  }).replace(/[ \t]+$/gm, "") + "\n";
}

const harpoon = `<svg viewBox="0 0 32 18" aria-hidden="true" focusable="false"><path d="M23 9H8.5C4.6 9 2.5 10.8 2.5 13.2c0 2.1 1.7 3.4 3.7 2.6" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="1.5" /><path d="M19.5 3 30 9l-10.5 6 3.1-6-3.1-6Z" fill="currentColor" /></svg>`;
const recipeEntry = recipe => {
  const entry = entries.find(item => item.id === recipe.id);
  if (!entry) throw new Error(`Missing recipe story: ${recipe.id}`);
  return entry;
};

function currentProduct(selection, root, heading = "h3", includeRecipe = true) {
  const { category, product } = resolveProduct(selection);
  if (product.price === null) return "";
  const related = includeRecipe ? productRecipeLinks(category, product).find(recipe => recipe.kind === "recipe") : null;
  return `<article class="meal-product">
      <${heading}><a href="${escape(productCatalogHref(selection, root))}">${text(product.name)}</a></${heading}>
      <p>${text(productDescription(product) || category.label)}</p>
      <strong>${escape(catalogPrice(product.price))}</strong>
      ${related ? `<a class="editorial-link" href="${root}recipes/${related.id}/">${text(related.title)}${harpoon}</a>` : ""}
    </article>`;
}

function currentCatalogContext(products, label, headingId) {
  products = currentSelections(products);
  if (!products.length) return "";
  return `<section class="recipe-current" aria-labelledby="${headingId}">
    <h2 id="${headingId}">${label}</h2>
    <div class="meal-products">${products.map(selection => currentProduct(selection, "../../", "h3", false)).join("\n")}</div>
  </section>`;
}

// Both directions use the same product identity, including the package.
function journalProducts(entry) {
  const source = entry.source?.url ?? `https://t.me/kapitanseledkin/${entry.id}`;
  const primaryId = heroJournalProductId(entry);
  return catalog.flatMap(category => category.items
    .filter(product => entry.catalogProductIds?.includes(product.id) || product.source === source)
    .map(product => ({ category, product })))
    .sort((a, b) => Number(b.product.id === primaryId) - Number(a.product.id === primaryId));
}

function renderJournalReading(entry) {
  const subject = journalProducts(entry).find(({ product }) => product.id === heroJournalProductId(entry));
  if (!subject) return "";
  const links = productRecipeLinks(subject.category, subject.product);
  if (!links.length) return "";
  const label = links.length > 1 ? "Рецепты и советы Олега" : links[0].kind === "recipe" ? "Рецепт Олега" : "Совет Олега";
  return `
    <aside class="journal-reading" aria-labelledby="journal-reading-title">
      <h2 id="journal-reading-title">${text(label)}</h2>
      ${links.map(item => `<a class="editorial-link" href="../../${editorialPath(item.id)}">${text(item.title)}${harpoon}</a>`).join("\n      ")}
    </aside>`;
}

function renderCurrentCatalogContext(entry) {
  const recipe = recipes.find(item => item.id === entry.id);
  if (!recipe) {
    const products = journalProducts(entry)
      .map(({ category, product }) => ({ category: category.slug, name: product.name, description: product.description }));
    return currentCatalogContext(products, "Из этой записи", "journal-current-title");
  }
  return currentCatalogContext(recipe.products,
    recipe.kind === "recipe" ? "Для этого рецепта" : "В рассказе Олега", "recipe-current-title");
}

function renderEditorialContext(entry) {
  const recipe = recipeForEntry(entry.id);
  if (!recipe) return "";
  const sequence = recipe.sequence?.map(shot => `<figure class="recipe-sequence">
    ${image(shot, "../../", "(max-width: 61.1875rem) calc(100vw - 36px), 640px")}
    <figcaption>${text(shot.caption)}</figcaption>
  </figure>`).join("\n") ?? "";
  return `\n${sequence}${recipe.videoSource ? `<p class="recipe-video-source"><a class="editorial-link" href="${recipe.videoSource}">Смотреть авторское видео в Телеграме${harpoon}</a></p>` : ""}`;
}

function recipeEditorialItem(recipe) {
  recipe = { ...recipe, products: currentSelections(recipe.products) };
  const item = recipeContent.editorial.find(item => item.id === recipe.id) ?? {};
  const entry = recipeEntry(recipe);
  const excerpt = recipe.excerpt ?? [item.excerpt];
  const normalized = value => plain(value).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  for (const quote of [item.pull, ...excerpt].filter(Boolean)) {
    if (!normalized(entry.body).includes(normalized(quote))) throw new Error(`Editorial quote differs from Oleg's source: ${recipe.id}`);
  }
  if (!excerpt.length || excerpt.some(paragraph => !paragraph)) throw new Error(`Missing recipe excerpt: ${recipe.id}`);
  return { ...item, id: recipe.id, recipe, entry, excerpt, products: recipe.products.map(selection => resolveProduct(selection).product) };
}

function recipeFeature(root, heading = "h3") {
  const { recipe, entry, excerpt, products } = recipeEditorialItem(recipes[0]);
  return `<article class="recipe-feature" aria-labelledby="recipe-feature-title">
    <a class="recipe-feature__photo" href="${root}recipes/${entry.id}/" aria-label="${recipe.kind === "advice" ? "Совет" : "Рецепт"}: ${text(recipe.title)}">${image(entry, root, "(max-width: 61.1875rem) calc(100vw - 36px), 520px")}</a>
    <div class="recipe-feature__copy">
      <p class="recipe-meta"><time datetime="${entry.date}">${date(entry)}</time></p>
      <${heading} id="recipe-feature-title">${text(recipe.title)}</${heading}>
      <blockquote>${excerpt.map(paragraph => `<p>${text(paragraph)}</p>`).join("")}</blockquote>
      <a class="editorial-link" href="${root}recipes/${entry.id}/">${recipe.kind === "advice" ? "Читать совет" : "Приготовить по рецепту"}${harpoon}</a>
      ${recipe.products.map((selection, index) => `<a class="editorial-link recipe-feature__catalog" href="${escape(productCatalogHref(selection, root))}">${text(products[index].name)} в каталоге${harpoon}</a>`).join("")}
    </div>
  </article>`;
}

function recipeTitle(title) {
  return journalTitle(title);
}

export function renderRecipeHome() {
  return `<header class="watch-catch__header">
    <h2 id="watch-catch-title">Рецепты и советы Олега</h2>
    <a class="editorial-link" href="recipes/">Все рецепты и советы${harpoon}</a>
  </header>
  ${recipeFeature("")}
  <ul class="watch-catch__list">${recipes.slice(1, 4).map(recipe => {
    const { id } = recipe;
    const entry = recipeEntry(recipe);
    const title = recipeTitle(recipe.title).replace(/^Командир(?=\s)/u, "Коман\u00adдир");
    return `<li class="watch-catch__item"><a href="recipes/${id}/" aria-label="${text(recipe.title)}"><span class="watch-catch__photo">${image(entry, "", "(max-width: 1257px) 88px, (max-width: 1714px) 7vw, 120px")}</span><span class="watch-catch__caption"><span class="watch-catch__name">${title}</span>${harpoon}</span></a></li>`;
  }).join("\n")}</ul>
  <p class="watch-catch__all"><a class="editorial-link" href="recipes/">Все рецепты и советы${harpoon}</a></p>`;
}

function renderRecipeEditorial(root) {
  const selected = recipeOpening.map(recipeEditorialItem);
  const kind = item => item.recipe.kind === "advice" ? "совет" : "рецепт";
  const meta = item => `<p class="recipe-meta">${item.recipe.kind === "advice" ? "Совет" : "Рецепт"} Олега · <time datetime="${item.entry.date}">${date(item.entry)}</time></p>`;
  const title = item => `<h2 id="recipe-editorial-${item.id}"><a href="${root}recipes/${item.id}/">${item.noun && item.ending ? `${text(item.noun)} <em>${text(item.ending)}</em>` : text(item.recipe.title)}</a></h2>`;
  const photoLink = (item, photo) => `<a class="recipe-editorial-photo-link" href="${root}recipes/${item.id}/" aria-label="Читать ${kind(item)}: ${text(item.recipe.title)}">${photo}</a>`;
  const actions = item => `<div class="recipe-editorial-actions"><a class="editorial-link" href="${root}recipes/${item.id}/" aria-label="Читать ${kind(item)}: ${text(item.recipe.title)}">Читать ${kind(item)}${harpoon}</a></div>`;
  const product = item => item.products.map((product, index) => `<div class="recipe-editorial-product"><p class="recipe-editorial-product__label">${item.recipe.kind === "advice" ? "В совете Олега" : "Для этого рецепта"}</p><div class="recipe-editorial-product__head"><a class="recipe-record-product recipe-editorial-product__link" data-recipe-id="${item.id}" href="${escape(productCatalogHref(item.recipe.products[index], root))}"><span class="recipe-record-product__label recipe-editorial-product__name"><span class="recipe-record-product__name">${text(product.name)}</span></span><span class="recipe-record-product__price"><strong>${escape(catalogPrice(product.price)).replace("/", "<wbr>/")}</strong>${harpoon}</span></a></div>${product.description ? `<p class="recipe-editorial-product__origin">${text(product.description)}</p>` : ""}</div>`).join("");
  const pull = item => item.pull ? `<blockquote class="recipe-editorial-pull"><p>«${text(item.pull)}»</p></blockquote>` : "";
  const excerpt = item => item.excerpt.map(paragraph => `<p>${text(paragraph)}</p>`).join("");
  const [lead, ...pair] = selected;
  return `<div class="recipe-editorial-opening">
    <article class="recipe-feature recipe-editorial-lead" data-recipe-feature="${lead.id}" data-ingredient-group="${lead.recipe.ingredient}" aria-labelledby="recipe-editorial-${lead.id}">
      <div class="recipe-editorial-lead__heading">${meta(lead)}${title(lead)}${pull(lead)}</div>
      <figure class="recipe-feature__photo recipe-editorial-lead__photo">${photoLink(lead, image(lead.entry, root, "(max-width: 46rem) calc(100vw - 36px), 58vw", false, true))}<figcaption>Фотография Олега к ${lead.recipe.kind === "advice" ? "совету" : "рецепту"}</figcaption></figure>
      <div class="recipe-editorial-lead__note">${excerpt(lead)}${product(lead)}${actions(lead)}</div>
    </article>
    <div class="recipe-editorial-pair">${pair.map(item => `<article class="recipe-editorial-story" data-recipe-feature="${item.id}" data-ingredient-group="${item.recipe.ingredient}" aria-labelledby="recipe-editorial-${item.id}">
      <figure>${photoLink(item, image(item.entry, root, "(max-width: 46rem) calc(100vw - 36px), 46vw"))}</figure>
      <div class="recipe-editorial-story__copy">${meta(item)}${title(item)}${pull(item)}${excerpt(item)}${product(item)}${actions(item)}</div>
    </article>`).join("\n")}</div>
  </div>`;
}

export function renderRecipesPage() {
  const featuredIds = new Set(recipeOpening.map(item => item.id));
  const chooser = `<section class="recipe-chooser" aria-labelledby="recipe-chooser-title" data-recipe-chooser hidden>
    <h2 id="recipe-chooser-title">Из чего готовим?</h2>
    <div class="recipe-ingredients" role="group" aria-label="Выбрать продукт">${recipeIngredients.map(([slug, label]) => `<button type="button" data-ingredient="${slug}" aria-pressed="${slug === "all"}"><span class="control-label">${label}</span><span>${slug === "all" ? recipes.length : recipes.filter(recipe => recipe.ingredient === slug).length}</span></button>`).join("")}</div>
    <p class="recipe-filter-status" role="status" aria-live="polite" data-recipe-filter-status>${countNoun(recipes.filter(recipe => recipe.kind === "recipe").length, ["рецепт", "рецепта", "рецептов"])} и ${countNoun(recipes.filter(recipe => recipe.kind === "advice").length, ["совет", "совета", "советов"])}</p>
  </section>`;

  const groups = `<section class="recipe-directory recipe-directory--editorial" aria-label="Авторские развороты" data-recipe-opening>
    ${renderRecipeEditorial("../")}
  </section>
  <section class="recipe-record-directory" id="recipes" aria-labelledby="recipes-title">
    <header class="recipe-record-heading"><h2 id="recipes-title" data-recipe-directory-title>Рецепты и советы</h2></header>
    <div class="recipe-records">${recipes.map(recipe => {
      const entry = recipeEntry(recipe);
      const normalized = value => plain(value).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
      const editorialExcerpt = recipeContent.editorial.find(item => item.id === recipe.id)?.excerpt;
      const excerpt = recipe.excerpt ?? (editorialExcerpt ? [editorialExcerpt] : []);
      if (!featuredIds.has(recipe.id) && !excerpt.length) throw new Error(`Missing recipe excerpt: ${recipe.id}`);
      for (const paragraph of excerpt) {
        if (!normalized(entry.body).includes(normalized(paragraph))) throw new Error(`Recipe excerpt differs from Oleg's source: ${recipe.id}`);
      }
      const buying = currentSelections(recipe.products).map(selection => {
        const { product } = resolveProduct(selection);
        return `<a class="recipe-record-product" data-recipe-id="${recipe.id}" href="${escape(productCatalogHref(selection, "../"))}"><span class="recipe-record-product__label"><span class="recipe-record-product__name">${text(product.name)}</span></span><span class="recipe-record-product__price">${escape(catalogPrice(product.price)).replace("/", "<wbr>/")}${harpoon}</span></a>`;
      }).join("");
      return `<article class="recipe-record"${recipe.id === 453 ? ' id="advice"' : ""} data-recipe-material="${recipe.id}" data-ingredient-group="${recipe.ingredient}" data-kind="${recipe.kind}"${featuredIds.has(recipe.id) ? ' data-featured hidden' : ""} aria-labelledby="recipe-title-${recipe.id}">
        <a class="recipe-record-photo" href="${recipe.id}/" aria-label="${recipe.kind === "advice" ? "Читать совет" : "Читать рецепт"}: ${text(recipe.title)}">${image(entry, "../", "(max-width: 46rem) calc(100vw - 36px), (max-width: 1440px) 42vw, 580px")}</a>
        <div class="recipe-record-copy"><p class="recipe-record-meta">${recipe.kind === "advice" ? "Совет" : "Рецепт"} Олега · <time datetime="${entry.date}">${date(entry)}</time></p>
        <a class="recipe-record-story" href="${recipe.id}/" aria-labelledby="recipe-title-${recipe.id}"><h3 id="recipe-title-${recipe.id}">${recipeTitle(recipe.title)}</h3></a>
        <div class="recipe-record-excerpt">${excerpt.map(paragraph => `<p>${text(paragraph)}</p>`).join("")}</div>
        <a class="editorial-link recipe-record-read" href="${recipe.id}/">${recipe.kind === "advice" ? "Читать совет" : "Читать рецепт"}${harpoon}</a>
        ${buying ? `<div class="recipe-record-products">${buying}</div>` : ""}</div>
      </article>`;
    }).join("\n")}</div>
  </section>`;
  const collections = `<section class="meal-collections" id="meals" aria-labelledby="meals-title">
    <header class="recipe-section-heading"><h2 id="meals-title">Что купить к ужину</h2><p>Выбор из каталога</p></header>
    ${recipeContent.collections.map(collection => `<section class="meal-collection" id="${collection.slug}" aria-labelledby="meal-${collection.slug}">
      <header><h3 id="meal-${collection.slug}">${text(collection.title)}</h3><p>${text(collection.description)}</p></header>
      <div class="meal-products">${collection.products.map(selection => currentProduct(selection, "../", "h4")).join("\n")}</div>
    </section>`).join("\n")}
    <a class="editorial-link" href="../catalog/">Открыть весь каталог${harpoon}</a>
  </section>`;
  return template("recipes-page", {
    theme: renderTheme("recipes"), analytics: renderAnalytics("../"), menu: renderMenu("recipes", "../"), footer: renderFooter("recipes", "../"),
    chooser, groups, collections, aboutPreview: renderAboutPreview("../", false),
    recipeJump: [["recipes-title", "Ещё рецепты и советы"], ["meals", "Что купить к ужину"]]
      .map(([id, label]) => `<a href="#${id}">${label}${harpoon}</a>`).join(""),
  }).replace(/[ \t]+$/gm, "") + "\n";
}

export function renderAssortmentMedia() {
  const shots = [
    { category: "caviar", ...entries.find(entry => entry.id === 681), caption: "Икра дикого кижуча" },
    { category: "seafood", ...recipeEntry(recipes.find(r => r.id === 412)), caption: "Северные креветки" },
    { category: "chilled-fish", ...entries.find(entry => entry.id === 699), caption: "Охлаждённая форель из Карелии" },
    // Oleg's frozen catch after defrosting: https://t.me/kapitanseledkin/679.
    { category: "frozen-fish", image: "journal-679.jpg", alt: "Мурманская пятнистая камбала после размораживания на деревянной доске рядом с ножом", caption: "Мурманская пятнистая камбала" },
    { category: "fillet", image: "gallery-small-1.jpg", alt: "Коробка филе трески судовой заморозки", caption: "Филе трески судовой заморозки" },
    { category: "steaks", ...entries.find(entry => entry.id === 693), caption: "Стейки лосося" },
    { category: "prepared-fish", ...entries.find(entry => entry.id === 695), caption: "Форель холодного копчения" },
    { category: "canned", ...entries.find(entry => entry.id === 687), caption: "Уха в банках" },
    // Full author photograph: https://www.facebook.com/photo/?fbid=6102000469850617&set=a.2062052130512158.
    { category: "grocery", image: "assortment-sesame-oil-2023.jpg", alt: "Бутылочка корейского кунжутного масла на столе в лавке", caption: "Корейское кунжутное масло" },
    { category: "shop", image: "delivery-basket.jpg", alt: "Рыба, икра, консервы и соусы лавки в плетёной корзине", caption: "Корзина с продуктами лавки" },
  ];
  return shots.map((shot, index) => `<figure class="assortment-overview__media" data-assortment-photo="${shot.category}"${index ? " hidden" : ""}>
    ${image(shot, "", "(max-width: 61.1875rem) calc(100vw - 36px), 520px", index > 0)}
    <figcaption>${text(shot.caption)}</figcaption>
  </figure>`).join("\n");
}

export function renderAssortmentDirectory() {
  return catalog.filter(category => category.showOnHome !== false).map(category => `                <li>
                  <a class="assortment-directory__link" href="catalog/#category-${category.slug}">
                    <span class="assortment-directory__label">${text(category.label)}</span>
                    <span class="assortment-directory__meta">${positionCount(groupCatalogProducts(category.items).length)}<svg class="harpoon-mark" viewBox="0 0 32 18" aria-hidden="true" focusable="false"><use href="#icon-harpoon" /></svg></span>
                  </a>
                </li>`).join("\n");
}

function radioEpisode(audio) {
  const offset = audio.startAt ?? 0;
  const duration = (audio.endAt ?? audio.durationSeconds) - offset;
  const stationName = `${offset ? "Фрагмент программы" : "Программа"} «${audio.program}»`;
  const alternate = audio.site === "SoundCloud" ? ` data-alternate="${escape(audio.url)}"` : "";
  const topics = audio.chapters.map(chapter => {
    const start = chapter.start - offset;
    return `<a class="subject" id="chapter-${chapter.id}" href="${escape(radioHref(audio, chapter))}" data-start="${start}" data-end="${chapter.end - offset}"><span class="line control-label">${text(chapter.label)}</span><span class="clock control-label">${audioTime(start)}</span></a>`;
  });
  return `<li class="episode" id="audio-${audio.id}" data-duration="${duration}" data-offset="${offset}" data-profile="${audio.profile}"${alternate}>
              <div class="record">
                <h4><a class="listen" href="${escape(radioHref(audio))}">
                  <span class="round" aria-hidden="true"><svg viewBox="0 0 32 32" width="30" height="30"><path class="play" d="M10 5.8Q10 4.4 11.45 5.2L28 15.1Q29.5 16 28 16.9L11.45 26.8Q10 27.6 10 26.2Z"/><path class="pause" d="M8 6h6v20H8zM18 6h6v20h-6z"/></svg></span>
                  <span class="title control-label">${text(audio.label)}</span>
                  <span class="meta"><time datetime="${audio.recordingDate}">${date({ date: audio.recordingDate })}</time><span class="length">${audioTime(duration)}</span><span class="continue" hidden></span></span>
                </a></h4>
                <a class="station" href="${escape(audio.stationUrl ?? audio.url)}" aria-label="${escape(stationName)} на радио «Говорит Москва», ${date({ date: audio.recordingDate })}">${text(stationName)}</a>
              </div>
              <div class="topics">
                <p>${text(audio.summary)}</p>
                <div class="subjects" role="group" aria-label="Темы эфира «${escape(audio.label)}»">
                  ${topics.join("\n                  ")}
                </div>
              </div>
            </li>`;
}

export function renderAudioLibrary() {
  return `<section class="founder-source__library source-shell radio" aria-labelledby="oleg-audio-title">
            <header class="radio-header">
              <div class="head-text">
                <h3 id="oleg-audio-title" tabindex="-1">Архив радиоэфиров</h3>
                <p>Олег Гугунава о рыбе и морепродуктах на радио «Говорит Москва». Выберите эфир или сразу переходите к нужной теме.</p>
                <p class="source-caption">Цены и сведения о поставках относятся ко времени эфиров.</p>
              </div>
            </header>
            <ul class="recordings">${olegSources.audio.map(radioEpisode).join("\n            ")}</ul>
            <template id="controller">
              <div class="deck" role="group" aria-label="Управление записью">
               <div class="scrub">
                <div class="graph" aria-hidden="true"><svg class="wave" width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 600 100"><path></path></svg><div class="marks"></div><div class="needle"></div></div>
                <input class="seek" aria-label="Место в записи" type="range" min="0" value="0" step="1">
               </div>
               <div class="transport">
                <span class="now" aria-hidden="true">0:00</span>
                <span class="end" aria-hidden="true"></span>
                <div class="actions">
                 <button type="button" class="rewind" aria-label="Назад на 15 секунд" title="Назад на 15 секунд"><span class="control-label">−15 с</span></button>
                 <button type="button" class="forward" aria-label="Вперёд на 15 секунд" title="Вперёд на 15 секунд"><span class="control-label">+15 с</span></button>
                 <button type="button" class="restart"><span class="control-label">С начала</span></button>
                 <label class="rate"><span class="radio-sr">Скорость воспроизведения</span><select title="Скорость воспроизведения">${[0.75,1,1.25,1.5,2].map(v=>`<option value="${v}"${v===1?' selected':''}>${String(v).replace('.',',')}×</option>`).join('')}</select></label>
                </div>
               </div>
               <p class="notice" role="status"></p>
               <div class="failure" hidden><button type="button" class="retry"><span class="control-label">Повторить</span></button><a class="external">Открыть запись</a></div>
              </div>
             </template>
            <p class="founder-source__channels">Другие записи с Олегом — на <a href="https://www.youtube.com/channel/UCPc0ClmcBq3GXT2FAmMQy7A/videos">YouTube</a> и <a href="https://soundcloud.com/kapitanseledkin">SoundCloud</a>.</p>
          </section>`;
}
