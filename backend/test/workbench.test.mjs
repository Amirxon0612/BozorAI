import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase } from '../src/database.mjs';
import { parseMoney, utcTimestamp, parseInput, normalizeObservation } from '../src/importer.mjs';
import { localDay, moveDay, dailyPrices, discountAnalysis, anomalyAnalysis, forecastInput, validatedForecast } from '../src/evidence.mjs';
import { identityEvidence, listingAttributes } from '../src/identity.mjs';
import { makeDemo } from '../src/demo.mjs';
import { approvedJSON } from '../src/collection.mjs';

const asOf = '2026-12-02';
const when = (day) => day + 'T08:00:00+05:00';
const received = '2026-12-02T16:20:00.000Z';
const observation = {
  store: 'Example shop', seller_id: 'S1', external_product_id: 'A1', variant_id: '256-black',
  title: 'Samsung Galaxy A56 8/256 GB black new', price_uzs: '4 900 000', stock_status: 'in_stock', observed_at: when(asOf),
};
const row = (date, price, fields = {}) => ({ key: date, price, stock: 'in_stock', observedAt: when(date), provenance: 'synthetic', ...fields });
const constant = (count, amount, through = asOf) =>
  Array.from({ length: count }, (_, index) => row(moveDay(through, index - count + 1), amount));

test('money and time normalization preserve missing shipping, zero shipping and offsets', () => {
  assert.equal(parseMoney('10\u202F762\u202F000 so’m'), 1_076_200_000);
  assert.equal(parseMoney('1.234,50'), 123_450);
  assert.equal(parseMoney('1,234.50'), 123_450);
  assert.equal(parseMoney('1.234.567'), 123_456_700);
  assert.equal(parseMoney('0'), 0);
  assert.equal(parseMoney(''), null);
  assert.throws(() => parseMoney('0', { positive: true }));
  assert.throws(() => parseMoney('1,23,456'));
  assert.throws(() => parseMoney('-1'));
  assert.equal(utcTimestamp('2026-12-02T02:00:00+05:00'), '2026-12-01T21:00:00.000Z');
  assert.equal(localDay('2026-12-01T21:00:00.000Z'), asOf);
  assert.throws(() => utcTimestamp('2026-02-30T08:00:00+05:00'));
  assert.throws(() => utcTimestamp('2026-12-02T08:00:00'));
});

test('CSV and JSON import tolerate BOM and produce per-row errors and stable duplicates', () => {
  const csv = '\uFEFFstore,seller_id,external_product_id,variant_id,title,price_uzs,observed_at\r\n' +
    'Test,Shop,42,black,"Title, test", "1,000",2026-12-02T12:00:00Z';
  assert.throws(() => parseInput(csv, 'csv'), /quotation/);
  const parsed = parseInput(csv.replace(', "1,000"', ',"1,000"'), 'csv');
  assert.equal(parsed[0].title, 'Title, test');
  assert.equal(parsed[0].price_uzs, '1,000');
  const clean = parseInput('\uFEFF' + JSON.stringify([observation]), 'json');
  const db = openDatabase(':memory:');
  const first = db.import([...clean, { ...observation, price_uzs: '-1' }, { ...observation, ...{ provenance: 'collected', verified: true } }], 'imported', received);
  assert.equal(first.inserted, 1); assert.equal(first.duplicates, 1); assert.equal(first.errors[0].row, 2);
  assert.equal(db.catalog()[0].offers[0].provenance, 'imported');
  const duplicate = db.import(clean, 'imported', received);
  assert.equal(duplicate.duplicates, 1);
  assert.equal(db.import([{ ...observation, price_uzs: 1 }], 'imported', received).errors.length, 1);
  assert.equal(db.counts().observations, 1);
  db.close();
});

test('seller, provenance, currency, city and payment scope yield separate series', () => {
  const id = (extra, source = 'imported') => normalizeObservation({ ...observation, ...extra }, source, received).offerId;
  assert.equal(new Set([id({}), id({ seller_id: 'S2' }), id({ payment_type: 'installment' }),
    id({ currency: 'USD' }), id({ city: 'tashkent' }), id({}, 'collected')]).size, 6);
});

