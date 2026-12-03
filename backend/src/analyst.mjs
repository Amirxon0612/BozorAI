import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { uid } from './importer.mjs';
import { localDay, median } from './evidence.mjs';
import { normalized } from './identity.mjs';
import { assess, schemaVersion } from './classifier.mjs';
import { baselineExtraction, createExtractor } from './extractor.mjs';
import { crossStoreHistory, judgeCatalog, judgeObservation, judgeVariant } from './judge.mjs';
import { basketVariant, buildIndex, dailyCash, exclusion, ruleVersions, screenDiscount, screenMovement, screenPromotion, verifiedArea, weeklyIndex } from './pilot-rules.mjs';
import { classifyProduct } from './shop-directory.mjs';

const version = 'bozorai-case-v1';
const law = 'https://lex.uz/docs/-243235';
const idPattern = /^[a-f0-9]{24}$/;
const phone = (id, title, brand, model, storage, color, extra = {}) => ({ id, title, attributes: { brand, model, storage, color, ...extra } });
const observedIndexIds = new Set(['a57-gray-256', 'a57-navy-256', 'a57-violet-256']);
const defaultBasket = {
  observed: { version: 'uz-smartphone-pilot-2', variants: judgeCatalog.filter((item) => observedIndexIds.has(item.id)).map((item) => ({
    ...phone(item.id, item.title, 'samsung', item.model, item.storage, item.color, { ram: item.ram, network: '5g' }),
    networkSource: item.manufacturer,
  })) },
  demo: { version: 'synthetic-smartphone-pilot-1', variants: [
    phone('a56-black-256', 'Samsung Galaxy A56 5G · 8/256 GB · qora', 'samsung', 'a56', '256', 'black', { ram: '8', network: '5g' }),
    phone('iphone16-white-128', 'iPhone 16 · 128 GB · oq', 'apple', 'iphone 16', '128', 'white'),
    phone('redmi14-black-256', 'Redmi Note 14 4G · 8/256 GB · qora', 'xiaomi', 'redmi note 14', '256', 'black', { ram: '8', network: '4g' }),
  ] },
};

function basketConfig(env) {
  if (!env.BOZORAI_BASKET_FILE) return defaultBasket.observed;
  const basket = JSON.parse(readFileSync(resolve(env.BOZORAI_BASKET_FILE), 'utf8').replace(/^\uFEFF/, ''));
  const ids = new Set();
  const configs = new Set();
  if (!basket || typeof basket.version !== 'string' || !/^[a-zA-Z\d._-]{1,60}$/.test(basket.version) ||
      !Array.isArray(basket.variants) || !basket.variants.length || basket.variants.length > 20) throw new Error('Invalid smartphone basket.');
  for (const item of basket.variants) {
    if (!item || typeof item.id !== 'string' || !/^[a-zA-Z\d._-]{1,60}$/.test(item.id) || ids.has(item.id) ||
        typeof item.title !== 'string' || !item.title.trim() || item.title.length > 150 ||
        item.networkSource && !/^https:\/\/[a-z0-9.-]+\//i.test(item.networkSource) ||
        !item.attributes || !['brand', 'model', 'storage', 'color'].every((field) => item.attributes[field]) ||
        !Object.entries(item.attributes).every(([key, value]) => ['brand', 'model', 'storage', 'ram', 'color', 'network', 'gtin', 'part'].includes(key) &&
          typeof value === 'string' && value === normalized(value))) throw new Error('Each basket row needs a unique exact smartphone variant.');
    ids.add(item.id);
    const key = JSON.stringify(Object.entries(item.attributes).sort());
    if (configs.has(key)) throw new Error('Duplicate variant configuration in basket.');
    configs.add(key);
  }
  return basket;
}

function configuredModel(path, simulated) {
  if (!path) return null;
  const value = JSON.parse(readFileSync(path instanceof URL ? path : resolve(path), 'utf8'));
  if (value.version !== schemaVersion || value.simulated !== simulated || value.weights?.length !== 13 ||
      value.weights.some((weight) => !Number.isFinite(weight)) || !(value.threshold >= 0.5 && value.threshold <= 1) || !value.report) {
    throw new Error('Invalid or misclassified matcher artifact.');
  }
  return value;
}
const cash = (row) => row.price == null ? null : row.price / 100;
const dayOf = (row) => localDay(row.observedAt);
const impact = (item) => item.kind === 'discount' ? (item.observation.reference - item.minimum.price) / item.minimum.price :
  item.kind === 'movement' ? Math.abs(item.movement) : 0;
