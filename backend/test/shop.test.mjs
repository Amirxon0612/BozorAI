import test from 'node:test';
import assert from 'node:assert/strict';
import { compareByVariant, parseShopPage, parseUzumListing, recommendOffers } from '../src/shop.mjs';
import { permitsRobots, productURL, shops } from '../src/shop-network.mjs';
import { classifyProduct, createDirectory, verifiedHistoricalDrop } from '../src/shop-directory.mjs';

const at = '2026-12-02T11:00:00Z';
const shop = shops[0];
const url = 'https://asaxiy.uz/product/phone-test';
const page = (name, price, availability) => '<script type="application/ld+json">' + JSON.stringify({
  '@type': 'Product', name, brand: { name: 'Samsung' }, sku: 'fixture', url,
  offers: { '@type': 'Offer', price, priceCurrency: 'UZS', url,
    availability: 'https://schema.org/' + availability, itemCondition: 'https://schema.org/NewCondition' },
}) + '</script>';

test('shop reader handles storage without units and keeps preorder distinct', () => {
  const result = parseShopPage(page('Galaxy A57 8/256 Gray', '5000000', 'PreOrder'), shop, url, at);
  assert.equal(result.specs.storage, '256');
  assert.equal(result.specs.ram, '8');
  assert.equal(result.stock, 'preorder');
  assert.equal(compareByVariant([result])[0].lowest, null);
  assert.equal(parseShopPage(page('Galaxy A57 8/256 Gray', 0, 'InStock'), shop, url, at), null);
});

test('prices can compare across configured stores only for compatible variants', () => {
  const base = parseShopPage(page('Galaxy A57 8/256 Gray', '5000000', 'InStock'), shop, url, at);
  const ordered = compareByVariant([
    { ...base, price: 520000000, source: 'olcha', seller: 'Olcha' },
    { ...base, source: 'mediapark', seller: 'MediaPark' },
    { ...base, source: 'asaxiy', seller: 'Asaxiy', specs: { ...base.specs, storage: '128' } },
    { ...base, price: 400000000, source: 'idea', seller: 'IDEA', stock: 'out_of_stock' },
  ]);
  assert.equal(ordered.length, 2);
  assert.equal(ordered[0].lowest, 500000000);
  assert.equal(ordered[0].spread, 20000000);
  assert.equal(ordered[0].offers.at(-1).stock, 'out_of_stock');
});

test('recommendations exclude preorders and old readings and rank reliability by distinct observed days', () => {
  const base = { price: 1_000_000, currency: 'UZS', payment: 'cash', stock: 'in_stock', method: 'product_page', observedAt: at };
  const cheap = { ...base, offerId: 'cheap', seller: 'Known seller' };
  const reliable = { ...base, offerId: 'verified', seller: 'Verified seller', price: 1_100_000 };
  const group = { id: 'same-variant', offers: [cheap, reliable,
    { ...base, offerId: 'preorder', price: 50_000, stock: 'preorder' },
    { ...base, offerId: 'older', price: 50_000, observedAt: '2026-12-01T11:00:00Z' },
    { ...base, offerId: 'saved', price: 50_000, method: 'recorded' }] };
  const history = (id) => id === 'verified' ? [reliable, { ...reliable, observedAt: '2026-12-01T12:00:00Z' }] : [cheap, cheap];
  const result = recommendOffers(group, history, Date.parse(at));
  assert.equal(result.cheapest.offerId, 'cheap');
  assert.deepEqual(result.reliable, { offer: reliable, days: 2 });
  assert.equal(recommendOffers(group, () => [cheap, cheap], Date.parse(at)).reliable, null);
});

test('catalog allowlist cannot forward arbitrary search URLs', () => {
  assert.ok(productURL('/product/phone', shop));
  assert.equal(productURL('/product/some-phone?key=anything', shop), null);
  assert.equal(productURL('https://other.example/product/phone', shop), null);
  const policy = 'User-agent: *\nDisallow: /search\nDisallow: /product?*\nAllow: /product/safe-page$';
  assert.equal(permitsRobots(policy, '/search'), false);
  assert.equal(permitsRobots(policy, '/product?key=anything'), false);
  assert.equal(permitsRobots(policy, '/product/safe-page'), true);
  assert.equal(permitsRobots(policy + '\nUser-agent: BozorAI\nDisallow: /', '/product/safe-page'), false);
});

test('Uzum comparison uses the selected SKU memory and color on a multi-variant page', () => {
  const uzum = shops.find(({ id }) => id === 'uzum');
  const listing = {
    url: 'https://uzum.uz/ru/product/redmi-a7-pro-123?skuId=456', sku: '456', currency: 'UZS', listing: 1839000,
    title: 'Redmi A7 Pro 4/64GB, 4/128GB', seller: 'Listed merchant', stock: 'in_stock', observedAt: at,
    chosen: [['Цвет:', 'Оранжевый'], ['Память:', '4+128GB'], ['Версия:', 'EU']],
  };
  const result = parseUzumListing(listing, uzum);
  assert.equal(result.specs.ram, '4');
  assert.equal(result.specs.storage, '128');
  assert.equal(result.specs.color, 'orange');
  assert.equal(result.specs.edition, 'eu');
  assert.equal(result.price, 183900000);
  assert.equal(parseUzumListing({ ...listing, chosen: [['Цвет:', 'Оранжевый']] }, uzum), null);
  assert.equal(parseUzumListing({ ...listing, sku: '789' }, uzum), null);
  assert.equal(productURL('/ru/product/redmi-a7-pro-123?skuId=456&redirect=https://example.com', uzum), null);
});

