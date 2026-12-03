import test from 'node:test';
import assert from 'node:assert/strict';
import { cityIndex, productHistory } from '../src/analytics.mjs';
import { loadCatalog, sources } from '../src/catalog.mjs';
import { matchProducts } from '../src/matching.mjs';
import { structuredOffer, validateObservation } from '../src/market.mjs';

const target = loadCatalog().find((item) => item.basket);
const source = sources.find((item) => item.id === target.source);
const example = {
  target: target.id, sku: target.sku, source: source.id, title: 'Example', seller: 'Seller',
  url: target.url, currency: 'UZS', context: 'guest-cart', kind: 'authorized_feed', city: 'tashkent',
  listing: 900, total: 900, delivery: 0, observedAt: '2026-01-01T21:00:00.000Z',
};
const now = Date.parse('2026-01-04T08:00:00.000Z');

test('one precise published offer is required', () => {
  const html = (offers) => '<script type="application/ld+json">' + JSON.stringify({
    '@graph': [{ '@type': 'Product', sku: target.sku, name: 'Example', offers }],
  }) + '</script>';
  const offer = { '@type': 'Offer', price: '900', priceCurrency: 'UZS', availability: 'https://schema.org/InStock', seller: { name: 'Seller' } };
  assert.equal(structuredOffer(html(offer), target, source, now).row.listing, 900);
  assert.equal(structuredOffer(html([offer, offer]), target, source, now).code, 'no_offer');
  assert.equal(structuredOffer(html({ ...offer, availability: 'https://schema.org/OutOfStock' }), target, source, now).code, 'sold_out');
  assert.equal(structuredOffer(html({ ...offer, price: '0' }), target, source, now).code, 'no_offer');
});

test('cart and listing observations carry distinct scope and preserve unknown fees', () => {
  const value = validateObservation({ ...example, delivery: null }, target, source, now);
  assert.equal(value.delivery, null);
  assert.equal(validateObservation({ ...example, city: null }, target, source, now).total, null);
  assert.equal(validateObservation({ ...example, total: 899 }, target, source, now), null);
  assert.equal(validateObservation({ ...example, sku: 'different' }, target, source, now), null);
  assert.equal(validateObservation({ ...example, url: source.homepage }, target, source, now), null);
});

test('fixed index decomposes price and fee changes and rejects a different seller', () => {
  const points = cityIndex([
    example,
    { ...example, listing: 990, total: 1080, delivery: 90, observedAt: '2026-01-03T09:10:00.000Z' },
    { ...example, seller: 'Different', observedAt: '2026-01-04T08:10:00.000Z' },
  ], [target], 'tashkent').series;
  assert.equal(points[0].day, '2026-01-02');
  assert.equal(points[1].listingIndex, 110);
  assert.equal(points[1].totalIndex, 120);
  assert.equal(points[1].deltas[0].delivery, 90);
  assert.equal(points[2].totalIndex, null);
});

test('a crossed-out price is not flagged without three prior comparable days', () => {
  const points = [0, 1, 2, 3].map((offset) => ({
    ...example, reference: 1000,
    observedAt: new Date(Date.parse(example.observedAt) + offset * 86_400_000).toISOString(),
  }));
  assert.equal(productHistory(points.slice(0, 3), target, 'tashkent').alert, null);
  assert.equal(productHistory(points, target, 'tashkent').alert.kind, 'discount');
});

test('two languages can match, but different capacities and colors cannot', () => {
  assert.equal(matchProducts('Samsung Galaxy A56 8/256 GB', 'Самсунг A56 256 ГБ').status, 'likely');
  assert.equal(matchProducts('Samsung Galaxy A56 8/256 GB', 'Samsung Galaxy A56 8/128 GB').status, 'different');
  assert.equal(matchProducts('Apple iPhone 16 128 GB oq', 'Apple iPhone 16 128 ГБ чёрный').status, 'different');
});
