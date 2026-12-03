import { readFileSync } from 'node:fs';
import { load } from 'cheerio';
import { normalized, listingAttributes, phoneColor } from './identity.mjs';
import { normalizeObservation, uid } from './importer.mjs';
import { shops, shopDocument, productURL, imageURL, permittedProduct } from './shop-network.mjs';
import { renderUzum } from './browser.mjs';
import { crossStoreHistory } from './judge.mjs';
import { classifyProduct, createDirectory } from './shop-directory.mjs';
import { localDay } from './evidence.mjs';

export const starterQuery = 'Redmi A7 Pro 4/64 GB Mist Blue';
const seeds = {
  asaxiy: ['/product/smartfon-samsung-galaxy-a57-8256-gb-gray', '/product/smartfon-apple-iphone-16-128gb-black',
    '/product/smartfon-apple-iphone-16-128gb-white', '/product/smartfon-apple-iphone-17-256gb-1-sim-1-esim-black',
    '/product/smartfon-samsung-galaxy-a56-5g-8128-awesome-olive'],
  olcha: ['/oz/product/view/samsung-galaxy-a57-gray-256-gb', '/oz/product/view/samsung-galaxy-a56-5g-8128-gb-awesome-olive'],
  mediapark: ['/uz/products/view/smartfon-samsung-sm-a576b-a57-256gb-gray-34994'],
  idea: ['/uz/product/11667-smartfon-samsung-galaxy-a57-8-256-gray-sm-a576bzafsoz',
    '/uz/product/10711-smartfon-samsung-galaxy-a56-8-128gb-olive', '/product/11297-smartfon-iphone-17-256gb-black'],
};
const linked = JSON.parse(readFileSync(new URL('./shop-listings.json', import.meta.url), 'utf8'));
const feedStores = { 'Wildberries': 'wildberries', 'Ozon': 'ozon', 'Amazon': 'amazon', 'Uzum Market': 'uzum', 'Market Yandex Go': 'yandex' };
const shopperSources = new Map([...shops.map((shop) => [normalized(shop.name), shop.id]),
  ...Object.entries(feedStores).map(([name, id]) => [normalized(name), id])]);