test('Texnomart takes one explicit cash amount and never substitutes its installment', () => {
  const texno = shops.find(({ id }) => id === 'texnomart');
  const url = 'https://texnomart.uz/ru/product/detail/359658/';
  const data = JSON.stringify({ '@type': 'Product', name: 'Xiaomi Redmi A7 Pro 4/64GB Синий туман', url,
    offers: { '@type': 'AggregateOffer', priceCurrency: 'UZS', availability: 'http://schema.org/InStock' } });
  const html = '<script type="application/ld+json">' + data + '</script><div class="chip-price">150 000 сум</div>';
  assert.equal(parseShopPage(html, texno, url, at), null);
  const result = parseShopPage(html + '<div class="product__price">2 075 000 сум</div>', texno, url, at);
  assert.equal(result.price, 207500000);
  assert.equal(result.specs.color, 'blue');
});

test('listing gallery preserves approved product photos in order and ignores unrelated hosts', () => {
  const primary = 'https://assets.asaxiy.uz/product/example-front.webp';
  const second = 'https://assets.asaxiy.uz/product/example-side.webp';
  const html = page('Galaxy A57 8/256 Gray', '5000000', 'InStock').replace('"sku":"fixture"', '"sku":"fixture","image":' +
    JSON.stringify([primary, { contentUrl: second }, 'https://example.com/unrelated.jpg', primary]));
  const result = parseShopPage(html, shop, url, at);
  assert.deepEqual(result.images, [primary, second]);
  assert.equal(result.image, primary);
});

test('catalog filters use the full indexed selection and deduplicate a store’s localized URLs', () => {
  const entries = new Map(shops.map(({ id }) => [id, new Map()]));
  const items = Array.from({ length: 29 }, (_, i) => ({ path: 'https://olcha.uz/ru/product/view/redmi-' + i,
    words: 'Smartfon Redmi variant ' + i, named: true }));
  items.push({ ...items[0], path: items[0].path.replace('/ru/', '/oz/') });
  for (const item of items) entries.get('olcha').set(item.path, item);
  const captured = { url: items[28].path, store: 'Olcha', seller: 'Olcha', title: 'Xiaomi Redmi variant 28', price: 150000000,
    observedAt: at, stock: 'in_stock', currency: 'UZS', payment: 'cash', provenance: 'collected' };
  const directory = createDirectory(entries, {}, { catalog: () => [{ offers: [captured] }] }, (_, href) => href.replace(/\/(?:ru|oz)\//, '/'));
  const page = directory({ category: 'phones', brand: 'xiaomi', source: 'olcha', page: 2 });
  assert.equal(page.total, 29);
  assert.equal(page.items.length, 5);
  assert.equal(page.items[0].quote, null);
  assert.equal(directory({ term: 'redmi variant 28' }).total, 1);
  assert.equal(directory({ term: 'redmi variant 28' }).items[0].quote.price, captured.price);
  assert.equal(directory({ min: '1400000', max: '1600000' }).total, 1);
  assert.equal(directory({ max: '1400000' }).total, 0);
  assert.equal(directory({ sort: 'low' }).items[0].quote.price, captured.price);
  assert.equal(directory({ category: 'audio' }).total, 0);
  assert.deepEqual(classifyProduct('Chexol Apple iPhone 16'), { category: 'accessories', brand: 'apple' });
});

test('deal badge needs a fresh in-stock cash observation below three prior days for the same offer', () => {
  const offer = { offerId: 'a', observedAt: '2026-12-03T01:00:00Z', price: 90000000, reference: 500000000,
    stock: 'in_stock', seller: 'MiOnline', currency: 'UZS', payment: 'cash', provenance: 'collected' };
  const earlier = [1, 2, 3].map((n) => ({ ...offer, observedAt: new Date(Date.parse(offer.observedAt) - n * 86400000).toISOString(), price: 100000000 }));
  const now = new Date('2026-12-03T02:00:00Z');
  assert.deepEqual(verifiedHistoricalDrop(offer, earlier, now), { days: 3, previousLow: 100000000, savings: 10000000 });
  assert.equal(verifiedHistoricalDrop(offer, earlier.slice(1), now), null);
  assert.equal(verifiedHistoricalDrop(offer, earlier.map((row) => ({ ...row, offerId: 'b' })), now), null);
  assert.equal(verifiedHistoricalDrop({ ...offer, stock: 'out_of_stock' }, earlier, now), null);
  assert.equal(verifiedHistoricalDrop({ ...offer, price: 100000000 }, earlier, now), null);
  assert.equal(verifiedHistoricalDrop(offer, earlier, new Date('2026-12-05')), null);
});
