import assert from 'node:assert/strict';
import { createModels, cosine } from '../src/models.mjs';
import { openDatabase } from '../src/database.mjs';
import { makeDemo } from '../src/demo.mjs';
import { dailyPrices, defaults } from '../src/evidence.mjs';

const choice = process.argv[2] || 'all';
if (!['all', 'matching', 'forecast'].includes(choice)) throw new Error('Select matching, forecast or all.');
const db = openDatabase(':memory:');
const models = createModels();
try {
  await models.discover();
  if (choice !== 'forecast') {
    const [uz, ru, variant] = await models.embed(db, [
      { title: 'Samsung Galaxy A56 8/256 GB qora' }, { title: 'Самсунг Галакси A56 8/256 ГБ чёрный' },
      { title: 'Samsung Galaxy A56 8/128 GB black' },
    ]);
    assert.equal(uz.length, 1024);
    assert.ok(Math.abs(cosine(uz, uz) - 1) < 0.0001);
    console.log('PASS BGE-M3 · 1,024 normalized dimensions · diagnostic cosine', cosine(uz, ru).toFixed(4),
      'same variant and', cosine(uz, variant).toFixed(4), 'different storage. Use attribute guards.');
  }
  if (choice !== 'matching') {
    const result = db.import(makeDemo(), 'synthetic', '2026-12-02T12:00:00Z', { fixture: true });
    assert.equal(result.errors.length, 0);
    const offer = db.catalog().find((item) => item.title === 'Logitech MX Master 3S').offers.find((item) => item.store === 'Juniper Market');
    const forecast = await models.forecast(db, offer.offerId, dailyPrices(db.history(offer.offerId)), offer, defaults);
    assert.equal(forecast.status, 'ready', forecast.reason || forecast.status);
    assert.equal(forecast.points.length, 7);
    assert.ok(forecast.points.every(({ p10, p50, p90 }) => 0 < p10 && p10 <= p50 && p50 <= p90));
    console.log('PASS Chronos-Bolt-Small · 7 days, P10 / P50 / P90 · synthetic fixture backtest', JSON.stringify(forecast.backtest));
  }
  console.log(JSON.stringify(models.statuses(), null, 2));
} finally {
  models.close();
  db.close();
}
