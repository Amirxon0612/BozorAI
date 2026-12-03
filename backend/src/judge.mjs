import { readFileSync } from 'node:fs';
import { phoneColor } from './identity.mjs';
import { localDay } from './evidence.mjs';
import { dailyCash, exclusion } from './pilot-rules.mjs';
import { createJudgeMatcher } from './judge-match.mjs';

export const judgeCatalog = JSON.parse(readFileSync(new URL('./judge-catalog.json', import.meta.url), 'utf8').replace(/^\uFEFF/, ''))
  .map((variant) => ({ ...variant, title: 'Samsung Galaxy ' + variant.model.toUpperCase() + ' 5G · ' +
    variant.ram + '/' + variant.storage + ' GB · ' + variant.colorLabel }));
const knownUrls = new Map(judgeCatalog.flatMap((variant) => variant.urls.map((url) => [url, variant])));
const idPattern = /^[a-f0-9]{24}$/;

export function replayJudgeSnapshot(db, snapshot) {
  if (snapshot?.schema !== 'bozorai-live-judge-v1' || !Array.isArray(snapshot.readings) || !Array.isArray(snapshot.traces) ||
      snapshot.readings.length > 1000 || snapshot.traces.length > 30) throw new Error('Invalid judge replay.');
  for (const [receivedAt, items] of Map.groupBy(snapshot.readings, (item) => item.receivedAt)) {
    db.import(items.filter(({ raw }) => knownUrls.has(raw.product_url)).map(({ raw }) => raw), 'collected', receivedAt);
  }
  const valid = snapshot.traces.filter((trace) => [trace.a, trace.b].every((side) =>
    knownUrls.has(side.url) && db.history(side.offerId).some((row) => row.key === side.observationKey)));
  const current = db.record('judges-qwen-v1') ?? [];
  const key = (trace) => trace.a.offerId + ':' + trace.b.offerId;
  const latest = new Map();
  for (const trace of [...current, ...valid].sort((a, b) => b.runAt.localeCompare(a.runAt))) {
    if (!latest.has(key(trace))) latest.set(key(trace), trace);
  }
  if (latest.size) db.setRecord('judges-qwen-v1', [...latest.values()].slice(0, 30));
  if (snapshot.capture && !db.record('judges-capture-v1')) db.setRecord('judges-capture-v1', { ...snapshot.capture, replayed: true });
}

export function judgeVariant(offer) {
  const item = knownUrls.get(offer.url);
  if (!item) return null;
  const attrs = offer.attributes ?? offer.specs;
  if (!attrs || attrs.brand !== 'samsung' || attrs.type !== 'device' || attrs.condition !== 'new' ||
      attrs.model !== item.model || attrs.storage !== item.storage || attrs.ram !== item.ram ||
      (phoneColor(offer.title, item.model) ?? attrs.color) !== item.color || attrs.network && attrs.network !== '5g') return null;
  return item;
}

export function judgeObservation(row) {
  const variant = judgeVariant(row);
  return variant ? { ...row, attributes: { ...row.attributes, color: variant.color } } : row;
}

export function crossStoreHistory(db, offers, asOf = null, eligible = (row) => !exclusion(row)) {
  const cutoff = asOf ? (row) => localDay(row.observedAt) <= asOf : () => true;
  const available = offers.map((offer) => ({ offer, rows: db.history(offer.offerId).filter(cutoff).map(judgeObservation) }));
  const latest = available.map(({ rows }) => rows.at(-1)?.observedAt).filter(Boolean).sort().at(-1);
  const since = latest ? Date.parse(latest) - 86_400_000 : 0;
  return available.map(({ offer, rows }) => {
    const observed = rows.filter(eligible);
    const daily = dailyCash(rows, eligible).slice(-120);
    const intraday = observed.filter((row) => Date.parse(row.observedAt) >= since).slice(-120).map((row) =>
      ({ day: localDay(row.observedAt), observedAt: row.observedAt, price: row.price, key: row.key }));
    return { offerId: offer.offerId, store: offer.store, seller: offer.seller, url: offer.url, daily, intraday,
      days: new Set(observed.map((row) => localDay(row.observedAt))).size, count: observed.length,
      capturedAt: rows.at(-1)?.observedAt ?? null, lastStock: rows.at(-1)?.stock ?? null, current: rows.at(-1)?.price ?? null,
    };
  });
}

