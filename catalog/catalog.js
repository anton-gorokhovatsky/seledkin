import { matchesSearch, positionCount } from "../assets/catalog-model.js";
import { typographText } from "../assets/typography.js";
import { createSearchTracker } from "../assets/catalog-analytics.js";
import { setupOrderList } from "../assets/order-list.js";
import { setupProductTelegramOrders } from "../assets/order-message.js";
import { revealChange } from "../assets/interaction-feedback.js";

export function setupCatalog() {
  const list = document.querySelector("[data-catalog-list]");
  if (!list) return;
  const catalogPath = location.pathname;
  const search = document.querySelector("[data-catalog-search]");
  const filters = document.querySelector("[data-catalog-filters]");
  const select = document.querySelector("[data-catalog-select]");
  const selectedLabel = document.querySelector("[data-catalog-selected-label]");
  // WebKit can scroll a newly focused control between mouse press and release.
  // Preserve the pointer target while leaving native activation and keyboard focus intact.
  list.addEventListener("pointerdown", event => {
    if (event.pointerType !== "mouse" || event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    event.target.closest("summary, button, a[href]")?.focus({ preventScroll: true });
  });
  const count = document.querySelector("[data-catalog-count]");
  const reset = document.querySelector("[data-catalog-reset]");
  const controls = document.querySelector("[data-catalog-controls]");
  const closeAdvicePreview = setupAdvicePreviews();
  const empty = document.querySelector("[data-catalog-empty]");
  const emptyMessage = empty.querySelector("[data-catalog-empty-message]");
  const emptyHint = empty.querySelector("[data-catalog-empty-hint]");
  const allCategories = empty.querySelector("[data-catalog-all-categories]");
  const orderList = setupOrderList();
  setupProductTelegramOrders();
  const journal = document.querySelector("[data-catalog-journal]");
  const journalEntries = [...journal.querySelectorAll("[data-journal-result]")];
  const categories = [...list.querySelectorAll(".catalog-category")].map((section) => ({
    section,
    slug: section.dataset.category,
    count: section.querySelector(".catalog-category-count"),
    products: [...section.querySelectorAll(".catalog-product")],
    groups: [...section.querySelector(".catalog-product-grid").children].map(element => ({
      element,
      products: element.matches(".catalog-product") ? [element] : [...element.querySelectorAll(".catalog-product")],
    })),
  }));
  let activeCategory = "all";
  let query = "";
  let activeProduct = "";
  let results = { products: 0, journal: 0, totalProducts: 0 };
  const searchTracker = createSearchTracker((goal, params) => {
    document.dispatchEvent(new CustomEvent("shop:goal", { detail: { goal, params } }));
  });

  function reportSearch(trigger) {
    searchTracker.track({ query, category: activeCategory, ...results }, trigger);
  }

  function readUrl() {
    const url = new URL(location.href);
    for (const [group, id] of Object.entries(history.state?.catalogPackages ?? {})) {
      const choice = document.getElementById(`package-${id}`);
      if (choice?.closest("[data-product-family]")?.dataset.productFamily === group) choice.checked = true;
    }
    const category = url.searchParams.get("category") ?? url.hash.replace(/^#category-/, "");
    // An old shared URL still opens its original 27 products, now under
    // meaningful headings. It is no longer a category in the new directory.
    activeCategory = category === "other" || categories.some(({ slug }) => slug === category) ? category : "all";
    query = url.searchParams.get("q")?.trim() ?? "";
    activeProduct = url.searchParams.get("product") ?? (/^#(?:product|order)-/.test(url.hash) ? url.hash.replace(/^#(?:product|order)-/, "") : "");
    const categoryOfProduct = categories.find(category => category.products.some(product => product.dataset.productId === activeProduct));
    if (categoryOfProduct) {
      const choice = document.getElementById(`package-${activeProduct}`);
      if (choice) choice.checked = true;
      activeCategory = categoryOfProduct.slug;
      query = categoryOfProduct.products.find(product => product.dataset.productId === activeProduct).dataset.productName;
    } else activeProduct = "";
    search.value = query;
  }

  function packageState() {
    return { ...history.state, catalogPackages: Object.fromEntries([...list.querySelectorAll("[data-package-choice]:checked")]
      .map(choice => [choice.closest("[data-product-family]").dataset.productFamily, choice.value])) };
  }

  function writeUrl(replace = false) {
    const url = new URL(location.href);
    activeProduct = "";
    url.searchParams.delete("product");
    query.trim() ? url.searchParams.set("q", query.trim()) : url.searchParams.delete("q");
    activeCategory === "all" ? url.searchParams.delete("category") : url.searchParams.set("category", activeCategory);
    if (/^#(?:category|product|order)-/.test(url.hash)) url.hash = "";
    if (url.href !== location.href) {
      history[replace ? "replaceState" : "pushState"](packageState(), "", url);
    }
  }

  const orderingProduct = () => location.hash === `#order-${activeProduct}`;

  function render(animate = false) {
    closeAdvicePreview();
    list.classList.toggle("catalog-list--product", Boolean(activeProduct) && !orderingProduct());
    let visibleCount = 0;
    let totalProducts = 0;
    for (const category of categories) {
      let categoryCount = 0;
      for (const group of category.groups) {
        const matching = group.products.filter(product => activeProduct
          ? product.dataset.productId === activeProduct : matchesSearch(product.dataset.searchText, query));
        if (matching.length) totalProducts += 1;
        const inCategory = activeCategory === "all" || activeCategory === category.slug
          || (activeCategory === "other" && group.products.some(product => product.dataset.previousCategory === "other"));
        const visible = inCategory && matching.length > 0;
        group.element.hidden = !visible;
        for (const product of group.products) product.hidden = !visible;
        if (visible) {
          categoryCount += 1;
          const checked = group.element.querySelector("[data-package-choice]:checked");
          if (checked && !matching.some(product => product.dataset.productId === checked.value)) {
            document.getElementById(`package-${matching[0].dataset.productId}`).checked = true;
          }
        }
      }
      category.section.hidden = categoryCount === 0;
      category.count.textContent = positionCount(categoryCount);
      visibleCount += categoryCount;
    }
    let journalCount = 0;
    for (const entry of journalEntries) {
      entry.hidden = activeProduct
        ? !entry.dataset.journalProducts.split(" ").includes(activeProduct)
        : !query.trim() || !matchesSearch(entry.dataset.searchText, query);
      if (!entry.hidden) journalCount += 1;
    }
    journal.hidden = journalCount === 0;
    results = { products: visibleCount, journal: journalCount, totalProducts };
    for (const legacyControl of document.querySelectorAll('[data-legacy-category]')) legacyControl.hidden = activeCategory !== "other";
    select.value = activeCategory;
    selectedLabel.textContent = select.selectedOptions[0].textContent;
    const categoryRestricted = activeCategory !== "all";
    const noMatches = categoryRestricted
      ? `В категории «${selectedLabel.textContent}» совпадений нет`
      : "В каталоге нет совпадений";
    count.textContent = typographText(`${!visibleCount && journalCount ? "В каталоге нет совпадений" : positionCount(visibleCount)}${journalCount ? ` · Из журнала: ${journalCount}` : ""}`);
    empty.hidden = visibleCount > 0 || (journalCount > 0 && !categoryRestricted);
    emptyMessage.textContent = typographText(`${noMatches}.`);
    emptyHint.textContent = typographText(categoryRestricted
      ? "Попробуйте поиск во всех категориях или измените запрос."
      : "Попробуйте другое название или спросите у лавки.");
    allCategories.hidden = !categoryRestricted;
    orderList.setSearchState({ needsHelp: visibleCount === 0 });
    reset.hidden = activeCategory === "all" && query === "";
    reset.querySelector(".control-label").textContent = activeProduct ? "Весь каталог" : "Сбросить поиск";
    filters.querySelectorAll("button").forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.category === activeCategory));
    });
    if (animate) revealChange([list, empty.hidden ? null : empty]);
    history.replaceState(packageState(), "", location.href);
  }

  list.addEventListener("change", event => {
    const choice = event.target.closest("[data-package-choice]");
    if (!choice) return;
    closeAdvicePreview();
    const family = choice.closest("[data-product-family]");
    const selected = document.getElementById(`product-${choice.value}`);
    const expanded = [...family.querySelectorAll("details")].some(details => details.open);
    for (const details of family.querySelectorAll("details")) details.open = details.closest(".catalog-product") === selected && expanded;
    const url = new URL(location.href);
    if (activeProduct && family.querySelector(`[data-product-id="${CSS.escape(activeProduct)}"]`)) {
      activeProduct = choice.value;
      url.searchParams.set("product", activeProduct);
      if (/^#(?:product|order)-/.test(url.hash)) url.hash = url.hash.replace(/^(#(?:product|order)-).+/, `$1${activeProduct}`);
    }
    history.replaceState(packageState(), "", url);
    if (activeProduct) render();
  });

  filters.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-category]");
    if (!button) return;
    activeCategory = button.dataset.category;
    writeUrl();
    render(true);
    reportSearch("category");
  });
  search.addEventListener("input", () => {
    query = search.value;
    if (!query.trim()) searchTracker.reset();
    writeUrl(true);
    render();
  });
  search.addEventListener("blur", () => reportSearch("blur"));
  search.addEventListener("keydown", event => {
    if (event.key === "Enter") reportSearch("enter");
  });
  select.addEventListener("change", () => {
    activeCategory = select.value;
    writeUrl();
    render(true);
    reportSearch("category");
  });
  reset.addEventListener("click", () => {
    activeCategory = "all";
    query = "";
    search.value = "";
    searchTracker.reset();
    writeUrl();
    render(true);
    search.focus();
  });
  allCategories.addEventListener("click", () => {
    activeCategory = "all";
    writeUrl();
    render(true);
    reportSearch("broaden");
    search.focus();
  });
  function restore(event) {
    if (!list.isConnected || location.pathname !== catalogPath) return;
    readUrl();
    render();
    // A product URL may also point at the order list. Respect that explicit
    // destination even if a frame for the product is still queued.
    if (event?.detail?.returning || location.hash === "#order-list") return;
    const targetId = activeProduct;
    if (targetId) requestAnimationFrame(() => {
      const product = document.getElementById(`product-${targetId}`);
      if (!list.isConnected || !product || product.hidden || targetId !== activeProduct || location.hash === "#order-list") return;
      const summary = product.querySelector("summary");
      const focusTarget = product.closest("[data-product-family]") ?? product;
      const ordering = orderingProduct();
      if (ordering) summary.parentElement.open = true;
      // Fit the catalog reset above the item when possible. On short screens
      // reserve just the fixed header, without the product's extra anchor margin.
      const inset = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
      const space = innerHeight - inset;
      const card = focusTarget.getBoundingClientRect();
      const resetTop = reset.getBoundingClientRect().top;
      let top = card.top;
      if (!ordering && card.bottom - resetTop <= space) top = resetTop;
      if (ordering && card.height > space) top = summary.getBoundingClientRect().top;
      window.scrollBy({ top: top - inset, behavior: "instant" });
      (ordering ? summary : focusTarget).focus({ preventScroll: true });
    });
  }
  window.addEventListener("popstate", restore);
  document.addEventListener("shop:page", restore);
  window.addEventListener("hashchange", restore);
  // Native fragment focus can follow the initial module render. Restore the
  // visible family once loading finishes, unless the visitor has moved elsewhere.
  window.addEventListener("load", () => {
    const active = document.activeElement;
    if (active === document.body || active?.closest(".catalog-product-family, .catalog-product")) restore();
  }, { once: true });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden" && document.activeElement === search) reportSearch("leave");
  });
  function setupAdvicePreviews() {
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return () => {};
    let active = null;
    let closeTimer;
    const close = () => {
      clearTimeout(closeTimer);
      active?.classList.remove("is-previewing");
      active = null;
    };
    const place = link => {
      const panel = link.querySelector(".catalog-advice-photo");
      const anchor = link.getBoundingClientRect();
      const photo = panel.getBoundingClientRect();
      const product = (link.closest("[data-product-family]") ?? link.closest(".catalog-product")).getBoundingClientRect();
      const right = product.right + 16;
      const leftOfProduct = product.left - photo.width - 16;
      const beside = right + photo.width <= innerWidth - 12 || leftOfProduct >= 12;
      const left = beside ? (right + photo.width <= innerWidth - 12 ? right : leftOfProduct)
        : Math.max(12, Math.min(anchor.left, innerWidth - photo.width - 12));
      const top = beside ? Math.max(12, Math.min(anchor.bottom - photo.height, innerHeight - photo.height - 12))
        : anchor.top >= photo.height + 24 ? anchor.top - photo.height - 12
          : Math.max(12, Math.min(anchor.bottom + 12, innerHeight - photo.height - 12));
      panel.style.setProperty("--preview-left", `${left}px`);
      panel.style.setProperty("--preview-top", `${top}px`);
    };
    for (const link of document.querySelectorAll(".catalog-advice-link")) {
      const show = () => {
        close();
        active = link;
        link.classList.add("is-previewing");
        place(link);
      };
      const leave = () => {
        if (active !== link) return;
        clearTimeout(closeTimer);
        const keyboardFocus = () => document.activeElement === link && document.documentElement.dataset.inputModality === "keyboard";
        if (!keyboardFocus()) closeTimer = setTimeout(() => {
          if (active === link && !keyboardFocus()) close();
        }, 350);
      };
      link.addEventListener("pointerenter", show);
      link.addEventListener("pointerleave", leave);
      link.addEventListener("focus", () => {
        if (document.documentElement.dataset.inputModality === "keyboard" || link.matches(":focus-visible")) show();
      });
      link.addEventListener("blur", close);
      link.querySelector(".catalog-advice-photo").addEventListener("pointerenter", () => clearTimeout(closeTimer));
      link.querySelector(".catalog-advice-photo").addEventListener("pointerleave", leave);
      link.querySelector("img").addEventListener("load", () => { if (active === link) place(link); });
    }
    document.addEventListener("keydown", event => { if (event.key === "Escape" && active) close(); });
    window.addEventListener("scroll", () => {
      if (!active) return;
      const bounds = active.getBoundingClientRect();
      const keyboardFocus = document.activeElement === active && document.documentElement.dataset.inputModality === "keyboard";
      if ((bounds.bottom < 0 || bounds.top > innerHeight) && !keyboardFocus) close();
      else place(active);
    }, { passive: true });
    window.addEventListener("resize", close);
    return close;
  }
  restore();
  controls.hidden = false;
}
setupCatalog();
