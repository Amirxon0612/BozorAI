import { request as httpsRequest } from 'node:https';
import { readdir, open } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { sources, loadCatalog } from './catalog.mjs';
import { validateObservation } from './market.mjs';
import { publicIPv4 } from './public-network.mjs';
import { parseInput } from './importer.mjs';

const registry = 'https://napp.uz/oz/news/register-of-electronic-commerce-operators';
const rules = {
  uzum: { status: 'unconfigured', reason: 'Connect an authorized feed or enable the approved public listing reader.' },
  yandex: { status: 'closed', reason: 'Market Yandex Go in Uzbekistan closed on 10 Nov 2026.', documentation: registry },
  wb: { status: 'restricted', reason: 'Storefront denied automated access. An authorized shopper feed is needed.',
    documentation: 'https://seller.wildberries.ru/instructions/en/uz/material/wbapi-how-to-work-uz' },
  ozon: { status: 'restricted', reason: 'Storefront returned an access challenge. No authorized feed is connected.',
    documentation: 'https://dev.ozon.ru/news/787-Vazhnye-izmeneniia-v-metodakh-otchetov-Seller-API/' },
  amazon: { status: 'license_required', reason: 'Connect a feed licensed for durable price history. Prices are kept in USD.',
    documentation: 'https://affiliate-program.amazon.com/help/operating/policies' },
};

export async function approvedJSON(value, token, allowlist) {
  const uri = new URL(value);
  if (uri.protocol !== 'https:' || uri.username || uri.password || uri.port || !allowlist.includes(uri.hostname) ||
      !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(uri.hostname) || /\.(?:local|internal|localhost)$/i.test(uri.hostname)) {
    throw new Error('The feed host is not approved for HTTPS.');
  }
  const address = await publicIPv4(uri.hostname);
  return new Promise((resolve, reject) => {
    const req = httpsRequest(uri, {
      family: 4, signal: AbortSignal.timeout(12_000), headers: { accept: 'application/json',
        'cache-control': 'no-cache', ...(token ? { authorization: 'Bearer ' + token } : {}) },
      lookup(_host, options, callback) { callback(null, options.all ? [{ address, family: 4 }] : address, 4); },
    }, (res) => {
      if (res.statusCode !== 200 || !res.headers['content-type']?.includes('application/json')) {
        res.resume();
        reject(new Error('Feed returned HTTP ' + res.statusCode + ' or non-JSON. Redirects are disabled.'));
        return;
      }
      const chunks = [];
      let length = 0;
      res.on('data', (chunk) => {
        length += chunk.length;
        if (length > 512_000) req.destroy(new Error('Feed response exceeds 512 KB.'));
        else chunks.push(chunk);
      });
      res.on('error', reject);
      res.on('end', () => {
        try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { reject(new Error('Feed returned invalid JSON.')); }
      });
    });
    req.on('error', reject);
    req.end();
  });
}

export function marketRow(observation, target) {
  const source = sources.find((item) => item.id === target.source);
  const actualTitle = observation.title || target.title;
  const details = target.title.normalize('NFC');
  const capacity = details.match(/\b(?:(\d{1,2})[/ ]+)?(128|256|512|1024)\s*GB\b/i);
  return {
    store: source.name, seller_id: observation.seller, external_product_id: target.id, variant_id: target.sku,
    product_url: target.url, title: actualTitle, price: observation.rawPrice ?? observation.listing, currency: observation.currency,
    reference_price: observation.reference, shipping: observation.delivery ?? null,
    payment_type: 'cash', stock_status: observation.stock ?? (observation.kind === 'verified_cart' ? 'in_stock' : 'unknown'),
    observed_at: observation.observedAt, city: observation.city, context: observation.context,
    ...(observation.merchant && {
      spec_text: observation.merchant.spec_text, campaign_start: observation.merchant.campaign_start,
      campaign_source: observation.merchant.campaign_source, displayed_discount_percent: observation.merchant.displayed_discount_percent,
      region: observation.merchant.region, region_basis: observation.merchant.region_basis, evidence_hash: observation.merchant.evidence_hash,
      condition: observation.merchant.condition, bundle: observation.merchant.bundle, manufacturer_part_number: observation.merchant.manufacturer_part_number,
      canonical_offer_id: observation.merchant.canonical_offer_id, canonical_basis: observation.merchant.canonical_basis,
    }),
    evidence: [observation.evidence, observation.eta ? 'Quoted delivery date ' + observation.eta : null].filter(Boolean).join(' · '),
    attributes_json: { storage: capacity?.[2], ram: capacity?.[1],
      color: /· oq ·/u.test(details) ? 'white' : /· ko‘k ·/u.test(details) ? 'blue' : undefined },
  };
}

