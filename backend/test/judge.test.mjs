import assert from 'node:assert/strict';
import test from 'node:test';
import { openDatabase } from '../src/database.mjs';
import { judgeCatalog, judgeVariant, crossStoreHistory } from '../src/judge.mjs';
import { reviewedOutcome } from '../src/judge-match.mjs';
import { listingAttributes, phoneColor } from '../src/identity.mjs';

const navy = judgeCatalog.find((item) => item.id === 'a57-navy-256');
const match = (title, supplied) => listingAttributes(title, { condition: 'new', ...supplied });

test('judge variants honor literal storage and model-scoped color aliases', () => {
  const offer = { url: navy.urls[0], title: 'Samsung Galaxy A57 8/256 GB, Dark Blue' };
  assert.equal(judgeVariant({ ...offer, attributes: match(offer.title) }).id, navy.id);
  assert.equal(judgeVariant({ ...offer, title: offer.title.replace('Dark Blue', 'Gray'),
    attributes: match(offer.title.replace('Dark Blue', 'Gray')) }), null);
  assert.equal(judgeVariant({ ...offer, attributes: match(offer.title.replace('256', '128')) }), null);
  assert.equal(phoneColor('Lilac', 'a57'), 'violet');
  assert.equal(phoneColor('Dark Blue', 'iphone 17'), 'dark blue');
});

test('Qwen cannot confirm a model guess without validated model and storage spans', () => {
  const a = { attributes: match('Samsung Galaxy A57 8/256 GB Gray') };
  const b = { attributes: match('Samsung Galaxy A57 8/128 GB Gray') };
  assert.deepEqual(reviewedOutcome(a, b, 'same', []), { conflicts: ['storage'], result: 'different' });
  assert.equal(reviewedOutcome(a, a, 'same', [{ field: 'model', aValue: 'a57', bValue: 'a57' }]).result, 'review');
  assert.equal(reviewedOutcome(a, a, 'same', [
    { field: 'model', aValue: 'a57', bValue: 'a57' }, { field: 'storage', aValue: '256', bValue: '256' },
  ]).result, 'same');
});

test('cross-store history keeps real intraday readings and leaves an unavailable daily close blank', (t) => {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  const title = 'Samsung Galaxy A57 8/256 GB Navy New';
  const raw = { store: 'Asaxiy', seller_id: 'Asaxiy', external_product_id: 'judge-navy', variant_id: '256-navy',
    title, product_url: navy.urls[0], payment_type: 'cash', price_uzs: 6_000_000,
    observed_at: '2026-11-29T10:00:00+05:00', stock_status: 'in_stock' };
  db.import([raw, { ...raw, observed_at: '2026-12-01T10:00:00+05:00' },
    { ...raw, stock_status: 'out_of_stock', observed_at: '2026-12-01T15:00:00+05:00' }], 'collected', '2026-12-03T00:00:00+05:00');
  const rows = crossStoreHistory(db, db.catalog()[0].offers);
  assert.equal(rows[0].daily.length, 1);
  assert.equal(rows[0].daily[0].day, '2026-11-29');
  assert.equal(rows[0].intraday.length, 1);
  assert.equal(rows[0].lastStock, 'out_of_stock');
  assert.equal(rows[0].count, 2);
});
