import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { openDatabase } from './database.mjs';
import { demoNames, fixtureEvaluation, makeDemo } from './demo.mjs';
import { anomalyAnalysis, dailyPrices, defaults, discountAnalysis, forecastInput, localDay, moveDay } from './evidence.mjs';
import { identityEvidence, lexicalScore, matchPair, normalized } from './identity.mjs';
import { parseInput, parseWorkbook, templateCSV, uid } from './importer.mjs';
import { cosine, createModels } from './models.mjs';
import { createCollector, marketRow } from './collection.mjs';
import { hourlyPrices } from './hourly-prices.mjs';
import { createVariants } from './variants.mjs';
import { loadCatalog, sources as marketplaces } from './catalog.mjs';
import { verifiedCaptures } from './verified-captures.mjs';
import { createShop } from './shop.mjs';
import { createWatchlist } from './watchlist.mjs';
import { shops } from './shop-network.mjs';
import { createAnalyst } from './analyst.mjs';
import { createAdminAuth } from './admin-auth.mjs';
import { createDiscountChecker } from './discount-checker.mjs';
import { createShopComparison } from './shop-comparison.mjs';
import { createJudgeTools, replayJudgeSnapshot } from './judge.mjs';

const json = (body, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
const missing = (reason = 'Record not found.') => json({ error: reason }, 404);
const conf = (env, key, fallback, min, max) => {
  const value = env[key] ? Number(env[key]) : fallback;
  if (!Number.isFinite(value) || value < min || value > max || Number.isInteger(fallback) && !Number.isInteger(value)) {
    throw new Error(key + ' is out of range.');
  }
  return value;
};

function trimmedOffer(offer) {
  return {
    offerId: offer.offerId, listingId: offer.listingId, store: offer.store, seller: offer.seller,
    title: offer.title, variant: offer.variant, external: offer.external, attributes: offer.attributes,
    price: offer.price, reference: offer.reference, shipping: offer.shipping, currency: offer.currency,
    payment: offer.payment, stock: offer.stock, observedAt: offer.observedAt, receivedAt: offer.receivedAt,
    city: offer.city, context: offer.context, provenance: offer.provenance, url: offer.url, key: offer.key,
  };
}

function offerSort(items) {
  return [...items].sort((a, b) => {
    const key = (item) => !item.price || item.stock === 'out_of_stock' ? 2 : item.payment === 'installment' ? 1 : 0;
    return key(a) - key(b) || a.currency.localeCompare(b.currency) ||
      (a.city || '').localeCompare(b.city || '') || (a.price ?? Infinity) - (b.price ?? Infinity) ||
      a.observedAt.localeCompare(b.observedAt);
  });
}

function productCard(product) {
  const offers = offerSort(product.offers.map(trimmedOffer));
  const usual = offers.filter((offer) => offer.currency === 'UZS' && offer.payment === 'cash' && !offer.city &&
    offer.stock === 'in_stock' && offer.price);
  const verifiedTotals = usual.filter((offer) => offer.shipping != null);
  return {
    id: product.id, title: product.title, offers, best: usual[0]?.offerId ?? null,
    bestTotal: verifiedTotals.sort((a, b) => a.price + a.shipping - b.price - b.shipping)[0]?.offerId ?? null,
    storeCount: new Set(offers.map((offer) => offer.store)).size,
    latest: offers.map((offer) => offer.observedAt).sort().at(-1),
  };
}

function selectProducts(db, query = '', store = '') {
  const words = normalized(query).split(/\s+/).filter(Boolean);
  return db.catalog().filter((product) => product.offers.some((offer) => !store || offer.store === store) &&
    words.every((part) => normalized(product.title + ' ' + product.offers.map((offer) => [
      offer.title, offer.external, offer.variant, ...Object.values(offer.attributes),
    ].join(' ')).join(' ')).includes(part))).map(productCard);
}

function fixedIndex(products, db, mode) {
  const eligible = products.flatMap((product) => {
    const candidate = product.offers.find((offer) => mode === 'demo' ?
      offer.store === demoNames[0] && offer.payment === 'cash' : offer.city === 'tashkent' && offer.provenance === 'collected');
    return candidate ? [candidate] : [];
  }).slice(0, 8);
  const baskets = eligible.map((offer) => new Map(dailyPrices(db.history(offer.offerId)).map(({ day, price }) => [day, price])));
  const days = [...(baskets[0]?.keys() || [])].filter((day) => baskets.every((basket) => basket.has(day))).slice(-90);
  const totals = days.map((day) => baskets.reduce((sum, basket) => sum + basket.get(day), 0));
  return { size: eligible.length, days: days.length, base: days[0] ?? null,
    latest: totals.length ? 100 * totals.at(-1) / totals[0] : null };
}

export function createWorkbench(env) {
  const asOf = env.BOZORAI_DEMO_AS_OF || '2026-12-02';
  const fixture = makeDemo(asOf);
  const demoPath = resolve(env.BOZORAI_DEMO_DB || 'data/demo-pilot-v2-' + asOf.replaceAll('-', '') + '.sqlite');
  const observedPath = resolve(env.BOZORAI_OBSERVED_DB || 'data/observed.sqlite');
  if (demoPath.toLowerCase() === observedPath.toLowerCase()) throw new Error('Demo and observed storage must use separate files.');
  const demo = openDatabase(demoPath);
  const observed = openDatabase(observedPath);
  if (demo.record('dataset-mode') === 'observed' || observed.record('dataset-mode') === 'synthetic') {
    throw new Error('An existing database belongs to a different dataset.');
  }
  demo.setRecord('dataset-mode', 'synthetic');
  observed.setRecord('dataset-mode', 'observed');
  if (!demo.hasData()) {
    const report = demo.import(fixture, 'synthetic', asOf + 'T12:00:00Z', { fixture: true });
    if (report.errors.length) throw new Error('Demo fixture rows failed validation.');
    demo.setRecord('asOf', asOf);
  }
  const seedPath = new URL('./observed-bootstrap.json', import.meta.url);
  const savedSnapshot = existsSync(seedPath) ? readFileSync(seedPath, 'utf8') : '[]';
  const snapshotKey = 'capture-bootstrap-' + uid(savedSnapshot);
  if (env.BOZORAI_SKIP_SNAPSHOT !== '1' && !observed.record(snapshotKey)) {
    const targets = loadCatalog();
    const seed = JSON.parse(savedSnapshot);
    const captures = [...verifiedCaptures, ...seed].flatMap((row) => {
      const target = targets.find((item) => item.id === row.target);
      return target ? [marketRow(row, target)] : [];
    });
    observed.import(captures, 'collected');
    observed.setRecord(snapshotKey, { ranAt: new Date().toISOString() });
  }
  const judgeSeed = new URL('./judge-replay.json', import.meta.url);
  if (env.BOZORAI_SKIP_SNAPSHOT !== '1' && existsSync(judgeSeed)) {
    const input = readFileSync(judgeSeed, 'utf8');
    const key = 'judge-replay-' + uid(input);
    if (!observed.record(key)) {
      replayJudgeSnapshot(observed, JSON.parse(input));
      observed.setRecord(key, true);
    }
  }
  const collector = createCollector(observed, env);
  const shopSearch = createShop(observed, env.BOZORAI_SHOP_CATALOG_EXPORT);
  const offline = env.BOZORAI_OFFLINE === '1';
  const hourly = hourlyPrices(observed, shopSearch, offline);
  const variants = {
    observed: createVariants(observed, shopSearch, hourly, { demo: false, offline }),
    demo: createVariants(demo, shopSearch, hourly, { demo: true, offline: true }),
  };
  const checkDiscount = createDiscountChecker(shopSearch, env);
  const compareShop = createShopComparison(shopSearch, env);
  const judges = createJudgeTools(env, shopSearch);
  const watchlist = createWatchlist(observed, shopSearch.refresh);
  const models = createModels(env);
  void models.discover();
  const config = {
    ...defaults, discountDays: conf(env, 'BOZORAI_DISCOUNT_WINDOW', defaults.discountDays, 3, 90),
    minimumDiscountDays: conf(env, 'BOZORAI_DISCOUNT_MIN_DAYS', defaults.minimumDiscountDays, 2, 90),
    referenceGap: conf(env, 'BOZORAI_REFERENCE_GAP', defaults.referenceGap, 0.01, 4),
    maxSaving: conf(env, 'BOZORAI_HISTORICAL_SAVING', defaults.maxSaving, 0, 0.9),
    anomalyChanges: conf(env, 'BOZORAI_ANOMALY_MIN_CHANGES', defaults.anomalyChanges, 3, 30),
    anomalyMovement: conf(env, 'BOZORAI_ANOMALY_MOVEMENT', defaults.anomalyMovement, 0.02, 1),
    anomalyZ: conf(env, 'BOZORAI_ANOMALY_Z', defaults.anomalyZ, 1, 12),
    minimumForecastDays: conf(env, 'BOZORAI_FORECAST_MIN_DAYS', defaults.minimumForecastDays, 7, 120),
    forecastHorizon: conf(env, 'BOZORAI_FORECAST_HORIZON', defaults.forecastHorizon, 1, 28),
  };
  const initial = () => ['observed', 'demo'].includes(env.BOZORAI_MODE) ? env.BOZORAI_MODE : observed.hasData() ? 'observed' : 'demo';
  const benchmark = fixtureEvaluation();

  function sourceStates(mode, products, now) {
    const all = products.flatMap(({ offers }) => offers);
    if (mode === 'demo') return demoNames.map((name) => {
      const offers = all.filter((offer) => offer.store === name);
      return { name, status: 'synthetic', count: offers.length, lastSuccess: offers.map((offer) => offer.observedAt).sort().at(-1),
        reason: 'Fictional store, deterministic dataset.' };
    });
    const feeds = collector.sources().map((source) => {
      const direct = all.filter((offer) => offer.store === source.name && offer.provenance === 'collected');
      const lastSuccess = [source.lastSuccess, ...direct.map((offer) => offer.observedAt)].filter(Boolean).sort().at(-1);
      const age = lastSuccess ? Date.parse(now) - Date.parse(lastSuccess) : null;
      const captureAfterFailure = source.status === 'failed' && lastSuccess > source.lastAttempt;
      const sourceState = lastSuccess && (source.status === 'unconfigured' || captureAfterFailure) ? 'observed' : source.status;
      const status = age != null && age > 3_600_000 && sourceState === 'observed' ? 'stale' : sourceState;
      return { ...source, status, lastSuccess, count: direct.length,
        reason: status === 'observed' && !source.lastSuccess ? 'Verified public listing and cart captures. Enable a source for repeat collection.' : source.reason };
    });
    const retailers = shops.map((source) => {
      const offers = all.filter((offer) => offer.store === source.name && offer.provenance === 'collected');
      const lastSuccess = offers.map((offer) => offer.observedAt).sort().at(-1);
      return { id: source.id, name: source.name, count: offers.length, lastSuccess,
        status: !lastSuccess ? 'unconfigured' : Date.parse(now) - Date.parse(lastSuccess) > 3_600_000 ? 'stale' : 'observed',
        reason: 'Consumer searches refresh matching retailer product pages and save the readings here.' };
    });
    return [...retailers, ...feeds];
  }

  function offerData(db, id) {
    const rows = db.history(id);
    const current = rows.at(-1);
    if (!current) return null;
    const series = dailyPrices(rows);
    const discount = discountAnalysis(current, rows, config);
    const anomaly = anomalyAnalysis(series.filter((point) => point.observedAt <= current.observedAt), config);
    const hasCurrent = series.at(-1)?.day === localDay(current.observedAt) && current.stock !== 'out_of_stock';
    if (!hasCurrent) anomaly.status = 'insufficient_history';
    anomaly.id = uid('anomaly', current.key, config.anomalyChanges, config.anomalyMovement, config.anomalyZ);
    if (discount.status === 'reference_price_discrepancy') db.setRecord(discount.id, discount);
    if (anomaly.status === 'unusual_price_change') db.setRecord(anomaly.id, { ...anomaly, provenance: current.provenance });
    const forecast = forecastInput(series, config);
    const intraday = rows.filter((point) => point.price > 0 && point.stock !== 'out_of_stock' &&
      Date.parse(point.observedAt) >= Date.parse(current.observedAt) - 86_400_000)
      .slice(-144).map(({ observedAt, price }) => ({ observedAt, day: localDay(observedAt), price, count: 1 }));
    return { current, series, intraday, discount, anomaly,
      forecastCoverage: { count: forecast.recent.length, minimum: config.minimumForecastDays, enough: forecast.enough },
      productId: db.productForOffer(id), rawObservations: rows.slice(-12).reverse().map(({ key, observedAt, receivedAt, rawPrice, price, reference, shipping, stock, provenance, evidence, url }) =>
        ({ key, observedAt, receivedAt, rawPrice, price, reference, shipping, stock, provenance, evidence, url })) };
  }

  async function findMatches(db, url, mode) {
    const listings = db.listings();
    const anchor = listings.find((item) => item.id === url.searchParams.get('anchor')) ??
      listings.find((item) => item.external === 'a56-uz') ?? listings[0];
    const previous = db.decisions();
    if (!anchor) return { listings, pairs: [], decisions: previous, provider: 'Lexical baseline', evaluation: mode === 'demo' ? benchmark : null };
    const decided = new Set(previous.map((item) => item.id));
    const others = listings.filter((item) => item.store !== anchor.store && item.productId !== anchor.productId && !decided.has(matchPair(anchor.id, item.id)))
      .map((item) => ({ item, lexical: lexicalScore(anchor, item) })).sort((a, b) => b.lexical - a.lexical).slice(0, 95);
    let provider = 'Lexical baseline';
    let vectors = null;
    let reason = null;
    if (others.length && url.searchParams.get('provider') === 'ai') {
      try {
        vectors = await models.embed(db, [anchor, ...others.map(({ item }) => item)]);
        provider = 'BAAI/bge-m3';
      } catch (error) { reason = 'BGE-M3 unavailable · ' + error.message; }
    }
    const pairs = others.map(({ item, lexical }, index) => ({
      id: matchPair(anchor.id, item.id), left: anchor, right: item,
      score: vectors ? Math.max(-1, Math.min(1, cosine(vectors[0], vectors[index + 1]))) : lexical,
      ...identityEvidence(anchor, item),
    })).filter((pair) => pair.score >= (vectors ? 0.42 : 0.3)).sort((a, b) => b.score - a.score).slice(0, 8);
    return { anchor, listings, pairs, decisions: previous, provider, reason, evaluation: mode === 'demo' ? benchmark : null };
  }

  const analyst = createAnalyst({ env, shopSearch, collector, judges, sourceSummary: (mode, products, now) => sourceStates(mode, products, now) });
  const admin = createAdminAuth(env);
  return {
    startWatchlist() {
      hourly.start();
      if (!offline) watchlist.start();
      if (env.BOZORAI_COLLECTION_AUTO === '1') collector.toggle(true);
      judges.start(observed);
    },
    close() { hourly.close(); judges.close(); watchlist.close(); models.close(); collector.close(); demo.close(); observed.close(); },
    async handle(request) {
      const url = new URL(request.url);
      const path = url.pathname;
      const mode = ['demo', 'observed'].includes(url.searchParams.get('mode')) ? url.searchParams.get('mode') : initial();
      const db = mode === 'demo' ? demo : observed;
      const now = new Date().toISOString();
      if (request.method === 'POST' && (request.headers.get('sec-fetch-site') === 'cross-site' ||
          request.headers.has('origin') && request.headers.get('origin') !== url.origin)) return json({ error: 'Local origin is required.' }, 403);
      try {
        if (path.startsWith('/api/admin/')) return await admin.handle(request, path.slice('/api/admin/'.length));
        const operator = admin.authenticated(request);
        const restricted = /^\/api\/(?:imports|import-template\.csv|collection\/.*|matches\/(?:decision|review)|system\/status|analyst\/(?:status|cases(?:\/.*)?|extract))$/.test(path) ||
          request.method === 'POST' && path.startsWith('/api/analyst/');
        if (restricted && !operator) return json({ error: 'Administrator hisobiga kiring.' }, 401);
        if (path.startsWith('/api/analyst/')) {
          if (request.method === 'POST' && !request.headers.get('content-type')?.startsWith('application/json')) return json({ error: 'JSON kutilmoqda.' }, 415);
          if (request.headers.get('sec-fetch-site') === 'cross-site') return json({ error: 'Local origin is required.' }, 403);
          return await analyst(request, url, db, mode, now, operator);
        }
        if (request.method === 'GET') {
          if (path === '/api/health') return json({ ok: true, mode, initial: initial() });
          if (path === '/api/shop/marketplaces') return json({ stores: [...shopSearch.marketplaces,
            ...marketplaces.filter((m) => !shopSearch.marketplaces.some((s) => s.id === m.id)).map(({ id, name }) => ({ id, name, count: 0 }))] });
          if (path === '/api/variants' || path === '/api/variants/details') {
            if (request.headers.get('sec-fetch-site') === 'cross-site') return json({ error: 'Local origin is required.' }, 403);
            if (path.endsWith('/details')) {
              const ids = [...new Set(url.searchParams.getAll('id'))];
              if (ids.length > 32 || ids.some((id) => !/^[a-f0-9]{24}$/.test(id))) return json({ error: 'Invalid selection.' }, 400);
              return json({ items: variants[mode].details(ids), schedule: mode === 'demo' ? { enabled: false } : hourly.scheduleInfo() });
            }
            const q = (url.searchParams.get('q') ?? '').trim();
            if (q.length < 2 || q.length > 500) return json({ error: 'Mahsulot nomini kiriting.' }, 400);
            return json({ items: await variants[mode].search(q, url.searchParams.get('family') === '1') });
          }
          if (path === '/api/shop/catalog') {
            if (request.headers.get('sec-fetch-site') === 'cross-site') return json({ error: 'Local origin is required.' }, 403);
            const filters = Object.fromEntries(['view', 'term', 'category', 'brand', 'source', 'page', 'min', 'max', 'sort']
              .map((key) => [key, url.searchParams.get(key)]));
            return json(shopSearch.directory(filters));
          }
          if (path === '/api/shop/previews') {
            if (request.headers.get('sec-fetch-site') === 'cross-site') return json({ error: 'Local origin is required.' }, 403);
            if (env.BOZORAI_OFFLINE === '1') return json({ items: [] });
            const urls = [...new Set(url.searchParams.getAll('url'))];
            if (!urls.length || urls.length > 4 || urls.some((value) => value.length > 500)) return json({ error: 'Takliflarni qayta tanlang.' }, 400);
            const items = await shopSearch.previews(urls);
            return items ? json({ items }) : json({ error: 'Tekshirish band.' }, 503);
          }
          if (path === '/api/shop/history') {
            if (request.headers.get('sec-fetch-site') === 'cross-site') return json({ error: 'Local origin is required.' }, 403);
            const ids = [...new Set(url.searchParams.getAll('offer'))];
            if (ids.length < 2 || ids.length > 12 || ids.some((id) => !/^[a-f0-9]{24}$/.test(id))) {
              return json({ error: 'Taqqoslash uchun mos takliflarni tanlang.' }, 400);
            }
            const series = shopSearch.history(ids);
            return series ? json({ series }) : missing('Ushbu takliflar bitta variantga tegishli emas.');
          }
          if (path === '/api/shop/search') {
            if (request.headers.get('sec-fetch-site') === 'cross-site') return json({ error: 'Local origin is required.' }, 403);
            if (env.BOZORAI_OFFLINE === '1') return json({ error: 'Jonli qidiruv o‘chirilgan. Saqlangan takliflarni «Mahsulotlar»dan toping.' }, 503);
            return json(await shopSearch.query(url.searchParams.get('q')));
          }
          if (path === '/api/watchlist') return json({ items: watchlist.list() });
          if (path === '/api/import-template.csv') return new Response(templateCSV, {
            headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="bozorai-import.csv"' },
          });
          if (path === '/api/system/status') {
            await models.discover();
            return json({ mode, now, models: models.statuses(), sources: sourceStates(mode, selectProducts(db), now), collection: collector.state() });
          }
          if (path === '/api/products') return json({
            products: selectProducts(db, url.searchParams.get('q') || '', url.searchParams.get('store') || ''),
            stores: [...new Set(db.listings().map((item) => item.store))], mode,
          });
          if (path === '/api/overview') {
            const products = selectProducts(db);
            const alerts = [];
            const changes = [];
            for (const product of products) for (const offer of product.offers) {
              const data = offerData(db, offer.offerId);
              const { discount, anomaly, series, current } = data;
              if (discount.status === 'reference_price_discrepancy') alerts.push({ ...discount, kind: 'discount', productId: product.id, offerId: offer.offerId, title: product.title, store: offer.store, currency: offer.currency });
              if (anomaly.status === 'unusual_price_change') alerts.push({ ...anomaly, kind: 'movement', productId: product.id, offerId: offer.offerId, title: product.title, store: offer.store, currency: offer.currency });
              if (series.length >= 2 && current.stock !== 'out_of_stock' && series.at(-1).day === localDay(current.observedAt) &&
                  series.at(-2).day === moveDay(series.at(-1).day, -1)) {
                const change = (series.at(-1).price - series.at(-2).price) / series.at(-2).price;
                if (change) changes.push({ title: product.title, store: offer.store, change });
              }
            }
            const featured = products.find((item) => item.title === 'Logitech MX Master 3S') ??
              products.find((item) => item.offers.some((offer) => offer.city)) ?? products[0];
            const focus = featured?.offers.find((item) => mode === 'demo' ? item.store === demoNames[0] : !item.city) ?? featured?.offers[0];
            const chart = focus && offerData(db, focus.offerId)?.series || [];
            const intraday = mode === 'observed' && focus ? db.history(focus.offerId).filter((row) =>
              row.price > 0 && row.stock !== 'out_of_stock' && localDay(row.observedAt) === localDay(focus.observedAt))
              .slice(-40).map((row) => ({ day: localDay(row.observedAt), observedAt: row.observedAt, price: row.price, count: 1 })) : [];
            return json({ mode, now, asOf: mode === 'demo' ? asOf : localDay(now), counts: { ...db.counts(), products: products.length,
              matched: products.filter((product) => product.storeCount > 1).length, changes: changes.length, alerts: alerts.length },
              featured, focus, chart, intraday, alerts, changes: changes.sort((a, b) => Math.abs(b.change) - Math.abs(a.change)).slice(0, 12),
              index: fixedIndex(products, db, mode), products: products.slice(0, 12), sources: sourceStates(mode, products, now), models: models.statuses() });
          }
          const product = path.match(/^\/api\/products\/([a-f0-9]{24})$/);
          if (product) { const item = db.product(product[1]); return item ? json(productCard(item)) : missing(); }
          const offer = path.match(/^\/api\/offers\/([a-f0-9]{24})$/);
          if (offer) { const item = offerData(db, offer[1]); return item ? json(item) : missing(); }
          if (path === '/api/matches/review') return json(await findMatches(db, url, mode));
        }
        if (request.method === 'POST') {
          if (path === '/api/imports') {
            if (mode !== 'observed') return json({ error: 'Import into the Observed dataset.' }, 409);
            const format = url.searchParams.get('format');
            const type = request.headers.get('content-type') || '';
            const accepted = { csv: 'text/csv', json: 'application/json', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
            if (!Object.hasOwn(accepted, format) || type.split(';')[0].trim().toLowerCase() !== accepted[format]) {
              return json({ error: 'CSV, XLSX yoki JSON faylini tanlang.' }, 415);
            }
            const rows = format === 'xlsx' ? await parseWorkbook(await request.arrayBuffer()) : parseInput(await request.text(), format);
            return json({ ...db.import(rows, 'imported', now), receivedAt: now, provenance: 'imported' });
          }
          if (!request.headers.get('content-type')?.startsWith('application/json')) return json({ error: 'Expected JSON.' }, 415);
          if (path === '/api/shop/discount') return json(await checkDiscount(db, mode, await request.json()));
          if (path === '/api/shop/compare') {
            const body = await request.json();
            if (!body?.offers) return json(await compareShop(body?.query));
            if (!Array.isArray(body.offers) || body.offers.length < 2 || body.offers.length > 4 ||
                new Set(body.offers).size !== body.offers.length || body.offers.some((id) => !/^[a-f0-9]{24}$/.test(id))) {
              return json({ error: '2–4 ta variant tanlang.' }, 400);
            }
            const selected = body.offers.map((id) => db.history(id).at(-1));
            if (selected.some((row) => !row)) return missing();
            return json(await compareShop(null, selected.map((row) => ({ ...row, id: row.offerId, specs: row.attributes,
              specExcerpt: row.specs, method: 'recorded' }))));
          }
          if (path === '/api/watchlist') {
            const value = await request.json();
            if (value?.action === 'save') return json({ items: watchlist.save(value) });
            if (value?.action === 'remove') return json({ items: watchlist.remove(value.offerId) });
            if (value?.action === 'refresh') return env.BOZORAI_OFFLINE === '1' ? json({ error: 'Jonli tekshiruv o‘chirilgan.' }, 503) : json(await watchlist.refresh());
            return json({ error: 'Noto‘g‘ri amal.' }, 400);
          }
          if (path === '/api/collection/run' && mode === 'observed') return json(await collector.run());
          if (path === '/api/collection/periodic' && mode === 'observed') {
            const { enabled } = await request.json();
            if (typeof enabled !== 'boolean') return json({ error: 'Expected a boolean enabled value.' }, 400);
            return json({ enabled: collector.toggle(enabled) });
          }
          if (path === '/api/matches/decision') {
            const { left, right, decision } = await request.json();
            return json(db.review(left, right, decision));
          }
          const predict = path.match(/^\/api\/offers\/([a-f0-9]{24})\/forecast$/);
          if (predict) {
            const item = offerData(db, predict[1]);
            return item ? json(await models.forecast(db, predict[1], item.series, item.current, config)) : missing();
          }
        }
        return missing('Endpoint not available.');
      } catch (error) {
        return json({ error: error instanceof Error ? error.message : 'Request failed.' }, 400);
      }
    },
  };
}