const priority = (item) => item.kind === 'discount' ? (impact(item) >= 0.1 || item.increase ? 3 : 2) :
  item.kind === 'movement' || ['invalid_reference', 'percentage'].includes(item.finding) ? 2 : 1;
const confidence = (item) => item.window ? (item.days >= item.window ? 'complete' : 'partial') :
  (['invalid_reference', 'percentage'].includes(item.finding) ? 'direct' : 'limited');
const signalSummary = (item) => ({ id: item.id, kind: item.kind, status: item.status, productId: item.productId, priority: priority(item), confidence: confidence(item),
  title: item.observation.title, seller: item.observation.seller, store: item.observation.store,
  observedAt: item.observation.observedAt, days: item.days, window: item.window, rule: item.rule, movement: item.movement });
const stableURL = (raw) => {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
    url.hash = '';
    for (const key of [...url.searchParams.keys()]) if (/^utm_/i.test(key)) url.searchParams.delete(key);
    url.searchParams.sort();
    return url.href;
  } catch { return null; }
};
const isSmartphone = (row) => row.attributes?.type === 'device' && row.attributes.brand && row.attributes.model &&
  row.attributes.storage && row.attributes.color && row.attributes.condition === 'new';
const sortedLatest = (products) => products.flatMap(({ offers }) => offers).sort((a, b) => b.observedAt.localeCompare(a.observedAt));
const categoryOf = (product) => product.offers.some(isSmartphone) ? 'phones' : classifyProduct(product.title).category;
function sellerMedian(rows) {
  const sellers = new Map();
  for (const row of rows) {
    const key = uid(row.store, row.seller);
    if (!sellers.has(key) || row.price < sellers.get(key)) sellers.set(key, row.price);
  }
  return { median: sellers.size ? median([...sellers.values()]) : null, sellers: sellers.size };
}

function groupObserved(products, basket) {
  const groups = new Map();
  for (const product of products) for (const raw of product.offers) {
    const offer = judgeObservation(raw);
    const exact = basketVariant(offer, basket);
    const judge = judgeVariant(offer);
    const id = judge?.id === 'a57-gray-256' ? uid('analyst-variant', 'uz-smartphone-pilot-1', judge.id) :
      judge ? uid('judge-phone-v1', judge.id) : exact ? uid('analyst-variant', basket.version, exact.id) : product.id;
    if (!groups.has(id)) groups.set(id, { id, title: exact?.title ?? judge?.title ?? product.title,
      alias: exact?.networkSource ?? judge?.manufacturer ?? null, judgeId: judge?.id ?? null, offers: [] });
    groups.get(id).offers.push(offer);
  }
  return [...groups.values()];
}