test('exact discount acceptance example uses only prior observed days', () => {
  const prior = constant(30, 100_000_000, moveDay(asOf, -1));
  const current = row(asOf, 100_000_000, { reference: 140_000_000 });
  const discount = discountAnalysis(current, prior);
  assert.equal(discount.status, 'reference_price_discrepancy');
  assert.equal((discount.ad * 100).toFixed(1), '28.6');
  assert.equal(discount.saving, 0);
  assert.equal(discount.baseline, 100_000_000);
  assert.deepEqual(discountAnalysis(current, [...prior, row(moveDay(asOf, 1), 10_000_000)]), discount);
  assert.equal(discountAnalysis(current, prior.slice(0, 7)).status, 'insufficient_history');
  assert.equal(discountAnalysis({ ...current, reference: null }, prior).ad, null);
  assert.equal(discountAnalysis({ ...current, reference: 20 }, prior).ad, null);
});

test('zero-MAD detects a genuine large sale without flagging discount reference', () => {
  const prices = constant(16, 100_000_000, moveDay(asOf, -1));
  const current = row(asOf, 70_000_000, { reference: 100_000_000 });
  const a = anomalyAnalysis(dailyPrices([...prices, current]));
  assert.equal(a.mad, 0); assert.equal(a.score, null);
  assert.equal(a.status, 'unusual_price_change');
  assert.equal(discountAnalysis(current, prices).status, 'no_rule_triggered');
  assert.equal(anomalyAnalysis(dailyPrices([...prices, row(moveDay(asOf, 2), 70_000_000)])).status, 'insufficient_history');
});

test('forecast uses only a recent consecutive segment and validates bands', () => {
  const history = dailyPrices(constant(36, 100));
  const scope = forecastInput(history);
  assert.ok(scope.enough);
  const future = validatedForecast(Array.from({ length: 7 }, () => [90, 100, 110]), scope);
  assert.equal(future[0].day, moveDay(asOf, 1));
  assert.throws(() => validatedForecast(Array.from({ length: 7 }, () => [110, 100, 90]), scope), /invalid quantiles/);
  assert.equal(forecastInput(history.filter((row) => row.day !== moveDay(asOf, -2))).enough, false);
});

test('review decisions survive restart; conflicting variants cannot merge', () => {
  const temp = mkdtempSync(join(tmpdir(), 'bozorai-review-'));
  const path = join(temp, 'data.sqlite');
  try {
    const db = openDatabase(path);
    db.import([observation, { ...observation, store: 'Other Store', title: 'Самсунг A56 256 ГБ чёрный' },
      { ...observation, store: 'Third Store', title: 'Samsung A56 8/128 GB black' },
      { ...observation, store: 'Fourth Store', title: 'Samsung A56 8/256 GB black 2 pack', attributes_json: { pack: 2 } }], 'imported', received);
    const [left, right, conflict, pack] = db.listings();
    assert.ok(identityEvidence(left, right).agreements.includes('storage'));
    assert.throws(() => db.review(left.id, conflict.id, 'approve'), /conflict/);
    assert.ok(identityEvidence({ attributes: listingAttributes('A56 1 dona') }, pack).conflicts.includes('pack'));
    db.review(left.id, conflict.id, 'reject');
    db.review(left.id, right.id, 'approve');
    db.close();
    const reopened = openDatabase(path);
    assert.equal(reopened.decisions().length, 2);
    assert.equal(reopened.product(left.productId).offers.length, 2);
    reopened.close();
  } finally {
    for (const file of [path, path + '-wal', path + '-shm']) rmSync(file, { force: true });
    rmdirSync(temp);
  }
});

test('fixture seed is deterministic and does not use real store brands', () => {
  const fixture = makeDemo(asOf);
  assert.equal(fixture.length, 5383);
  assert.deepEqual(fixture.slice(-9), makeDemo(asOf).slice(-9));
  assert.equal(new Set(fixture.map((row) => row.store)).size, 3);
  assert.ok(fixture.every((row) => !row.product_url));
});

test('private and unapproved feed destinations fail before retrieval', async () => {
  await assert.rejects(approvedJSON('https://127.0.0.1/a', null, ['127.0.0.1']), /not approved/);
  await assert.rejects(approvedJSON('https://example.com/a', null, []), /not approved/);
  await assert.rejects(approvedJSON('http://example.com/a', null, ['example.com']), /not approved/);
});