export function createCollector(db, env) {
  const targets = loadCatalog(env);
  const allowlist = (env.BOZORAI_FEED_HOSTS || '').split(',').map((value) => value.trim().toLowerCase()).filter(Boolean);
  const interval = Math.max(15, Math.min(1440, Number(env.BOZORAI_COLLECTION_MINUTES) || 30));
  const drop = env.BOZORAI_DROP_FOLDER ? resolve(env.BOZORAI_DROP_FOLDER) : null;
  const sourceList = [...sources, { id: 'drop', name: 'Merchant drop folder' }];
  const publicUzum = env.BOZORAI_OFFLINE !== '1' && env.BOZORAI_UZUM_PUBLIC === '1';
  const feed = (id, key) => env.BOZORAI_OFFLINE !== '1' ? env[id.toUpperCase() + '_FEED_' + key] : undefined;
  const configured = (id) => id === 'drop' ? Boolean(drop) : id !== 'yandex' && Boolean(feed(id, 'URL') || id === 'uzum' && publicUzum);
  let running = false;
  let timer;
  let last = Date.parse(db.record('collection')?.lastAttempt ?? '') || 0;
  const rows = () => sourceList.map((source) => ({
    ...source, ...rules[source.id], ...(db.record('source-' + source.id) || {}),
    type: source.id === 'drop' ? 'drop' : feed(source.id, 'URL') ? 'feed' : 'adapter',
    configured: configured(source.id), documentation: rules[source.id]?.documentation ?? null,
  }));

  function failed(key, previous, attemptedAt, error) {
    const failures = (previous?.failures ?? 0) + 1;
    const nextRetry = new Date(Date.now() + Math.min(6 * 60, interval * 2 ** Math.min(5, failures - 1)) * 60_000).toISOString();
    db.setRecord(key, { ...previous, status: 'failed', reason: String(error.message).slice(0, 250), lastAttempt: attemptedAt, failures, nextRetry });
  }

  async function collectDrop(key, attemptedAt) {
    const files = (await readdir(drop, { withFileTypes: true })).filter((file) => file.isFile() && /\.(csv|json)$/i.test(file.name))
      .sort((a, b) => a.name.localeCompare(b.name));
    const receipts = [];
    const rejected = [];
    let accepted = 0;
    let duplicates = 0;
    let lastCapture = null;
    for (const file of files.slice(0, 200)) {
      try {
        const handle = await open(join(drop, file.name), 'r');
        let content;
        try {
          const bytes = Buffer.alloc(1_048_577);
          const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0);
          if (bytesRead >= bytes.length) throw new Error('File exceeds 1 MiB.');
          content = bytes.subarray(0, bytesRead);
        } finally { await handle.close(); }
        const hash = createHash('sha256').update(content).digest('hex');
        if (db.record('drop-' + hash)) continue;
        const format = file.name.split('.').at(-1).toLowerCase();
        const items = parseInput(content.toString('utf8'), format);
        const result = db.import(items, 'imported', attemptedAt);
        const receipt = { name: file.name, hash, count: result.inserted, duplicates: result.duplicates, errors: result.errors, receivedAt: attemptedAt };
        if (result.inserted || result.duplicates) {
          db.setRecord('drop-' + hash, receipt);
          const times = items.flatMap((row, index) => result.errors.some((error) => error.row === index + 1) ? [] : [new Date(row.observed_at).toISOString()]);
          lastCapture = [...times, lastCapture].filter(Boolean).sort().at(-1);
        }
        if (result.errors.length) rejected.push(file.name + ' · ' + result.errors[0].message);
        receipts.push(receipt);
        accepted += result.inserted;
        duplicates += result.duplicates;
      } catch (error) { rejected.push(file.name + ' · ' + error.message); }
    }
    if (rejected.length && !accepted && !duplicates) throw new Error(rejected[0]);
    const previous = db.record(key);
    db.setRecord(key, { status: 'observed', lastAttempt: attemptedAt, lastSuccess: attemptedAt,
      lastCapture: lastCapture ?? previous?.lastCapture ?? null, accepted, total: (previous?.total ?? previous?.accepted ?? 0) + accepted,
      duplicate: duplicates,
      receipts: receipts.length ? receipts.slice(-10) : previous?.receipts ?? [], errors: rejected, failures: 0,
      reason: rejected[0] ?? (receipts.length ? 'Merchant files processed.' : 'No new merchant files.') });
  }

  async function collect(source) {
    const selected = targets.filter((item) => item.source === source.id);
    const attemptedAt = new Date().toISOString();
    const key = 'source-' + source.id;
    const previous = db.record(key);
    if (Date.parse(previous?.nextRetry) > Date.now()) return;
    const diagnostics = [];
    try {
      if (source.id === 'drop') { await collectDrop(key, attemptedAt); return; }
      let readings;
      if (!selected.length) throw new Error('Configure exact product variants for this source.');
      if (feed(source.id, 'URL')) {
        const result = await approvedJSON(feed(source.id, 'URL'), feed(source.id, 'TOKEN'), allowlist);
        if (!Array.isArray(result?.observations) || result.observations.length > 200) throw new Error('The feed must return an observations array.');
        readings = result.observations.map((value) => ({ ...value, kind: 'authorized_feed' }));
      } else {
        const { renderUzum } = await import('./browser.mjs');
        readings = await renderUzum(selected, (id, reason) => diagnostics.push(id + ' · ' + reason));
      }
      const sanitized = readings.flatMap((row) => {
        const target = selected.find((item) => item.id === row.target);
        const verified = target && validateObservation(row, target, source);
        if (!verified || Date.parse(verified.observedAt) < Date.now() - 60 * 60_000) return [];
        return [marketRow({ ...verified, rawPrice: row.rawPrice, stock: row.stock,
          merchant: row.kind === 'authorized_feed' ? row : null }, target)];
      });
      if (!sanitized.length) throw new Error(diagnostics[0] ?? 'No current price was verified.');
      const result = db.import(sanitized, 'collected');
      if (!result.inserted && !result.duplicates) throw new Error('Every observation failed data validation.');
      db.setRecord(key, { status: 'observed', reason: 'Exact price observations validated.', lastRun: attemptedAt, failures: 0,
        lastAttempt: attemptedAt, lastSuccess: sanitized.map((row) => row.observed_at).sort().at(-1), accepted: result.inserted,
        duplicate: result.duplicates, errors: result.errors.length + diagnostics.length });
    } catch (error) {
      failed(key, previous, attemptedAt, error);
    }
  }

  async function run() {
    if (running) return { started: false, reason: 'A collection run is already active.' };
    const enabled = sourceList.filter(({ id }) => configured(id));
    if (!enabled.length) return { started: false, reason: 'No authorized collector is configured. See the source setup guide.' };
    if (Date.now() - last < interval * 60_000 && !drop) return { started: false, reason: 'Rate limit: the next run is available after the collection interval.' };
    running = true;
    last = Date.now();
    db.setRecord('collection', { lastAttempt: new Date(last).toISOString() });
    try { await Promise.all(enabled.filter(({ id }) => id === 'drop' || Date.now() - Date.parse(db.record('source-' + id)?.lastAttempt ?? 0) >= interval * 60_000).map(collect)); }
    finally { running = false; }
    return { started: true, sources: rows() };
  }

  return {
    run, sources: rows,
    state: () => ({ running, enabled: Boolean(timer), interval, configured: sourceList.some(({ id }) => configured(id)),
      lastAttempt: last ? new Date(last).toISOString() : null }),
    toggle(value) {
      if (!value && timer) { clearInterval(timer); timer = null; }
      if (value && !timer && sourceList.some(({ id }) => configured(id))) {
        timer = setInterval(() => void run(), interval * 60_000).unref();
      }
      return Boolean(timer);
    },
    close() { if (timer) clearInterval(timer); },
  };
}
