import { cities, sourceLink } from './catalog.mjs';

const blocked = /captcha|antibot challenge page|just a moment|robot check|access denied/i;
const finite = (value) => typeof value === 'number' && Number.isFinite(value);
const text = (value, limit = 160) => typeof value === 'string' ? value.trim().slice(0, limit) : '';
const cityIds = new Set(cities.map((city) => city.id));

export function validateObservation(value, target, source, now = Date.now()) {
  if (!value || value.sku !== target.sku || value.currency !== source.currency ||
      !finite(value.listing) || value.listing <= 0 || value.listing > 1e12 ||
      !sourceLink(value.url, source) || sourceLink(value.url, source).href !== sourceLink(target.url, source).href) return null;
  const observed = Date.parse(value.observedAt);
  if (!Number.isFinite(observed) || observed > now + 60_000 || observed < now - 90 * 86_400_000) return null;
  const title = text(value.title);
  const seller = text(value.seller);
  if (!title || !seller || !['structured_offer', 'verified_cart', 'rendered_listing', 'authorized_feed'].includes(value.kind)) return null;
  const city = value.city || null;
  const context = text(value.context);
  if (city && (!cityIds.has(city) || value.currency !== 'UZS' || !context ||
      !finite(value.total) || value.total < value.listing ||
      (value.delivery != null && (!finite(value.delivery) || value.delivery < 0 ||
        value.delivery > value.total - value.listing + 0.01)))) return null;
  return {
    target: target.id, source: source.id, sku: target.sku, city, title, seller, currency: source.currency,
    listing: value.listing, reference: finite(value.reference) && value.reference > value.listing && value.reference <= 1e12 ? value.reference : null,
    total: city ? value.total : null, delivery: city && finite(value.delivery) ? value.delivery : null,
    observedAt: new Date(observed).toISOString(), context: city ? context : null, kind: value.kind,
    url: target.url, evidence: text(value.evidence, 480), eta: /^\d{4}-\d\d-\d\d$/.test(value.eta ?? '') ? value.eta : null,
  };
}

function flatten(value, list = []) {
  if (!value || typeof value !== 'object') return list;
  if (Array.isArray(value)) {
    for (const item of value) flatten(item, list);
  } else {
    list.push(value);
    if (value['@graph']) flatten(value['@graph'], list);
  }
  return list;
}

function isType(value, type) {
  return [value?.['@type']].flat().some((entry) => entry === type || entry === 'https://schema.org/' + type);
}

export function structuredOffer(html, target, source, now) {
  const nodes = [];
  for (const script of html.matchAll(/<script\b[^>]*\btype\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script\s*>/gi)) {
    try { flatten(JSON.parse(script[1]), nodes); } catch {}
  }
  const product = nodes.find((value) => isType(value, 'Product') &&
    [value.sku, value.productID].some((id) => String(id) === target.sku));
  if (!product) return { code: 'no_offer' };
  const offers = [product.offers].flat().filter((offer) => isType(offer, 'Offer'));
  if (offers.length !== 1) return { code: 'no_offer' };
  const [offer] = offers;
  if (/(OutOfStock|Discontinued|SoldOut)/i.test(offer.availability ?? '')) return { code: 'sold_out' };
  if (!/(\/|^)InStock$/i.test(offer.availability ?? '') ||
      (offer.priceValidUntil && Date.parse(offer.priceValidUntil + 'T23:59:59Z') < now)) return { code: 'no_offer' };
  const raw = String(offer.price ?? '');
  if (!/^\d+(?:\.\d{1,2})?$/.test(raw)) return { code: 'no_offer' };
  const row = validateObservation({
    sku: target.sku, title: product.name, seller: offer.seller?.name, currency: offer.priceCurrency,
    listing: Number(raw), observedAt: new Date(now).toISOString(), url: target.url, kind: 'structured_offer',
    evidence: 'Mahsulot sahifasidagi joriy, mavjud taklif (schema.org Offer).',
  }, target, source, now);
  return row ? { code: 'live', row } : { code: 'no_offer' };
}