export function createJudgeTools(env, shop) {
  const matcher = createJudgeMatcher(env);
  let inflight;
  let timer;
  let stopped = false;
  function withObservedPrices(db, trace) {
    const side = (item) => {
      const observation = db.observation(item.observationKey);
      const cashAtCapture = observation?.offerId === item.offerId && !exclusion(observation) ? observation.price : null;
      return { ...item, cashAtCapture };
    };
    return { ...trace, a: side(trace.a), b: side(trace.b) };
  }
  function refresh(db) {
    if (inflight) return inflight;
    if (env.BOZORAI_OFFLINE === '1') throw new Error('Jonli tekshiruv o‘chirilgan.');
    const last = db.record('judges-capture-v1');
    if (last && !last.replayed && Date.now() - Date.parse(last.started) < 120_000) return Promise.resolve({ ...last, cached: true });
    const run = async () => {
      const started = new Date().toISOString();
      const checks = [];
      const targets = [...knownUrls.keys()];
      for (let index = 0; index < targets.length && !stopped; index += 3) {
        await Promise.all(targets.slice(index, index + 3).map(async (url) => {
          try {
            const offer = await shop.capture(url, (candidate) => judgeVariant(candidate)?.id === knownUrls.get(url)?.id);
            checks.push({ url, offerId: offer.offerId, stock: offer.stock, price: offer.price, observedAt: offer.observedAt });
          } catch (error) { checks.push({ url, error: error.message }); }
        }));
      }
      const result = { started, finished: new Date().toISOString(), checks };
      if (!stopped) db.setRecord('judges-capture-v1', result);
      return result;
    };
    inflight = run().finally(() => { inflight = null; });
    return inflight;
  }
  return {
    refresh,
    start(db) {
      const interval = Number(env.BOZORAI_JUDGE_COLLECTION_MINUTES || 0);
      if (env.BOZORAI_OFFLINE === '1' || !Number.isFinite(interval) || interval < 15 || timer) return;
      timer = setInterval(() => void refresh(db).catch((error) => console.error('Judge collection:', error.message)), interval * 60_000).unref();
    },
    close() { stopped = true; clearInterval(timer); },
    status: matcher.status,
    summary(db, products) {
      return { mode: 'observed', canRefresh: env.BOZORAI_OFFLINE !== '1',
        captured: db.record('judges-capture-v1'), model: matcher.status(),
        traces: matcher.traces(db).map((trace) => withObservedPrices(db, trace)),
        variants: judgeCatalog.map((variant) => {
          const item = products.find((product) => product.offers.some((offer) => judgeVariant(offer)?.id === variant.id));
          return { ...variant, productId: item?.id ?? null, offers: item?.offers.filter((offer) => judgeVariant(offer)?.id === variant.id) ?? [],
            history: item ? crossStoreHistory(db, item.offers.filter((offer) => judgeVariant(offer)?.id === variant.id))
              .map(({ offerId, days, count }) => ({ offerId, days, count })) : [] };
        }),
      };
    },
    async compare(db, input) {
      const { leftId, rightId } = input ?? {};
      if (leftId === rightId || ![leftId, rightId].every((id) => typeof id === 'string' && idPattern.test(id))) {
        throw new Error('Ikki turli taklifni tanlang.');
      }
      const [left, right] = [leftId, rightId].map((id) => db.history(id).at(-1));
      if (![left, right].every((row) => row?.provenance === 'collected' && judgeVariant(row)) || left.store === right.store) {
        throw new Error('Turli do‘konlarning tasdiqlangan kuzatuvlarini tanlang.');
      }
      return withObservedPrices(db, await matcher.compare(db, judgeObservation(left), judgeObservation(right)));
    },
  };
}
