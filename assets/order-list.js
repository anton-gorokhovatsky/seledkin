import { catalog } from "./catalog-data.js";
import { catalogPrice, productLabel, orderLinks, orderText, positionCount, productKey, orderUnit, orderAmount } from "./catalog-model.js";
import { sharedOrderStore } from "./order-store.js";
import { typographText } from "./typography.js";
import { copyOrderMessage } from "./order-message.js";
import { confirmAction, revealChange } from "./interaction-feedback.js";

export function setupOrderList() {
  const region = document.querySelector("#order-list");
  if (!region) return;
  const items = region.querySelector("[data-order-items]");
  const note = region.querySelector("[data-order-note]");
  const addButtons = [...document.querySelectorAll("[data-order-add]")];
  const removeButtons = [...document.querySelectorAll("[data-order-remove]")];
  const products = new Map(catalog.flatMap(category => category.items.map(product =>
    [productKey(category, product), { ...product, category: category.slug }])));
  const store = sharedOrderStore(products, catalog);
  let { selected, amounts } = store.read();
  const title = region.querySelector("[data-catalog-order-title]");
  const copy = region.querySelector("[data-catalog-order-copy]");
  const channels = [...region.querySelectorAll(".catalog-order-actions a")];
  const nextStep = region.querySelector("[data-order-next]");
  const copyButton = region.querySelector("[data-order-copy-button]");
  const manualCopy = region.querySelector("[data-order-manual-copy]");
  const draftField = manualCopy.querySelector("textarea");
  const copyStatus = region.querySelector("[data-order-copy-status]");
  const desktopTelegram = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  let copiedDraft = "";
  const defaults = { title: title.textContent, copy: copy.textContent, urls: channels.map(a => a.href) };
  let needsHelp = false;
  const toolbar = document.querySelector(".catalog-result-line");
  const shortcut = document.createElement("a");
  shortcut.className = "catalog-order-shortcut";
  shortcut.href = "#order-list";
  shortcut.hidden = true;
  shortcut.innerHTML = '<span class="catalog-order-shortcut__label control-label">Список заказа</span><span class="catalog-order-shortcut__target"><span class="catalog-order-shortcut__count" aria-hidden="true"></span><svg viewBox="0 0 32 18" aria-hidden="true" focusable="false"><path d="M23 9H8.5C4.6 9 2.5 10.8 2.5 13.2c0 2.1 1.7 3.4 3.7 2.6" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="1.5" /><path d="M19.5 3 30 9l-10.5 6 3.1-6-3.1-6Z" fill="currentColor" /></svg></span>';
  toolbar.append(shortcut);
  const updateClearance = () => {
    if (!shortcut.isConnected) return;
    const clearance = shortcut.hidden ? 0 : innerHeight - shortcut.getBoundingClientRect().top + 16;
    document.documentElement.style.setProperty("--order-clearance", clearance + "px");
  };
  new ResizeObserver(updateClearance).observe(shortcut);
  document.addEventListener("shop:radio-resize", updateClearance);
  const clearFocusedControl = target => {
    // Keyboard focus follows the rendered shortcut; pointer targets stay still
    // until their click completes, including during native focus scrolling.
    if (document.documentElement.dataset.inputModality === "pointer" || document.activeElement !== target || !shortcut.isConnected || shortcut.hidden || shortcut.contains(target) || !target?.matches("a, button, input, select, textarea, summary")) return;
    const bounds = target.getBoundingClientRect(), control = shortcut.getBoundingClientRect();
    if (bounds.right > control.left && bounds.left < control.right && bounds.bottom > control.top && bounds.top < control.bottom) {
      window.scrollBy({ top: bounds.bottom - control.top + 16, behavior: "instant" });
    }
  };
  document.addEventListener("focusin", event => {
    if (document.documentElement.dataset.inputModality === "pointer") return;
    // Native focus scrolling can settle after the first frame.
    requestAnimationFrame(() => requestAnimationFrame(() => clearFocusedControl(event.target)));
  });
  // Safari can finish a native smooth focus scroll after both frames above.
  document.addEventListener("scrollend", () => clearFocusedControl(document.activeElement));
  const status = document.createElement("p");
  status.className = "visually-hidden";
  status.setAttribute("role", "status");
  region.append(status);
  let orderVisible = false;
  const updateShortcut = () => { shortcut.hidden = !selected.size || orderVisible; updateClearance(); };
  if ("IntersectionObserver" in window) new IntersectionObserver(([entry]) => {
    orderVisible = entry.isIntersecting;
    updateShortcut();
  }).observe(region);

  const selection = () => [...selected].map(key => ({ ...products.get(key), amount: amounts.get(key) ?? "" }));
  function updateNote() {
    note.textContent = typographText(`${store.available ? "Список сохранён в этом браузере." : "В этом браузере сохранение недоступно: список останется до закрытия или обновления страницы."} У фасованных товаров количество означает число упаковок.`);
  }
  function readStore() {
    const previous = JSON.stringify([[...selected], [...amounts]]);
    ({ selected, amounts } = store.read());
    return previous !== JSON.stringify([[...selected], [...amounts]]);
  }
  function updateLinks() {
    const links = orderLinks(selection());
    channels.forEach((channel, index) => { channel.href = index === 0 ? links.telegram : links.whatsapp; });
    draftField.value = orderText(selection());
    copyStatus.textContent = "";
    copyButton.querySelector("span").textContent = "Скопировать список";
    copiedDraft = "";
  }
  function validAmounts() {
    const invalid = [...items.querySelectorAll("input")].find(input => !input.validity.valid);
    if (invalid) {
      invalid.dispatchEvent(new Event("blur"));
      invalid.focus();
    }
    return !invalid;
  }
  async function copyDraft() {
    const draft = orderText(selection());
    const copied = await copyOrderMessage(draft, { manualCopy, field: draftField, status: copyStatus });
    if (copied) {
      copiedDraft = draft;
      copyButton.querySelector("span").textContent = "Список скопирован";
      copyStatus.textContent = "Список скопирован. Вставьте его в сообщение в чате лавки.";
    }
    return copied;
  }
  // Show an invalid field before pointer activation: its error can otherwise
  // move the action underneath the pointer when the field loses focus.
  for (const action of [...channels, copyButton]) action.addEventListener("pointerdown", event => {
    if ([...items.querySelectorAll("input")].some(input => !input.validity.valid)) {
      event.preventDefault();
      validAmounts();
    }
  });
  for (const [index, channel] of channels.entries()) channel.addEventListener("click", async event => {
    if (!validAmounts()) { event.preventDefault(); return; }
    if (!selected.size || index !== 0 || !desktopTelegram || !manualCopy.hidden) return;
    event.preventDefault();
    if (copiedDraft === orderText(selection()) || await copyDraft()) {
      document.dispatchEvent(new CustomEvent("shop:goal", { detail: { goal: "order_click", params: {
        channel: "telegram", context: "order_list", count: selected.size,
        ...(new URL(location.href).searchParams.get("from") === "afisha" ? { source: "afisha" } : {}),
      } } }));
      window.location.assign(channel.href);
    }
    else channel.querySelector("span").textContent = "Открыть чат в Телеграме";
  });
  copyButton.addEventListener("click", async () => {
    if (!validAmounts()) return;
    await copyDraft();
  });

  function render() {
    const chosen = selection();
    for (const button of addButtons) {
      const isSelected = selected.has(button.value), product = products.get(button.value);
      button.dataset.selected = String(isSelected);
      button.querySelector("span").textContent = isSelected ? "Открыть список" : "В список заказа";
      button.setAttribute("aria-label", `${isSelected ? "Открыть список заказа" : "В список заказа"}: ${productLabel(product)}`);
      const actions = button.closest(".catalog-product-actions");
      actions.hidden = false;
      actions.querySelector("[data-order-added]").hidden = !isSelected;
      actions.querySelector("[data-order-remove]").hidden = !isSelected;
    }
    const previousRows = new Map([...items.children].map(row => [row.dataset.orderKey, row]));
    const active = document.activeElement;
    const removedFocus = active.closest?.('[data-order-key]')?.dataset.orderKey;
    for (const [key, row] of previousRows) if (!selected.has(key)) row.remove();
    let index = 0;
    for (const key of selected) {
      const existing = previousRows.get(key);
      if (existing) {
        const input = existing.querySelector('input');
        if (!(input === active && input.dataset.editing === "true") && input.validity.valid) input.value = amounts.get(key) ?? "";
        if (items.children[index] !== existing) items.insertBefore(existing, items.children[index] ?? null);
        index++;
        continue;
      }
      const product = products.get(key);
      const row = document.createElement("li");
      row.dataset.orderKey = key;
      const text = document.createElement("span");
      text.className = "catalog-order-item__product";
      const name = document.createElement("strong");
      name.textContent = typographText(product.name);
      const price = document.createElement("span");
      price.textContent = catalogPrice(product.price);
      text.append(name, price);
      if (product.description) {
        const description = document.createElement("span");
        description.textContent = typographText(product.description);
        text.append(description);
      }
      const unit = orderUnit(product);
      const quantity = document.createElement("label");
      quantity.className = "catalog-order-quantity";
      const label = document.createElement("span");
      label.textContent = unit.label;
      const amount = document.createElement("input");
      amount.type = "text";
      amount.inputMode = unit.whole ? "numeric" : "decimal";
      amount.autocomplete = "off";
      amount.value = amounts.get(key) ?? "";
      amount.placeholder = `Например, ${unit.example}`;
      amount.setAttribute("aria-label", `${unit.label}: ${productLabel(product)}`);
      const error = document.createElement("small");
      error.id = `order-amount-error-${key}`;
      error.textContent = unit.whole ? "Укажите целое число больше нуля или оставьте поле пустым."
        : "Укажите вес больше нуля, например 0,5, или оставьте поле пустым.";
      error.hidden = true;
      amount.setAttribute("aria-describedby", error.id);
      function validate(showError = false) {
        const value = orderAmount(amount.value, product);
        amount.setCustomValidity(value === null ? error.textContent : "");
        error.hidden = value !== null || !showError;
        if (!error.hidden) amount.setAttribute("aria-invalid", "true");
        else amount.removeAttribute("aria-invalid");
        const previousKeys = [...selected].join("|");
        // A product removed in another tab must not reappear on a late blur.
        readStore();
        if (selected.has(key)) store.set(key, value ?? "");
        readStore();
        if (previousKeys !== [...selected].join("|")) render();
        else { updateNote(); updateLinks(); }
        return value;
      }
      amount.addEventListener("input", () => {
        amount.dataset.editing = "true";
        validate(amount.hasAttribute("aria-invalid"));
      });
      amount.addEventListener("blur", () => {
        const value = validate(true);
        if (value !== null) amount.value = value;
        delete amount.dataset.editing;
      });
      quantity.append(label, amount, error);
      const remove = document.createElement("button");
      remove.type = "button";
      const removeLabel = document.createElement("span");
      removeLabel.className = "control-label";
      removeLabel.textContent = "Убрать";
      remove.append(removeLabel);
      remove.setAttribute("aria-label", `Убрать из списка: ${productLabel(product)}`);
      remove.addEventListener("click", () => {
        const next = row.nextElementSibling?.querySelector("button")?.getAttribute("aria-label")
          ?? row.previousElementSibling?.querySelector("button")?.getAttribute("aria-label");
        store.remove(key);
        update(`Убрано: ${productLabel(product)}`);
        const target = [...items.querySelectorAll("button")].find(button => button.getAttribute("aria-label") === next);
        (target ?? channels[0]).focus();
      });
      const header = document.createElement("div");
      header.className = "catalog-order-item__header";
      header.append(text, remove);
      row.append(header, quantity);
      items.insertBefore(row, items.children[index++] ?? null);
    }
    const hasItems = chosen.length > 0;
    region.dataset.hasItems = String(hasItems);
    items.hidden = note.hidden = !hasItems;
    nextStep.hidden = !hasItems;
    copyButton.hidden = !hasItems;
    if (!hasItems) { manualCopy.hidden = true; copyStatus.textContent = ""; }
    updateShortcut();
    shortcut.setAttribute("aria-label", typographText(`К списку заказа · ${positionCount(chosen.length)}`));
    shortcut.querySelector(".catalog-order-shortcut__count").textContent = String(chosen.length);
    if (hasItems) {
      title.textContent = "Список заказа";
      copy.textContent = "Проверьте выбранные товары. Вес и количество можно указать сейчас или дописать в сообщении.";
      updateNote();
      nextStep.textContent = typographText(desktopTelegram
        ? "Кнопка Телеграма скопирует список и откроет чат лавки. Вставьте текст в сообщение, допишите адрес доставки или самовывоз и отправьте его, чтобы уточнить наличие и оформить заказ."
        : "Откройте список в мессенджере, допишите адрес доставки или самовывоз и отправьте сообщение лавке. Если текст не появился, скопируйте список здесь и вставьте его в чат.");
      updateLinks();
      for (const [index, channel] of channels.entries()) {
        channel.dataset.orderListCount = String(chosen.length);
        channel.querySelector("span").textContent = index === 0 && desktopTelegram
          ? "Скопировать и открыть Телеграм" : `Открыть список в ${index === 0 ? "Телеграме" : "WhatsApp"}`;
      }
    } else {
      title.textContent = needsHelp ? "Помочь с выбором?" : defaults.title;
      copy.textContent = needsHelp ? "Напишите, что ищете: уточним наличие и подскажем подходящие продукты." : defaults.copy;
      for (const [index, channel] of channels.entries()) {
        channel.href = defaults.urls[index];
        delete channel.dataset.orderListCount;
        channel.querySelector("span").textContent = `${needsHelp ? "Спросить" : "Заказать"} в ${index === 0 ? "Телеграме" : "WhatsApp"}`;
      }
    }
    if (removedFocus && !selected.has(removedFocus)) (items.querySelector('input') ?? channels[0]).focus();
  }
  function update(message) {
    readStore();
    render();
    document.dispatchEvent(new Event("shop:order-change"));
    status.textContent = typographText(`${message}. В списке ${positionCount(selected.size)}.${selected.size === 1 ? " Чтобы продолжить, откройте список заказа." : ""}`);
  }
  for (const button of addButtons) button.addEventListener("click", () => {
    readStore();
    if (selected.has(button.value)) {
      render();
      showOrderList();
      return;
    }
    const wasEmpty = selected.size === 0;
    store.set(button.value);
    if (wasEmpty) document.dispatchEvent(new CustomEvent("shop:goal", { detail: {
      goal: "product_select", params: { context: "order_list", action: "list_start", product_id: button.value,
        category: products.get(button.value).category, count: 1,
        ...(new URL(location.href).searchParams.get("from") === "afisha" ? { source: "afisha" } : {}) },
    } }));
    update(`Добавлено: ${productLabel(products.get(button.value))}`);
    confirmAction(button);
    revealChange([button.closest(".catalog-product-actions").querySelector("[data-order-added]"), shortcut.querySelector(".catalog-order-shortcut__count")]);
  });
  for (const button of removeButtons) button.addEventListener("click", () => {
    store.remove(button.value);
    update(`Убрано: ${productLabel(products.get(button.value))}`);
    addButtons.find(add => add.value === button.value).focus({ preventScroll: true });
  });
  // WebKit can focus the region while a previous focus scroll is still
  // settling. Bring the destination into view on activation, keeping the
  // native link responsible for the fragment and browser history.
  function showOrderList() {
    region.scrollIntoView({ block: "start", behavior: "instant" });
    region.focus({ preventScroll: true });
  }
  shortcut.addEventListener("click", showOrderList);
  function sync() {
    if (!readStore()) return;
    render();
    status.textContent = typographText(`Список обновлён в другой вкладке. В списке ${positionCount(selected.size)}.`);
  }
  window.addEventListener("storage", event => { if (store.isStorageEvent(event)) sync(); });
  window.addEventListener("pageshow", sync);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) sync(); });
  render();
  const preferredChannel = new URL(location.href).searchParams.get("channel");
  if (selected.size && location.hash === "#order-list" && ["telegram", "whatsapp"].includes(preferredChannel)) {
    requestAnimationFrame(showOrderList);
  }
  return { setSearchState(state) { needsHelp = state.needsHelp; render(); } };
}
