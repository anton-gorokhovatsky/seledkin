import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { catalogPrice, matchesSearch, orderLinks, orderText, orderUnit, orderAmount, productHref, positionCount, productKey, legacyProductKey, restoreOrderKeys, productNotes, productDescription, productSearchText, groupCatalogProducts, catalogPositionCount, packageLabel } from "../assets/catalog-model.js";
import { catalog } from "../assets/catalog-data.js";

test("search accepts category terms, reversed words, ё and whitespace", () => {
  assert.ok(matchesSearch("Морепродукты Северная креветка", "креветка северная"));
  assert.ok(matchesSearch("Селёдка слабосолёная", "  СЕЛЕДКА\u00a0слабо  "));
  assert.ok(matchesSearch("Морепродукты Осьминог", "морепродукты"));
  assert.equal(matchesSearch("Икра", "рыба"), false);
  assert.equal(positionCount(114), "114\u00a0позиций");
});

const findProducts = (query) => catalog.flatMap((category) => category.items
  .filter((product) => matchesSearch(
    productSearchText(category, product),
    query,
  )).map((product) => product.name));

test("curated package families preserve every sale identity and leave different products separate", () => {
  const families = catalog.flatMap(category => groupCatalogProducts(category.items));
  const allProducts = catalog.flatMap(category => category.items);
  const expectedPackages = [
    [["caviar-001", "50 г"], ["caviar-002", "125 г"], ["caviar-003", "250 г"], ["caviar-004", "500 г"]],
    [["seafood-004", "220 г"], ["seafood-005", "370 г"], ["premium-crab-630", "630 г"]],
  ];
  const variants = expectedPackages.reduce((count, group) => count + group.length - 1, 0);
  assert.equal(catalogPositionCount(catalog), allProducts.length - variants);
  assert.equal(families.flat().length, allProducts.length);
  assert.deepEqual(families.flat().map(product => product.id).sort(), allProducts.map(product => product.id).sort());
  assert.deepEqual(families.filter(group => group.length > 1).map(group => group.map(product => [product.id, packageLabel(product)])), expectedPackages);
  for (const group of families.filter(group => group.length > 1)) {
    assert.equal(new Set(group.map(product => product.name)).size, 1);
    assert.equal(new Set(group.map(product => product.description)).size, 1);
    assert.equal(new Set(group.map(product => product.id)).size, group.length);
  }
  const sameName = [{ id: "one", name: "Корюшка" }, { id: "two", name: "Корюшка" }];
  assert.equal(groupCatalogProducts(sameName).length, 2);
});

test("customers find stocked products using everyday names and inflected words", () => {
  assert.equal(findProducts("креветки").length, 7);
  assert.equal(findProducts("кальмары").length, 3);
  assert.deepEqual(findProducts("селёдка"), [
    "Филе сельди холодного копчения «По-Датски»", "Сельдь слабосоленая", "Малосольная тихоокеанская сельдь",
  ]);
  assert.deepEqual(findProducts("тихоокеанская сельдь"), ["Малосольная тихоокеанская сельдь"]);
  assert.deepEqual(findProducts("лосось"), ["Филе лосося", "Стейк лосося", "Лосось слабосоленый"]);
  assert.deepEqual(findProducts("треска"), findProducts("трески"));
  assert.deepEqual(findProducts("СЕВЕРНЫЕ, креветки"), ["Креветка северная в/м"]);
  assert.deepEqual(findProducts("филе лосось"), ["Филе лосося"]);
  assert.equal(findProducts("командорские кальмары").length, 2);
  assert.deepEqual(findProducts("тунец"), ["Филе тунца", "Тунец в масле", "Тунец в собственном соку", "Тунец натуральный ст. б."]);
  assert.deepEqual(findProducts("щука"), ["Икра щуки", "Щука с вином и черносливом в томатном соусе"]);
  assert.deepEqual(findProducts("осетр"), findProducts("осетра"));
});

test("preparation terms describe the actual product, not its mixed category", () => {
  assert.deepEqual(findProducts("слабосоленая"), ["Форель слабосоленая", "Лосось слабосоленый", "Сельдь слабосоленая"]);
  assert.deepEqual(findProducts("горячего копчения"), ["Осетр горячего копчения", "Скумбрия горячего копчения", "Рулет из брюшков осетра", "Форель горячего копчения"]);
  assert.deepEqual(findProducts("креветка без головы"), ["Креветка тигровая б/г"]);
  assert.deepEqual(findProducts("вареные креветки"), ["Креветка северная в/м"]);
});