async function publicOffer(target, source, url) {
  try {
    const response = await fetch(url, {
      redirect: 'manual', signal: AbortSignal.timeout(9_000),
      headers: { accept: 'text/html', 'cache-control': 'no-cache' },
    });
    const redirect = response.headers.get('location') ?? '';
    if ([401, 403, 429, 498, 503].includes(response.status) || /showcaptcha|__rr=|challenge/i.test(redirect)) {
      await response.body?.cancel();
      return { code: 'restricted' };
    }
    if (!response.ok || !response.headers.get('content-type')?.includes('text/html')) {
      await response.body?.cancel();
      return { code: 'unavailable' };
    }
    const html = await response.text();
    if (blocked.test(html.slice(0, 12_000)) && !html.includes('application/ld+json')) return { code: 'restricted' };
    return target ? structuredOffer(html, target, source, Date.now()) : { code: 'no_target' };
  } catch {
    return { code: 'unavailable' };
  }
}

async function authorizedFeed(source, targets, suppliedUrl, token) {
  const rows = [];
  const outcomes = {};
  try {
    const url = new URL(suppliedUrl);
    if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Invalid feed URL');
    const headers = { accept: 'application/json', 'cache-control': 'no-cache' };
    if (token) headers.authorization = 'Bearer ' + token;
    const result = await fetch(url, { headers, redirect: 'error', signal: AbortSignal.timeout(12_000) });
    if (!result.ok) {
      await result.body?.cancel();
      return { rows, outcomes, code: result.status === 401 || result.status === 403 ? 'restricted' : 'unavailable' };
    }
    const data = await result.json();
    if (!Array.isArray(data?.observations) || data.observations.length > 200) return { rows, outcomes, code: 'no_offer' };
    const now = Date.now();
    for (const observation of data.observations) {
      const target = targets.find((item) => item.id === observation?.target);
      if (!target || Date.parse(observation.observedAt) < now - 60 * 60_000) continue;
      const row = validateObservation({ ...observation, kind: 'authorized_feed' }, target, source, now);
      if (row) {
        rows.push(row);
        outcomes[target.id] = 'live';
      }
    }
    for (const target of targets) outcomes[target.id] ??= 'no_offer';
    return { rows, outcomes, code: rows.length ? 'live' : 'no_offer' };
  } catch {
    return { rows, outcomes, code: 'unavailable' };
  }
}

export async function collectSource(source, targets, env, renderer) {
  const prefix = source.id.toUpperCase();
  const pendingTargets = targets.filter((item) => item.source === source.id);
  let data;
  if (env[prefix + '_FEED_URL']) {
    data = await authorizedFeed(source, pendingTargets, env[prefix + '_FEED_URL'], env[prefix + '_FEED_TOKEN']);
  } else if (source.id === 'amazon') {
    // Amazon offer content is subject to retention terms; use only an approved history feed.
    data = { rows: [], outcomes: {}, code: 'feed_required' };
  } else {
    const rows = [];
    const outcomes = {};
    const checked = await Promise.all(pendingTargets.length ? pendingTargets.map(async (target) => {
      const result = await publicOffer(target, source, target.url);
      if (result.row) rows.push(result.row);
      outcomes[target.id] = result.code;
      return result;
    }) : [publicOffer(null, source, source.homepage)]);
    const renderable = pendingTargets.filter((target) => outcomes[target.id] === 'no_offer');
    if (renderer && source.id === 'uzum' && renderable.length) {
      try {
        const captures = await renderer(renderable);
        for (const value of captures) {
          const target = pendingTargets.find((item) => item.id === value.target);
          const row = target && validateObservation(value, target, source);
          if (!row) continue;
          rows.push(row);
          outcomes[target.id] = 'live';
        }
      } catch {}
    }
    const reasons = checked.map((result) => result.code);
    const code = rows.length ? 'live' : ['sold_out', 'restricted', 'no_offer', 'no_target', 'unavailable'].find((reason) => reasons.includes(reason)) ?? 'unavailable';
    data = { rows, outcomes, code };
  }
  return {
    rows: data.rows,
    status: { source: source.id, code: data.code, checkedAt: new Date().toISOString(), outcomes: data.outcomes, count: data.rows.length },
  };
}
