import assert from 'node:assert/strict';
import test from 'node:test';
import { openDatabase } from '../src/database.mjs';
import { normalizeObservation } from '../src/importer.mjs';
import { createWatchlist } from '../src/watchlist.mjs';

test('watchlist target status requires a recent in-stock reading for the exact saved offer', async (t) => {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  const observedAt = new Date().toISOString();
  const reading = { store: 'Test shop', title: 'Samsung Galaxy A57 8/256 GB Gray', seller_id: 'Main',
    external_product_id: 'A57', variant_id: 'gray-256', price_uzs: 6_000_000, stock_status: 'in_stock', observed_at: observedAt };
  const { offerId } = normalizeObservation(reading, 'collected');
  db.import([reading], 'collected');
  const refresh = (offer, isOpen) => {
    assert.equal(offer.offerId, offerId);
    assert.ok(isOpen());
    db.import([{ ...reading, stock_status: 'out_of_stock',
      observed_at: new Date(Date.parse(observedAt) + 1000).toISOString() }], 'collected');
    return Promise.resolve(true);
  };
  const watchlist = createWatchlist(db, refresh);
  t.after(() => watchlist.close());
  assert.throws(() => watchlist.save({ offerId, target: 0 }));
  assert.throws(() => watchlist.save({ offerId: '0'.repeat(24) }));
  assert.equal(watchlist.save({ offerId, target: 599_900_000 })[0].reached, false);
  assert.equal(watchlist.save({ offerId, target: 600_000_000 })[0].reached, true);
  assert.equal(watchlist.save({ offerId })[0].target, 600_000_000);
  assert.equal(watchlist.list(Date.parse(observedAt) + 3_600_001)[0].reached, false);
  const second = createWatchlist(db, refresh);
  assert.equal(second.list()[0].offerId, offerId);
  const run = watchlist.refresh();
  assert.equal(watchlist.refresh(), run);
  const { checked, items } = await run;
  assert.equal(checked, 1);
  assert.equal(items[0].reached, false);
  assert.equal(watchlist.save({ offerId, target: null })[0].target, null);
  assert.deepEqual(second.remove(offerId), []);
  second.close();
});