test("search keeps partial words and combines terms without mixing different products", () => {
  assert.equal(findProducts("крев").length, 7);
  assert.equal(findProducts("креветки треска").length, 0);
  assert.deepEqual(findProducts("сельдь филе"), ["Филе сельди холодного копчения «По-Датски»"]);
  assert.equal(findProducts("сельдь треска").length, 0);
  assert.equal(findProducts("несуществующая рыба").length, 0);
  assert.equal(findProducts("***").length, 0);
  assert.equal(findProducts("").length, catalog.reduce((total, category) => total + category.items.length, 0));
  assert.equal(matchesSearch("Лосось слабосоленый", "форель"), false);
});

test("both order channels carry the exact product and package, without sending it", () => {
  for (const category of catalog) for (const product of category.items) {
    const links = orderLinks(product);
    const telegram = new URL(links.telegram);
    const whatsapp = new URL(links.whatsapp);
    assert.equal(telegram.pathname, "/+79166751452");
    assert.equal(whatsapp.pathname, "/79166751452");
    assert.equal(telegram.searchParams.get("text"), whatsapp.searchParams.get("text"));
    assert.match(telegram.searchParams.get("text"), /Хочу заказать/);
    assert.match(telegram.searchParams.get("text"), /₽/);
    assert.ok(telegram.searchParams.get("text").includes(catalogPrice(product.price)));
  }
});

test("portion prices use grams without rounding the quantity or changing other units", () => {
  for (const [source, expected] of [
    ["6000 ₽/0,05 кг", "6 000 ₽ за 50 г"],
    ["15 000 ₽/0,125 кг", "15 000 ₽ за 125 г"],
    ["990 ₽/0,5 кг", "990 ₽ за 500 г"],
    ["240 ₽/0,4 кг", "240 ₽ за 400 г"],
    ["190 ₽/0,175 кг", "190 ₽ за 175 г"],
    ["3200 ₽/кг", "3 200 ₽/кг"],
    ["450 ₽/0,9 л", "450 ₽/0,9 л"],
    ["330 ₽/450 мл", "330 ₽/450 мл"],
  ]) assert.equal(catalogPrice(source), expected);
});

test("abbreviation notes appear only for confirmed preparation terms", () => {
  assert.equal(productNotes({ name: "Креветка северная в/м" }), "В/м — варёно-мороженый продукт");
  assert.equal(productNotes({ name: "Креветка тигровая б/г" }), "Б/г — без головы");
  assert.equal(productNotes({ name: "Скумбрия", description: "ПБГ" }), "");
  assert.equal(productDescription({ name: "Скумбрия", description: "ПБГ" }), "Потрошёная рыба без головы");
  assert.equal(productNotes({ name: "Филе трески" }), "");
});

test("a moved product keeps saved orders and does not inherit unrelated preparation search terms", () => {
  const fishMince = catalog.find(category => category.slug === "fillet").items.find(product => product.id === "other-016");
  assert.deepEqual(restoreOrderKeys(["other|Фарш форели|Высшего качества|/0,5 кг", fishMince.id], catalog), [fishMince.id]);
  assert.deepEqual(findProducts("фарш форели"), ["Фарш форели"]);
  assert.deepEqual(findProducts("бульон из форели"), ["Бульон из форели"]);
  assert.ok(catalog.find(category => category.slug === "seafood").items.some(product => product.id === "other-025"));
  assert.ok(catalog.find(category => category.slug === "grocery").items.some(product => product.name === "Рис"));
  assert.ok(catalog.find(category => category.slug === "accessories").items.every(product => product.quantityUnit === "piece"));
});