const redmiBlue = /\b(?:mist blue|blue tuman|havorang)\b/u;
function listingKey(source, path) {
  const url = new URL(path);
  if (['olcha', 'alifshop', 'idea'].includes(source)) return url.host + url.pathname.replace(/^\/(?:ru|oz|uz)\//, '/');
  if (source === 'openshop') return url.host + url.pathname;
  if (source === 'mionline') return url.host + url.pathname.replace(/^\/uz\//, '/');
  if (source === 'uzum') return url.host + url.pathname.replace(/^\/(?:ru|uz)\//, '/') + url.search;
  return path;
}

function variantColor(title, model) {
  const text = normalized(title);
  if (model === 'redmi a7 pro' && (redmiBlue.test(text) || /^blue$/.test(text))) return 'blue';
  return phoneColor(title, model);
}

function clean(value) { return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, 230) : ''; }
function comparableText(text) {
  return normalized(text).replace(/[-./]/g, ' ').replace(/(iphone|galaxy)(\d)/g, '$1 $2')
    .replace(/(\d)(gb|tb)\b/g, '$1 $2')
    .replace(/\b(?:mist|sunset|palm|tuman)\b/g, ' ')
    .replace(/серый|серебристый|\bgrey\b|\bkulrang\b/g, 'gray').replace(/\bzel[eio]n\w*\b|зеленый|\byashil\b/g, 'green')
    .replace(/\b(?:smartfoni|smartfon|smartphone|smartfonlar|telefon|gb|gsm|5g|awesome)\b/g, ' ').replace(/\s+/g, ' ').trim();
}
function terms(text) {
  return comparableText(text).split(' ').filter((word) => word && !/^(\d|uzs|so'm|narx|sotib)$/.test(word));
}
function searchScorer(q) {
  const words = terms(q);
  const model = listingAttributes(q).model;
  const required = model && new RegExp('(?:^| )' + model + '(?: |$)');
  const requestedColor = variantColor(q, model);
  const capacity = words.map((word) => /^\d{2,4}$/.test(word) ? new RegExp('(?:^| )(?:[2468]|12|16)?' + word + '(?:gb| |$)') : null);
  return (content) => {
    if (required && !required.test(content)) return 0;
    const parts = new Set(content.split(' '));
    const found = words.filter((word, index) => parts.has(word) || capacity[index]?.test(content)).length;
    if (found < Math.max(1, Math.ceil(words.length * 0.7))) return 0;
    const color = requestedColor && variantColor(content, model);
    if (color && requestedColor !== color) return 0;
    return found / Math.max(1, words.length) + (color ? 0.25 : 0);
  };
}
const accessory = /\b(?:case|cover|protector|chexol|chehol|g'ilof|kabura)\b|чехол|защитное стекло/iu;
function agreesWithSearch(q, product, score) {
  if (!(score(comparableText(product.title)) > 0)) return false;
  if (!accessory.test(q) && accessory.test(product.title)) return false;
  const attrs = listingAttributes(q);
  const storage = attrs.storage ?? q.match(/\b\d{1,2}\s*\/\s*(64|128|256|512|1024)\b/)?.[1];
  if (storage && storage !== product.specs.storage) return false;
  if (attrs.ram && attrs.ram !== product.specs.ram) return false;
  if (attrs.model && product.specs.model && attrs.model !== product.specs.model) return false;
  if (attrs.color && product.specs.color !== attrs.color) return false;
  if (attrs.type === 'device' && product.specs.type !== 'device') return false;
  return true;
}

const modelCode = (title) => {
  const codes = [...new Set(normalized(title).match(/\bms\d{4}[a-z]{1,3}\b/g))];
  return codes.length === 1 && /\blg\b/.test(normalized(title)) ? codes[0] : null;
};
const simMode = (value) => /\b(?:nano\s*[- ]?)?sim\s*[+&]\s*(?:1\s*)?e\s*[- ]?sim\b/iu.test(value) ? 'nano-SIM + eSIM' : null;

function nodes(value, products) {
  if (Array.isArray(value)) { for (const entry of value) nodes(entry, products); return; }
  if (!value || typeof value !== 'object') return;
  if (['Product', 'https://schema.org/Product'].includes(value['@type'])) products.push(value);
  if (value['@graph']) nodes(value['@graph'], products);
}
function galleryImages(value, shop) {
  return [...new Set([value].flat().map((item) => imageURL(typeof item === 'string' ? item : item?.url ?? item?.contentUrl, shop))
    .filter(Boolean))].slice(0, 6);
}
function featuresFrom(text) {
  const list = [];
  for (const [label, re] of [
    ['NFC', /\bNFC\b/i], ['USB-C', /USB\s*(?:Type[- ]?)?C\b/i], ['5G', /\b5G\b/i],
    ['eSIM', /\beSIM\b/i], ['Wi-Fi', /\bWi[- ]?Fi\b/i], ['Bluetooth', /\bBluetooth\b/i],
    ['IP68', /\bIP68\b/i], ['AMOLED', /\bAMOLED\b/i],
  ]) if (re.test(text)) list.push(label);
  return list;
}

function texnomartQuote($, product, url) {
  if (product.url !== url) return null;
  const labels = [...new Set($('.product__price').toArray().map((node) => clean($(node).text())))];
  if (labels.length !== 1 || !/^[\d\s]+\s*(?:сум|so['’‘]m)$/iu.test(labels[0])) return null;
  return { ...product.offers, '@type': 'Offer', price: labels[0].replace(/\D/g, ''), priceValidUntil: null };
}

export function parseShopPage(html, shop, url, at = new Date().toISOString()) {
  const $ = load(html);
  const products = [];
  for (const script of $('script[type="application/ld+json"]').toArray()) {
    try { nodes(JSON.parse($(script).html()), products); } catch {}
  }
  const product = products.find((item) => item.name && [item.url, item.offers?.url].includes(url)) ??
    (products.length === 1 ? products[0] : null);
  if (!product || !clean(product.name)) return null;
  const entries = [shop.id === 'texnomart' ? texnomartQuote($, product, url) : product.offers].flat()
    .filter((item) => item?.['@type'] === 'Offer' && item.priceCurrency === 'UZS');
  const offer = entries.find((item) => item.url === url) ?? (entries.length === 1 ? entries[0] : null);
  if (!offer || !/^\d+(?:\.\d{1,2})?$/.test(String(offer.price)) || !(Number(offer.price) > 0) ||
    Number(offer.price) > 1e12 || offer.priceValidUntil && Date.parse(offer.priceValidUntil) + 86_400_000 <= Date.parse(at)) return null;
  const title = clean(product.name);
  const inferred = listingAttributes(title);
  const info = listingAttributes(title, { brand: inferred.brand ?? (typeof product.brand === 'string' ? product.brand : product.brand?.name) });
  const titleLabel = comparableText(title);
  const selectedColor = shop.id === 'olcha' ? $('.product-details__title').toArray()
    .find((node) => /^(?:rang|цвет)\s*:/iu.test(clean($(node).text()))) : null;
  const color = variantColor((selectedColor && clean($(selectedColor).find('span').first().text())) || product.color || title, info.model) ?? info.color;
  const description = String(product.description ?? '').slice(0, 12000).replace(/<[^>]*>/g, ' ');
  const specText = title + ' ' + description;
  const ramLabels = shop.id === 'mediapark' ? [...new Set($('.grid-cols-2').toArray()
    .map((element) => $(element).text().replace(/\s+/g, ' ').trim())
    .filter((value) => /^(?:Operativ xotira|Tezkor xotira|Оперативная память)\s*:\s*\d{1,2}\s*(?:GB|ГБ)$/iu.test(value)))] : [];
  const ramLabel = ramLabels.length === 1 ? ramLabels[0] : null;
  const ram = info.ram ?? title.match(/\b(\d{1,2})\s*\/\s*\d{2,4}\s*(?:[gг][bб])?/iu)?.[1] ??
    ramLabel?.match(/\d{1,2}/)?.[0] ?? description.match(/(?:Operativ xotira|Оперативная память|RAM)\s*[:–-]?\s*(\d{1,2})\s*(?:GB|ГБ)/iu)?.[1];
  const storage = info.storage ?? title.match(/\b(64|128|256|512|1024)\s*(?:GB|ГБ)\b/iu)?.[1] ??
    title.match(/\b\d{1,2}\s*\/\s*(64|128|256|512|1024)\b/)?.[1];
  const model = info.model ?? titleLabel.match(/\b(iphone \d{2}(?: pro max| pro| plus| mini| air)?|[as]\d{2}(?: ultra| plus| fe)?)\b/)?.[0];
  const condition = /RefurbishedCondition|UsedCondition/.test(offer.itemCondition ?? '') ? 'used' :
    /NewCondition/.test(offer.itemCondition ?? '') ? 'new' : info.condition ?? null;
  const textStock = shop.id === 'texnomart' && /Уточнить наличие у оператора/iu.test($('.product').first().text());
  const miLabel = shop.id === 'mionline' ? clean($('.right-block .info-product-stock .stock-status').first().text()) : '';
  const miStock = /^(?:В наличии|Sotuvda bor|Mavjud)$/iu.test(miLabel) ? 'in_stock' :
    /^(?:Под заказ|Buyurtma asosida)$/iu.test(miLabel) ? 'preorder' : /^(?:Нет в наличии|Mavjud emas)$/iu.test(miLabel) ? 'out_of_stock' : null;
  const stock = miStock ?? (textStock ? 'unknown' : /(?:\/|^)InStock$/.test(offer.availability ?? '') ? 'in_stock' :
    /(?:\/|^)PreOrder$/.test(offer.availability ?? '') ? 'preorder' :
      /(?:OutOfStock|Discontinued|SoldOut)$/.test(offer.availability ?? '') ? 'out_of_stock' : 'unknown');
  const refRaw = shop.id === 'asaxiy' ? $('.product__price--old').first().text().replace(/\D/g, '') : '';
  const amount = Number(offer.price) * 100;
  const priceSpecs = [offer.priceSpecification ?? []].flat().filter((spec) => spec && spec.priceCurrency === 'UZS');
  const strike = priceSpecs.find((spec) => /^(?:https?:\/\/schema\.org\/)?StrikethroughPrice$/.test(spec.priceType) &&
    Number.isSafeInteger(Number(spec.price)) && Number(spec.price) > Number(offer.price));
  const former = Number(refRaw) || Number(strike?.price);
  const sale = priceSpecs.find((spec) => /^(?:https?:\/\/schema\.org\/)?SalePrice$/.test(spec.priceType) &&
    Number(spec.price) === Number(offer.price) && /^\d{4}-\d{2}-\d{2}(?:T[\d:.]+(?:Z|[+-]\d\d:\d\d))?$/.test(spec.validFrom) &&
    Number.isFinite(Date.parse(spec.validFrom)));
  const olchaSellers = shop.id === 'olcha' ? [...new Set($('.store-card__name').toArray().map((node) => clean($(node).text())))] : [];
  const seller = clean(offer.seller?.name) || (olchaSellers.length === 1 ? olchaSellers[0] : shop.name);
  const images = galleryImages(product.image, shop);
  const officialA57 = info.brand === 'samsung' && model === 'a57' && ram === '8' && storage === '256' && color === 'gray' && condition === 'new';
  const specSource = officialA57 ? 'https://www.samsung.com/uz_uz/smartphones/galaxy-a/galaxy-a57-5g-awesome-gray-256gb-sm-a576bzafsoz/' : null;
  return {
    id: uid(shop.id, url), source: shop.id, store: shop.name, seller, title, sku: String(product.sku ?? '').slice(0, 100) || null,
    url, images, image: images[0] ?? null, price: Math.round(amount), currency: 'UZS', payment: 'cash',
    reference: former * 100 > amount ? former * 100 : null,
    campaignStart: sale?.validFrom ?? null, campaignSource: sale ? url : null,
    shipping: null, stock, observedAt: at, method: 'product_page', specSource,
    features: [...new Set([...featuresFrom(specText), ...(officialA57 ? ['5G', 'Super AMOLED Plus', 'NFC', 'USB-C', '45 W'] : [])])],
    specExcerpt: ramLabel ?? '',
    specs: { brand: info.brand, model, ram, storage, color, network: info.network, part: info.part, condition, gtin: product.gtin13 ?? product.gtin ?? null,
      edition: titleLabel.match(/\b(?:eac|rostest|global|eu|ru)\b/)?.[0], bundle: info.bundle, itemCode: modelCode(title),
      type: info.type, sim: simMode(title),
      screen: officialA57 ? '6.7' : specText.match(/\b(\d[.,]\d{1,2})\s*(?:"|″|inch|дюйм)/iu)?.[1] ?? null,
      battery: officialA57 ? '5000' : specText.match(/\b(\d{4,5})\s*(?:mAh|мАч)/iu)?.[1] ?? null },
  };
}

export function parseUzumListing(reading, shop) {
  const url = productURL(reading.url, shop);
  if (!url || new URL(url).searchParams.get('skuId') !== reading.sku || reading.currency !== 'UZS' ||
      !Number.isSafeInteger(reading.listing) || reading.listing <= 0 || reading.listing > 1e12 || !clean(reading.seller)) return null;
  const chosen = new Map((reading.chosen ?? []).filter(([, value]) => value).map(([label, value]) => [normalized(label), clean(value)]));
  const get = (pattern) => [...chosen].find(([key]) => pattern.test(key))?.[1];
  const memory = get(/память|xotira|memory|хотира/iu);
  const chosenColor = get(/цвет|rang|color/iu);
  const edition = get(/версия|versiya|version/iu);
  const base = listingAttributes(reading.title);
  const attrs = listingAttributes(memory ? 'memory ' + memory + (/gb|гб|tb|тб/iu.test(memory) ? '' : ' GB') : reading.title);
  const color = variantColor(chosenColor ?? reading.title, base.model);
  const capacities = [...normalized(reading.title).matchAll(/\b(?:64|128|256|512|1024)\s*gb\b/g)];
  if (accessory.test(reading.title) || !base.model || !color || !attrs.storage || !memory && capacities.length > 1 ||
      (!base.model.startsWith('iphone') && !attrs.ram)) return null;
  const pretty = base.model.startsWith('redmi ') ? 'Xiaomi Redmi ' + base.model.slice(6).toUpperCase().replace(' PRO', ' Pro') :
    base.model.startsWith('iphone ') ? 'Apple iPhone ' + base.model.slice(7) : 'Samsung Galaxy ' + base.model.toUpperCase();
  const sim = simMode(reading.title);
  const text = reading.title;
  return { id: uid(shop.id, url), source: shop.id, store: shop.name, seller: clean(reading.seller),
    title: [pretty, (attrs.ram ? attrs.ram + '/' : '') + attrs.storage + ' GB', chosenColor ?? color, edition].filter(Boolean).join(' · '),
    sku: reading.sku, url, images: galleryImages(reading.image, shop), image: imageURL(reading.image, shop), price: reading.listing * 100, currency: 'UZS', payment: 'cash',
    reference: reading.reference > reading.listing ? reading.reference * 100 : null, shipping: null, stock: reading.stock,
    observedAt: reading.observedAt, method: 'rendered_listing', features: featuresFrom(text), specExcerpt: [...chosen.values()].join(' · '),
    specs: { ...base, ram: attrs.ram, storage: attrs.storage, color, condition: base.condition ?? 'new', sim,
      bundle: base.bundle, edition: edition ? normalized(edition) : null,
      screen: text.match(/\b(\d[.,]\d{1,2})\s*(?:"|″|inch|дюйм)/iu)?.[1] ?? null,
      battery: text.match(/\b(\d{4,5})\s*(?:mAh|мАч)/iu)?.[1] ?? null },
  };
}

export function variantKey(item) {
  const s = item.specs ?? {};
  if (s.itemCode && s.condition === 'new' && !s.bundle && s.type !== 'accessory') return 'model-code:' + s.itemCode;
  if (s.gtin && /^\d{8,14}$/.test(String(s.gtin))) {
    return ['gtin', s.gtin, s.condition ?? '?', s.storage ?? '?', s.ram ?? '?', s.color ?? '?', s.sim ?? '?'].join(':');
  }
  if (!s.brand || !s.model || !s.storage || !s.color || s.type === 'accessory' || s.condition === 'used' ||
      (!s.model.startsWith('iphone') && !s.ram) || (s.model.startsWith('iphone') && !s.sim)) return item.id;
  return [s.brand, s.model, s.storage, s.color, s.ram ?? '', s.sim ?? '', s.condition ?? '?', s.edition ?? '', s.bundle ?? '',
    s.network ?? '', s.size ?? '', s.pack ?? ''].join('|');
}

export function compareByVariant(offers, pinned) {
  const groups = new Map();
  for (const offer of offers) {
    const key = variantKey(offer);
    let group = groups.get(key);
    if (!group) { group = []; groups.set(key, group); }
    group.push(offer);
  }
  return [...groups].map(([id, offers]) => {
    const eligible = offers.sort((a, b) => Number(b.stock === 'in_stock') - Number(a.stock === 'in_stock') || a.price - b.price);
    const sorted = [...Map.groupBy(eligible, (item) => item.source + '\u0000' + item.seller).values()]
      .map((items) => (pinned && items.find((item) => item.offerId === pinned)) || items[0]);
    const available = sorted.filter((item) => item.stock === 'in_stock');
    const uniqueStores = new Set(available.map((item) => item.source)).size;
    return { id: uid(id), title: sorted[0].title, image: (sorted.find((item) => item.source === 'asaxiy' && item.image) ??
      sorted.find((item) => item.image))?.image, specs: sorted[0].specs,
      offers: sorted, lowest: available.length ? Math.min(...available.map((item) => item.price)) : null,
      inStock: uniqueStores, stores: new Set(sorted.map((item) => item.source)).size,
      spread: uniqueStores > 1 ? Math.max(...available.map((item) => item.price)) - Math.min(...available.map((item) => item.price)) : null };
  }).sort((a, b) => b.inStock - a.inStock || b.stores - a.stores || (a.lowest ?? Infinity) - (b.lowest ?? Infinity));
}

export function recommendOffers(group, history, now = Date.now()) {
  if (!group) return null;
  const eligible = group.offers.filter((offer) => offer.stock === 'in_stock' && offer.currency === 'UZS' &&
    offer.payment === 'cash' && Number.isFinite(offer.price) && offer.price > 0 && offer.method !== 'recorded' &&
    now - Date.parse(offer.observedAt) <= 15 * 60_000);
  const cheapest = eligible.toSorted((a, b) => a.price - b.price)[0] ?? null;
  const knownSeller = (offer) => !['', 'unknown', 'noma lum'].includes(normalized(offer.seller).replace(/'/g, ' '));
  const evidence = eligible.filter((offer) => offer.offerId && knownSeller(offer)).map((offer) => ({
    offer,
    days: new Set(history(offer.offerId).filter((row) => row.stock === 'in_stock' && row.price > 0 &&
      row.payment === 'cash' && row.currency === 'UZS').map((row) => localDay(row.observedAt))).size,
  })).filter(({ days }) => days >= 2);
  evidence.sort((a, b) => b.days - a.days || b.offer.observedAt.localeCompare(a.offer.observedAt) || a.offer.price - b.offer.price);
  return { groupId: group.id, cheapest, reliable: evidence[0] ?? null };
}

export function createShop(observed, authorizedCatalog) {
  const file = new URL('./shop-index.json', import.meta.url);
  let index = {};
  try { index = JSON.parse(readFileSync(file, 'utf8')); } catch {}
  const supplied = authorizedCatalog ? JSON.parse(readFileSync(authorizedCatalog, 'utf8')) : {};
  if (!supplied || typeof supplied !== 'object' || Array.isArray(supplied)) throw new Error('Catalog export must be keyed by store ID.');
  const catalog = new Map(shops.map((shop) => {
    const candidates = new Map();
    const extra = supplied[shop.id] ?? {};
    for (const path of [...Object.keys(linked[shop.id] ?? {}), ...(seeds[shop.id] ?? []), ...Object.keys(extra), ...(index[shop.id]?.paths ?? [])]) {
      const url = productURL(path, shop);
      if (!url || candidates.has(url)) continue;
      const pathname = new URL(url).pathname;
      const name = linked[shop.id]?.[path] || clean(extra[path]) || index[shop.id]?.titles?.[path];
      const words = name || pathname.split('/').filter(Boolean).at(-1);
      try {
        const decoded = decodeURIComponent(words);
        candidates.set(url, { path: url, words: decoded, text: comparableText(decoded), named: Boolean(name), linked: Boolean(linked[shop.id]?.[path]) });
      } catch {}
    }
    return [shop.id, candidates];
  }));
  const pageCache = new Map();
  const previewKey = (key) => 'shop-preview-' + uid(key);
  const directory = createDirectory(catalog, index, observed, listingKey, (key) => observed.record(previewKey(key)));
  const searchCache = new Map();
  let active = 0;
  let previewBusy = 0;
  function cachePage(url, result) {
    const entry = { result, expires: Date.now() + 120_000 };
    pageCache.set(url, entry);
    if (pageCache.size > 200) pageCache.delete(pageCache.keys().next().value);
    void result.catch(() => { if (pageCache.get(url) === entry) pageCache.delete(url); });
    return result;
  }

  function checkUzum(shop, urls) {
    const checks = new Map(urls.filter((url) => pageCache.get(url)?.expires > Date.now())
      .map((url) => [url, pageCache.get(url).result]));
    const missing = urls.filter((url) => !checks.has(url));
    if (missing.length) {
      const result = Promise.all(missing.map(async (url) => {
        const approved = await permittedProduct(shop, url);
        return { id: url, url, sku: approved.searchParams.get('skuId') };
      })).then((targets) => renderUzum(targets));
      for (const url of missing) checks.set(url, cachePage(url, result.then((rows) => {
        const reading = rows.find((row) => row.target === url);
        if (!reading) throw new Error('Uzum sahifasidagi narxni tekshirib bo‘lmadi.');
        return parseUzumListing(reading, shop);
      })));
    }
    return urls.map((url) => checks.get(url));
  }

  function check(shop, path) {
    const url = productURL(path, shop);
    if (!url) return Promise.resolve(null);
    const old = pageCache.get(url);
    if (old?.expires > Date.now()) return old.result;
    if (shop.id === 'uzum') return checkUzum(shop, [url])[0];
    return cachePage(url, shopDocument(shop, url, 'product').then((html) => parseShopPage(html, shop, url)));
  }

  async function previews(urls) {
    if (previewBusy >= 2) return null;
    const targets = urls.flatMap((path) => {
      const shop = shops.find((candidate) => productURL(path, candidate) && catalog.get(candidate.id).has(productURL(path, candidate)));
      return shop ? [{ shop, url: productURL(path, shop), requestUrl: path }] : [];
    });
    previewBusy++;
    try {
      const byStore = Map.groupBy(targets, (target) => target.shop);
      const checked = (await Promise.all([...byStore].map(async ([shop, items]) => {
        const read = await Promise.allSettled(shop.id === 'uzum' ? checkUzum(shop, items.map(({ url }) => url)) :
          items.map(({ url }) => check(shop, url)));
        return read.map((result, index) => [items[index].requestUrl, result.status === 'fulfilled' && result.value ? { ...result.value } : null]);
      }))).flat();
      record(checked.flatMap(([, offer]) => offer ? [offer] : []));
      return checked.flatMap(([url, offer]) => offer ? [{ url, title: offer.title, images: offer.images, brand: offer.specs.brand,
        quote: { price: offer.price, stock: offer.stock, observedAt: offer.observedAt, seller: offer.seller } }] : []);
    } finally { previewBusy--; }
  }

  async function search(q, pinned) {
    const attrs = listingAttributes(q);
    const evaluate = searchScorer(q);
    const isAccessory = accessory.test(q);
    const live = await Promise.all(shops.map(async (shop) => {
      const catalogEntries = catalog.get(shop.id);
      const candidates = [];
      for (const candidate of catalogEntries.values()) {
        if (pinned?.url === candidate.path) continue;
        const score = evaluate(candidate.text);
        if (score <= 0) continue;
        if (!isAccessory && accessory.test(candidate.words)) continue;
        const hint = listingAttributes(candidate.words.replace(/-/g, ' '));
        if (attrs.model && hint.model && attrs.model !== hint.model) continue;
        if (attrs.storage && hint.storage && attrs.storage !== hint.storage || attrs.ram && hint.ram && attrs.ram !== hint.ram) continue;
        candidates.push({ ...candidate, score: score + (candidate.linked ? 0.1 : 0) });
      }
      const seen = new Set(pinned?.source === shop.id ? [listingKey(shop.id, pinned.url)] : []);
      const paths = [];
      for (const candidate of candidates.sort((a, b) => b.score - a.score)) {
        const key = listingKey(shop.id, candidate.path);
        if (seen.has(key)) continue;
        seen.add(key);
        paths.push(candidate);
        if (paths.length === (shop.id === 'uzum' ? 6 : 5)) break;
      }
      const matches = [];
      let failed = 0;
      for (let offset = 0; offset < paths.length; offset += 2) {
        const batch = paths.slice(offset, offset + 2).map(({ path }) => path);
        const results = await Promise.allSettled(shop.id === 'uzum' ? checkUzum(shop, batch) : batch.map((path) => check(shop, path)));
        for (const result of results) {
          if (result.status === 'fulfilled' && result.value && agreesWithSearch(q, result.value, evaluate)) matches.push({ ...result.value });
          else if (result.status === 'rejected') failed++;
        }
        if (failed === paths.length) break;
      }
      if (pinned?.source === shop.id) matches.unshift(pinned);
      return { matches, source: { id: shop.id, name: shop.name, indexed: catalogEntries.size, found: matches.length,
        status: matches.length ? 'checked' : failed ? 'limited' : 'none' } };
    }));
    const found = live.flatMap(({ matches }) => matches);
    const sources = live.map(({ source }) => source);
    record(found);
    const liveUrls = new Set(found.map((item) => listingKey(item.source, item.url)));
    const prior = savedOffers((offer) => !liveUrls.has(listingKey(shopperSources.get(normalized(offer.store)), offer.url)) &&
      agreesWithSearch(q, { title: offer.title, specs: offer.attributes }, evaluate));
    const recorded = [...Map.groupBy(prior, (offer) => listingKey(offer.source, offer.url)).values()].map(([item]) => item).slice(0, 8);
    for (const source of sources) {
      const count = recorded.filter((offer) => offer.source === source.id).length;
      if (!source.found && count) { source.status = 'recorded'; source.found = count; }
    }
    for (const [name, id] of Object.entries(feedStores)) {
      const count = recorded.filter((offer) => offer.source === id).length;
      if (id !== 'uzum') sources.push({ id, name, found: count, status: count ? 'recorded' : 'feed' });
    }
    const groups = compareByVariant(found, pinned?.offerId);
    const family = attrs.model && groups.some((group) => group.specs.model === attrs.model) ?
      [...new Set(Object.values(linked).flatMap(Object.values).filter((title) => listingAttributes(title).model === attrs.model))]
        .filter((title) => !/\b(?:EU|RU|EAC)\b/.test(title)).slice(0, 10) : [];
    const related = groups[0] ? classifyProduct(groups[0].title) : null;
    const featured = pinned ? groups.find((group) => group.offers.some((offer) => offer.offerId === pinned.offerId)) : groups[0];
    return { query: q, groups, recorded, sources, family, related, pinned: pinned?.offerId ?? null,
      recommendations: recommendOffers(featured, observed.history),
      checkedAt: new Date().toISOString(), indexed: [...catalog.values()].reduce((sum, list) => sum + list.size, 0) };
  }

  function savedOffers(matches) {
    const sourceOf = (offer) => shopperSources.get(normalized(offer.store));
    return observed.catalog().flatMap((product) => product.offers
      .filter((offer) => sourceOf(offer) && offer.provenance === 'collected' && offer.price > 0 && offer.currency === 'UZS' &&
        offer.payment === 'cash' && offer.url && !offer.city && !/cart|checkout/i.test(offer.context ?? '') &&
        matches(offer))
      .map((offer) => ({ id: offer.offerId, offerId: offer.offerId, source: sourceOf(offer), store: offer.store, seller: offer.seller, title: offer.title,
        url: offer.url, price: offer.price, stock: offer.stock, observedAt: offer.observedAt, currency: 'UZS',
        method: 'recorded', sku: offer.variant, specs: offer.attributes, specExcerpt: offer.specs, features: featuresFrom(offer.title),
        history: '/monitor?mode=observed#product/' + product.id + '/' + offer.offerId })))
      .sort((a, b) => b.observedAt.localeCompare(a.observedAt));
  }

  function savedQuery(q) {
    const isLink = /^https?:\/\//i.test(q);
    const shop = isLink && shops.find((item) => productURL(q, item));
    const canonical = shop ? productURL(q, shop) : q;
    const pinned = isLink ? savedOffers((row) => row.url === canonical || row.url === q)[0] : null;
    if (isLink && !pinned) return { groups: [], recorded: [], pinned: null };
    const attrs = pinned?.specs ?? listingAttributes(q);
    const queryText = pinned ? attrs.model || attrs.itemCode || pinned.title : q;
    const evaluate = searchScorer(queryText);
    const offers = savedOffers((row) => agreesWithSearch(queryText, { title: row.title, specs: row.attributes }, evaluate));
    if (pinned) return { groups: compareByVariant([pinned, ...offers.filter((offer) => offer.offerId !== pinned.offerId)].slice(0, 60), pinned.offerId),
      recorded: [], pinned: pinned.offerId };
    return { groups: compareByVariant(offers.slice(0, 60)), recorded: [], pinned: pinned?.offerId ?? null };
  }

  function record(found, expectedOfferId) {
    const recorded = [];
    for (const offer of found) {
      const row = { store: offer.store, seller_id: offer.seller, external_product_id: offer.id, variant_id: offer.sku ?? offer.id,
        title: offer.title, product_url: offer.url, attributes_json: offer.specs, spec_text: offer.specExcerpt, price_uzs: offer.price / 100,
        campaign_start: offer.campaignStart, campaign_source: offer.campaignSource,
        reference_price_uzs: offer.reference ? offer.reference / 100 : null, payment_type: 'cash',
        stock_status: offer.stock === 'preorder' ? 'out_of_stock' : offer.stock, observed_at: offer.observedAt,
        evidence: offer.method === 'rendered_listing' ? 'Selected SKU, seller and cash price rendered on the public product page.' :
          'Cash price and stock listed on the public retailer product page.' };
      try {
        const normalizedRow = normalizeObservation(row, 'collected');
        if (expectedOfferId && normalizedRow.offerId !== expectedOfferId) continue;
        recorded.push(row);
        offer.offerId = normalizedRow.offerId;
      } catch {}
    }
    if (!recorded.length) return 0;
    observed.import(recorded, 'collected');
    for (const offer of found) {
      const productId = offer.offerId && observed.productForOffer(offer.offerId);
      if (productId) offer.history = '/monitor?mode=observed#product/' + productId + '/' + offer.offerId;
      if (offer.offerId && offer.images?.length) {
        const key = previewKey(listingKey(offer.source, offer.url));
        const saved = observed.record(key);
        if (!saved || saved.at < offer.observedAt) observed.setRecord(key, { images: offer.images, at: offer.observedAt });
      }
    }
    return recorded.length;
  }
  const query = async (raw) => {
    const queryText = typeof raw === 'string' ? raw.trim().slice(0, 500) : '';
    const isLink = /^https?:\/\//i.test(queryText);
    const q = isLink ? queryText : queryText.slice(0, 80);
    const linkShop = isLink && shops.find((shop) => productURL(q, shop));
    if (isLink && !linkShop) throw new Error('Ulangan do‘kondagi mahsulot havolasini kiriting. Uzum havolasida variant (skuId) bo‘lishi kerak.');
    const key = linkShop ? productURL(q, linkShop) : comparableText(q);
    if (key.length < 2) throw new Error('Mahsulot nomini kiriting.');
    const old = searchCache.get(key);
    if (old?.until > Date.now()) return old.result;
    if (active >= 3) throw new Error('Qidiruv band. Birozdan keyin takrorlang.');
    active++;
    const execute = async () => {
      if (!linkShop) return search(q);
      const offer = await check(linkShop, key).catch((error) => {
        if (error.name !== 'AbortError' && !['ECONNRESET', 'ETIMEDOUT'].includes(error.code)) throw error;
        return check(linkShop, key);
      });
      if (!offer) throw new Error('Havolada tasdiqlangan naqd narx topilmadi.');
      catalog.get(linkShop.id).set(key, { path: key, words: offer.title, text: comparableText(offer.title), linked: true });
      const specs = offer.specs;
      const config = specs.storage && [(specs.ram ? specs.ram + '/' : '') + specs.storage, 'GB', specs.color].filter(Boolean).join(' ');
      return search(specs.model ? [specs.model, config].filter(Boolean).join(' ') : specs.itemCode ? 'LG ' + specs.itemCode : offer.title, { ...offer });
    };
    const entry = { until: Date.now() + 120_000 };
    entry.result = execute().then((payload) => {
      if (!payload.groups.length || payload.sources.some((item) => item.status === 'limited')) entry.until = Date.now() + 15_000;
      return payload;
    }).catch((error) => { if (searchCache.get(key) === entry) searchCache.delete(key); throw error; }).finally(() => { active--; });
    searchCache.set(key, entry);
    if (searchCache.size > 50) searchCache.delete(searchCache.keys().next().value);
    return entry.result;
  };
  return {
    query, savedQuery, directory, previews,
    marketplaces: shops.map(({ id, name }) => ({ id, name, count: catalog.get(id).size })),
    canonicalURL(value) {
      for (const shop of shops) {
        const url = productURL(value, shop);
        if (url) return url;
      }
      return value;
    },
    canRefresh(offer) {
      return offer.provenance === 'collected' && !offer.city && !offer.context &&
        shops.some((shop) => shop.name === offer.store && productURL(offer.url, shop));
    },
    imageFor(offer) {
      const source = shopperSources.get(normalized(offer.store));
      if (!source || !offer.url) return null;
      return observed.record(previewKey(listingKey(source, offer.url)))?.images?.[0] ?? null;
    },
    history(ids) {
      const offers = ids.map((id) => observed.history(id).at(-1)).filter(Boolean);
      if (offers.length !== ids.length || offers.some((offer) => offer.provenance !== 'collected' || !offer.url)) return null;
      const keys = new Set(offers.map((offer) => variantKey({ id: offer.offerId, specs: offer.attributes })));
      return keys.size === 1 ? crossStoreHistory(observed, offers) : null;
    },
    async capture(url, accepts = () => true) {
      const shop = shops.find((source) => productURL(url, source));
      if (!shop) throw new Error('Sotuvchi sahifasi sozlanmagan.');
      const reading = await check(shop, url);
      if (!reading) throw new Error('Sahifada tasdiqlangan UZS narxi topilmadi.');
      const offer = { ...reading };
      if (!accepts(offer)) throw new Error('Sahifadagi konfiguratsiya tasdiqlanmadi.');
      if (!record([offer])) throw new Error('Kuzatuv tekshiruvidan o‘tmadi.');
      return offer;
    },
    async lookup(url) {
      const shop = shops.find((source) => productURL(url, source));
      if (!shop) return false;
      const reading = await check(shop, url);
      return reading ? record([{ ...reading }]) > 0 : false;
    },
    async refresh(offer, canRecord) {
      const shop = shops.find((source) => source.name === offer?.store);
      if (!shop || !productURL(offer.url, shop)) return false;
      const reading = await check(shop, offer.url);
      return reading && canRecord() ? record([{ ...reading }], offer.offerId) > 0 : false;
    },
  };
}
