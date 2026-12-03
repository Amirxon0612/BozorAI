import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as settled } from 'node:timers/promises';
import { hourlyPrices } from '../src/hourly-prices.mjs';

test('hourly monitoring retries failed sellers, retains their reading and resumes the saved schedule', async (t) => {
  const start = Date.UTC(2026, 11, 3, 12);
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: start });
  const store = new Map();
  const offers = ['working', 'unavailable', 'import'].map((offerId) => ({
    offerId, observedAt: new Date(start - 600_000).toISOString(), price: 12300,
  }));
  const db = { record: (k) => store.get(k), setRecord: (k, v) => store.set(k, v), catalog: () => [{ offers }] };
  const checked = [];
  const shop = {
    canRefresh: (row) => row.offerId !== 'import',
    async refresh(row) {
      checked.push(row.offerId);
      if (row.offerId === 'unavailable') throw Error('Offline');
      row.observedAt = new Date().toISOString();
      return true;
    },
  };
  const hourly = hourlyPrices(db, shop);
  hourly.start();
  t.mock.timers.tick(0);
  await settled();
  assert.deepEqual(checked, ['working', 'unavailable']);
  assert.equal(hourly.status(offers[1]).failed, true);
  assert.equal(hourly.status(offers[1]).stale, true);
  assert.equal(offers[1].price, 12300);
  assert.equal(offers[1].observedAt, new Date(start - 600_000).toISOString());
  assert.equal(Date.parse(hourly.scheduleInfo().nextAt), start + 3_600_000);
  hourly.close();
  t.mock.timers.tick(600_000);
  const resumed = hourlyPrices(db, shop);
  resumed.start();
  t.mock.timers.tick(2_999_999);
  assert.equal(checked.length, 2);
  t.mock.timers.tick(1);
  await settled();
  assert.deepEqual(checked, ['working', 'unavailable', 'working', 'unavailable']);
  assert.equal(resumed.status(offers[0]).stale, false);
  assert.equal(resumed.status(offers[2]).supported, false);
  resumed.close();
  t.mock.timers.tick(3_600_000);
  assert.equal(checked.length, 4);
});