test("checked-in HTML catalog is generated from current prices", () => {
  const result = spawnSync(process.execPath, ["scripts/build-catalog.mjs", "--check"], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
});

test("an order list preserves distinct packages and uses current prices", () => {
  const category = catalog.find(category => category.slug === "caviar");
  const products = category.items.slice(0, 2);
  assert.notEqual(productKey(category, products[0]), productKey(category, products[1]));
  assert.equal(productKey(category, products[0]), productKey(category, { ...products[0], price: "7000 ₽/0,05 кг" }));
  const keys = catalog.flatMap(category => category.items.map(product => productKey(category, product)));
  assert.ok(keys.every(key => /^[a-z0-9-]+$/.test(key)), "every product has an explicit permanent ID");
  assert.equal(new Set(keys).size, keys.length);
  const links = orderLinks(products);
  const draft = new URL(links.telegram).searchParams.get("text");
  assert.equal(draft, new URL(links.whatsapp).searchParams.get("text"));
  for (const product of products) assert.ok(draft.includes(catalogPrice(product.price)));
  assert.equal(draft.match(/Хочу заказать/g).length, 1);
  assert.ok(matchesSearch(productSearchText({ slug: "prepared-fish" }, { name: "Скумбрия", description: "ПБГ" }), "без головы"));
});

test("saved orders migrate to permanent IDs and survive name, description, price and category edits", () => {
  const category = catalog[0], product = category.items[0], second = category.items[1];
  assert.deepEqual(restoreOrderKeys([legacyProductKey(category, product), product.id, second.id, "removed"], catalog), [product.id, second.id]);
  const edited = [{ ...category, slug: "another-category", items: [{ ...product, name: "Новое название", description: "Новое описание", price: "7100 ₽/0,050 кг" }] }];
  assert.deepEqual(restoreOrderKeys([product.id, second.id], edited), [product.id]);
  assert.equal(productKey(edited[0], edited[0].items[0]), product.id);
  assert.deepEqual(restoreOrderKeys(null, catalog), []);
});

test("exact product links preserve the chosen package independently of its name and price", () => {
  const product = catalog[0].items[0];
  const href = productHref(product);
  assert.equal(productHref({ ...product, name: "Новое название", price: "7000 ₽/0,05 кг" }), href);
  const url = new URL(href, "https://ks.fish/");
  assert.equal(url.searchParams.get("product"), product.id);
  assert.equal(url.hash, `#product-${product.id}`);
  assert.equal(new URL(productHref(product, "../", "afisha"), "https://ks.fish/recipes/").searchParams.get("from"), "afisha");
});

test("optional amounts accept fractional weight and whole package counts, without inventing totals", () => {
  const weight = { name: "Филе тунца", price: "2800 ₽/кг", quantityUnit: "kg" };
  const pack = catalog[0].items[0];
  assert.equal(orderUnit(weight).whole, false);
  assert.equal(orderUnit(pack).whole, true);
  for (const value of ["0,5", "0.5", " 00,500 "]) assert.equal(orderAmount(value, weight), "0,5");
  assert.equal(orderAmount("", weight), "");
  assert.equal(orderAmount("2", pack), "2");
  for (const value of ["0", "-1", "abc", "1e3", "0.0001"]) assert.equal(orderAmount(value, weight), null);
  for (const value of ["0", "-1", "0,5", "2.0"]) assert.equal(orderAmount(value, pack), null);
  const products = [{ ...pack, amount: "2" }, { ...weight, amount: "0.5" }];
  const text = orderText(products);
  assert.match(text, /Количество: 2 шт\./);
  assert.match(text, /Вес: 0,5 кг/);
  assert.ok(text.includes(catalogPrice(pack.price)));
  assert.equal(new URL(orderLinks(products).telegram).searchParams.get("text"), text);
  assert.equal(new URL(orderLinks(products).whatsapp).searchParams.get("text"), text);
  assert.doesNotMatch(orderText(pack), /Количество|Вес:|Итого/);
});

test("sale units are explicit and independent of how a price is written", () => {
  for (const product of catalog.flatMap(category => category.items)) {
    assert.ok(["kg", "pack", "piece"].includes(product.quantityUnit), product.id);
    assert.equal(orderUnit({ ...product, price: "Другая запись цены" }).whole, orderUnit(product).whole);
  }
  const anchovies = catalog.flatMap(category => category.items).find(product => product.id === "anchovy-fillet-in-oil");
  assert.equal(orderUnit(anchovies).label, "Вес, кг");
  assert.equal(orderAmount("0,1", anchovies), "0,1");
  assert.match(orderText({ ...anchovies, amount: "0,1" }), /Вес: 0,1 кг/);
});
