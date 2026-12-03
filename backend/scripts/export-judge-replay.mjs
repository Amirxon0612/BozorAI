import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { openDatabase } from '../src/database.mjs';
import { judgeCatalog, judgeVariant } from '../src/judge.mjs';
import { localDay } from '../src/evidence.mjs';

const source = process.argv[2] || 'data/observed.sqlite';
const output = process.argv[3] || 'backend/src/judge-replay.json';
const db = openDatabase(resolve(source));
try {
  const traces = (db.record('judges-qwen-v1') ?? []).filter((item) => item.fingerprint && item.validationVersion === 'source-span-v2' &&
    item.model === 'Qwen2.5-1.5B-Instruct-Q4_K_M');
  const needed = new Set(traces.flatMap(({ a, b }) => [a.observationKey, b.observationKey]));
  const verified = new Set(judgeCatalog.flatMap((variant) => variant.urls));
  const selected = new Map();
  for (const offer of db.catalog().flatMap(({ offers }) => offers)) {
    if (offer.provenance !== 'collected' || !verified.has(offer.url) || !judgeVariant(offer)) continue;
    const rows = db.history(offer.offerId);
    const dayEnds = new Map(rows.map((row) => [localDay(row.observedAt), row]));
    for (const row of [...dayEnds.values(), ...rows.slice(-24), ...rows.filter((item) => needed.has(item.key))]) {
      const raw = db.raw(row.key);
      if (raw && raw.product_url === offer.url) selected.set(row.key, { receivedAt: row.receivedAt, raw });
    }
  }
  for (const key of needed) if (!selected.has(key)) throw new Error('A Qwen record would be missing its original capture.');
  const readings = [...selected.values()].sort((a, b) => a.raw.observed_at.localeCompare(b.raw.observed_at));
  const capture = db.record('judges-capture-v1');
  const replay = { schema: 'bozorai-live-judge-v1', createdAt: new Date().toISOString(),
    provenance: 'Public retailer pages verified by the configured BozorAI adapters. Original prices and timestamps retained.',
    capture, readings, traces };
  writeFileSync(output, JSON.stringify(replay, null, 2) + '\n');
  console.log('Saved ' + readings.length + ' retailer readings and ' + traces.length + ' actual local model receipts.');
} finally { db.close(); }