export function createAnalyst({ env, shopSearch, sourceSummary, collector, judges }) {
  const extractor = createExtractor(env);
  const baskets = { observed: basketConfig(env), demo: defaultBasket.demo };
  const threshold = Number(env.BOZORAI_INDEX_COVERAGE ?? 0.7);
  const movementThreshold = Number(env.BOZORAI_MOVEMENT_THRESHOLD ?? 0.1);
  if (!(threshold > 0 && threshold <= 1 && movementThreshold > 0 && movementThreshold <= 1)) throw new Error('Invalid pilot thresholds.');
  const models = { observed: configuredModel(env.BOZORAI_MATCHER_FILE, false),
    demo: configuredModel(env.BOZORAI_DEMO_MATCHER_FILE || new URL('../../examples/simulated-matcher-v1.json', import.meta.url), true) };
  const cache = new WeakMap();
  function state(db, mode) {
    const counts = db.counts();
    const signature = counts.observations + ':' + (db.decisions()[0]?.decidedAt ?? '');
    const previous = cache.get(db);
    if (previous?.signature === signature) return previous;
    const catalog = db.catalog();
    const products = mode === 'observed' ? groupObserved(catalog, baskets.observed) : catalog;
    const productOf = new Map(products.flatMap(({ id, offers }) => offers.map((offer) => [offer.offerId, id])));
    const histories = products.flatMap(({ id, offers }) => offers.map((offer) => ({ productId: id,
      rows: db.history(offer.offerId).map((row) => mode === 'observed' ? judgeObservation(row) : row) })));
    const newest = sortedLatest(products)[0]?.observedAt ?? null;
    for (const { productId, rows } of histories) {
      const relevant = new Map();
      for (const row of rows) {
        relevant.set(dayOf(row), row);
      }
      for (const current of [...relevant.values()].slice(-45)) {
        const discount = isSmartphone(current) && current.reference ? screenDiscount(current, rows) : null;
        const promotion = isSmartphone(current) ? screenPromotion(current) : null;
        const rules = [discount, promotion, screenMovement(current, rows, movementThreshold)];
        for (const item of rules) if (item?.id) db.addCase({ ...item, productId, mode, schema: version, finding: item.status, status: 'open',
          modelVersion: ruleVersions.identity, openedAt: current.observedAt, events: [] });
      }
    }
    const index = buildIndex(histories, baskets[mode], threshold);
    const next = { signature, products, productOf, histories, newest, index };
    cache.set(db, next);
    return next;
  }
  const cases = (db) => db.cases().sort((a, b) => Number(a.status === 'closed') - Number(b.status === 'closed') ||
    priority(b) - priority(a) || Number(b.kind === 'discount') - Number(a.kind === 'discount') ||
    impact(b) - impact(a) || b.observation.observedAt.localeCompare(a.observation.observedAt));
  const observedOffer = (offer) => ({ ...offer, cashUZS: offer.payment === 'cash' && offer.currency === 'UZS' ? cash(offer) : null,
    exclusion: exclusion(offer) });
  function offerOnDate(db, offer, date, mode) {
    const rows = db.history(offer.offerId);
    const data = date ? rows.filter((row) => dayOf(row) <= date) : rows;
    const row = data.at(-1);
    return row ? observedOffer(mode === 'observed' ? judgeObservation(row) : row) : null;
  }
  function sourceRecords(db, mode, products, now) {
    const records = db.sourceCounts();
    const health = sourceSummary(mode, products, now);
    if (mode === 'demo') return records.map((row) => ({ ...row, status: 'synthetic', sourceType: 'fixture' }));
    const joined = health.map((item) => {
      const row = records.find((record) => record.store === item.name);
      const stale = row?.lastCapture && Date.parse(now) - Date.parse(row.lastCapture) > 86_400_000;
      return { ...row, ...item, store: item.name, count: item.type === 'drop' ? item.total ?? item.accepted ?? 0 : row?.count ?? 0,
        status: item.status === 'failed' ? item.status : stale ? 'stale' : item.status ?? (item.configured ? 'waiting' : 'unconfigured'),
        sourceType: item.type ?? 'public_page', lastCapture: row?.lastCapture ?? item.lastCapture ?? null };
    });
    return [...joined, ...records.filter((row) => !joined.some((item) => item.store === row.store)).map((row) => ({
      ...row, status: Date.parse(now) - Date.parse(row.lastCapture) > 86_400_000 ? 'stale' : 'observed', sourceType: 'historical_import',
    }))];
  }
    const parseDate = (value) => /^\d{4}-\d\d-\d\d$/.test(value ?? '') && Number.isFinite(Date.parse(value)) &&
      new Date(value).toISOString().startsWith(value) ? value : null;

  return async function analyst(request, url, db, mode, now, operator = false) {
    const endpoint = url.pathname.slice('/api/analyst/'.length);
    const result = (value, status = 200, headers = {}) => Response.json(value, { status, headers: { 'cache-control': 'no-store', ...headers } });
    const notFound = () => result({ error: 'Yozuv topilmadi.' }, 404);
    const source = url.searchParams.get('source');
    const area = url.searchParams.get('area');
    const category = url.searchParams.get('category');
    const inScope = (row) => (!source || row.store === source) && (!area || verifiedArea(row) === area);
    const date = parseDate(url.searchParams.get('date'));
    const model = models[mode];
    if (endpoint === 'judges' || endpoint.startsWith('judges/')) {
      if (mode !== 'observed') return result({ error: 'Jonli pilot kuzatilgan to‘plamda ishlaydi.' }, 409);
      if (request.method === 'GET' && endpoint === 'judges') return result(judges.summary(db, state(db, mode).products));
      if (request.method === 'POST' && endpoint === 'judges/refresh') return result(await judges.refresh(db));
      if (request.method === 'POST' && endpoint === 'judges/compare') return result(await judges.compare(db, await request.json()));
      return notFound();
    }
    if (request.method === 'GET' && endpoint === 'products') {
      const query = (url.searchParams.get('q') ?? '').trim().slice(0, 1024);
      const looksLikeLink = /^https?:\/\//i.test(query);
      const link = looksLikeLink ? stableURL(query) : null;
      let products = state(db, mode).products;
      const categories = [...new Set(products.map(categoryOf))].sort();
      let hint = null;
      if (looksLikeLink) {
        const select = () => link ? products.filter((product) => product.offers.some((offer) => stableURL(offer.url) === link)) : [];
        if (!select().length && link && mode === 'observed' && env.BOZORAI_OFFLINE !== '1') {
          try { if (await shopSearch.lookup(link)) products = state(db, mode).products; } catch { hint = 'Sotuvchi sahifasi javob bermadi. Ruxsatli CSV yoki JSON faylini import qiling.'; }
        }
        products = select();
        if (!products.length && !hint) hint = 'Bu havola saqlanmagan yoki manba ulanmagan. Asl HTTPS havolani tekshiring yoki sotuvchi faylini import qiling.';
      } else if (query) {
        const words = normalized(query).split(/\s+/).filter(Boolean);
        products = products.filter((item) => words.every((word) => normalized(item.title + ' ' + item.offers.map((offer) =>
          [offer.title, offer.variant, ...Object.values(offer.attributes)].join(' ')).join(' ')).includes(word)));
      }
      const items = products.filter((item) => !category || categoryOf(item) === category).map((item) => {
        const offers = item.offers.map((offer) => offerOnDate(db, offer, date, mode)).filter((row) => row && inScope(row));
        const active = offers.filter((offer) => !offer.exclusion);
        const prices = active.map((offer) => offer.price);
        return { id: item.id, title: item.title, attributes: offers[0]?.attributes, offers: offers.length, active: active.length, ...sellerMedian(active),
          min: prices.length ? Math.min(...prices) : null, max: prices.length ? Math.max(...prices) : null };
      }).filter((item) => item.offers).sort((a, b) => b.active - a.active || a.title.localeCompare(b.title)).slice(0, 100);
      return result({ mode, items, hint, categories });
    }
    if (request.method === 'GET' && endpoint === 'overview') {
      const overview = state(db, mode);
      const through = date ?? (overview.newest ? localDay(overview.newest) : null);
      const index = source || area ? buildIndex(overview.histories.map(({ productId, rows }) => ({ productId, rows: rows.filter(inScope) })),
        baskets[mode], threshold) : overview.index;
      const selected = index.find((point) => point.day === through) ?? null;
      const sources = sourceRecords(db, mode, overview.products, now);
      const active = overview.histories.map(({ rows }) => rows.findLast((row) => !through || dayOf(row) <= through))
        .filter((row) => row && inScope(row) && !exclusion(row));
      return result({ mode, date: through, newest: overview.newest, selected, basket: baskets[mode], threshold,
        index: index.slice(-120).map(({ contributors, excluded, ...point }) => point),
        weekly: weeklyIndex(index, through),
        monitored: { products: new Set(active.map((row) => overview.productOf.get(row.offerId))).size,
          sellers: new Set(active.map((row) => uid(row.store, row.seller))).size },
        sources, areas: [...new Set(overview.histories.flatMap(({ rows }) => rows.map(verifiedArea)).filter(Boolean))].sort(),
        latest: overview.histories.map(({ rows }) => rows.findLast((row) => inScope(row) && (!through || dayOf(row) <= through)))
          .filter(Boolean).sort((a, b) => b.observedAt.localeCompare(a.observedAt)).slice(0, 8).map(observedOffer),
        open: operator ? cases(db).filter((item) => item.status !== 'closed' && inScope(item.observation) &&
          (!through || dayOf(item.observation) <= through)).slice(0, 8).map(signalSummary) : [],
        lastRun: mode === 'observed' ? collector.state().lastAttempt : null, version: ruleVersions.index });
    }
    if (request.method === 'GET' && (endpoint === 'cases' || endpoint === 'cases/export.json')) {
      state(db, mode);
      const queue = url.searchParams.get('queue');
      const report = cases(db).filter((item) => inScope(item.observation) &&
        (!date || dayOf(item.observation) <= date) && (!queue || item.kind === queue || item.status === queue)).slice(0, 250);
      if (endpoint.endsWith('.json')) {
        return result({ mode, exportedAt: now, law, priceUnit: '0.01 UZS', items: report.map((item) => ({
          ...signalSummary(item), sourceURL: item.observation.url, observedPrice: item.observation.price, advertisedBefore: item.observation.reference,
          historicalMin: item.minimum?.price ?? null, finding: item.finding,
        })) }, 200, { 'content-disposition': 'attachment; filename="bozorai-investigations.json"' });
      }
      return result({ mode, items: report.map(signalSummary) });
    }
    if (request.method === 'GET' && endpoint === 'status') {
      const { products, newest } = state(db, mode);
      return result({ mode, sources: sourceRecords(db, mode, products, now), newest, counts: db.counts(), basket: baskets[mode],
        threshold, movementThreshold, law, rules: ruleVersions, collection: mode === 'observed' ? collector.state() : null,
        extraction: extractor.status(), model: model ? { version: model.version, simulated: model.simulated, report: model.report } : null });
    }
    const product = endpoint.match(/^product\/([a-f0-9]{24})$/);
    if (request.method === 'GET' && product) {
      const item = state(db, mode).products.find(({ id }) => id === product[1]) ?? db.product(product[1]);
      if (!item) return notFound();
      const rows = item.offers.map((offer) => offerOnDate(db, offer, date, mode)).filter((row) => row && inScope(row));
      rows.sort((a, b) => Number(Boolean(a.exclusion)) - Number(Boolean(b.exclusion)) || (a.price ?? Infinity) - (b.price ?? Infinity));
      const selected = rows.find((row) => row.offerId === url.searchParams.get('offer')) ?? rows[0];
      const dailyRows = selected ? db.history(selected.offerId).filter((row) => !date || dayOf(row) <= date) : [];
      const primary = selected && db.listings().find((listing) => listing.id === selected.listingId);
      const recordedListings = db.listings();
      const candidates = primary ? recordedListings.filter((listing) => listing.store !== primary.store)
        .map((listing) => ({ listing, ...assess(primary, listing, model) }))
        .filter((item) => item.rank >= 0.29 || item.agreements.includes('model')).sort((a, b) => b.rank - a.rank).slice(0, 10) : [];
      const eligible = rows.filter((row) => !row.exclusion);
      const regions = [...Map.groupBy(eligible.filter(verifiedArea), verifiedArea)].map(([area, offers]) => ({ area, ...sellerMedian(offers) }));
      return result({ mode, id: item.id, title: item.title, alias: item.alias, judgeId: item.judgeId, rows, selected, regions,
        ...sellerMedian(eligible),
        crossStore: item.judgeId ? crossStoreHistory(db, rows.filter((row) => judgeVariant(row)?.id === item.judgeId), date) : [],
        points: dailyCash(dailyRows).slice(-120),
        observations: dailyRows.slice(-180).reverse().map(observedOffer), candidates, model: model?.version ?? ruleVersions.identity,
        fields: rows.map((row) => ({ id: row.offerId, ...baselineExtraction(row.title, row.specs, row.attributes) })),
        discount: selected && isSmartphone(selected) && selected.reference ? screenDiscount(selected, dailyRows) : null });
    }
    if (request.method === 'POST' && endpoint === 'extract') {
      const { offer } = await request.json();
      if (typeof offer !== 'string' || !idPattern.test(offer)) return result({ error: 'Taklifni tanlang.' }, 400);
      const row = db.history(offer).at(-1);
      return row ? result(await extractor.extract(row)) : notFound();
    }
    const match = endpoint.match(/^cases\/([a-f0-9]{24})(?:\/(evidence\.json))?$/);
    if (match) {
      state(db, mode);
      const item = db.case(match[1]);
      if (!item) return notFound();
      if (request.method === 'GET') {
        const packet = { ...item, priority: priority(item), confidence: confidence(item), productId: state(db, mode).productOf.get(item.observation.offerId) ?? item.productId, law,
          units: { price: '0.01 UZS', cash: 'UZS' },
          cash: { observed: cash(item.observation), advertisedBefore: item.observation.reference == null ? null : item.observation.reference / 100,
            historicalMin: cash(item.minimum ?? {}), median: item.median == null ? null : item.median / 100 } };
        return result(packet, 200, match[2] ? { 'content-disposition': 'attachment; filename="bozorai-' + item.id + '.json"' } : {});
      }
      if (request.method === 'POST' && !match[2]) {
        const { status, note } = await request.json();
        return result(db.reviewCase(item.id, status, note));
      }
    }
    return notFound();
  };
}
