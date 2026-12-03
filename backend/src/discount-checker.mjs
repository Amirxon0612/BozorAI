import { createExtractor } from './extractor.mjs';
import { localDay, moveDay } from './evidence.mjs';
import { exclusion, comparable, screenDiscount, screenPromotion } from './pilot-rules.mjs';
import { shops, productURL } from './shop-network.mjs';
import { trackedVariantId } from './variants.mjs';

function listingURL(value) {
  if (typeof value !== 'string' || value.length > 2048) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
    url.hash = '';
    for (const key of [...url.searchParams.keys()]) if (key.startsWith('utm_')) url.searchParams.delete(key);
    url.searchParams.sort();
    return url.href;
  } catch { return null; }
}

export function discountReceipt(row, history) {
  const check = screenDiscount(row, history);
  const promo = screenPromotion(row);
  const observedDay = localDay(row.observedAt);
  const priorFrom = moveDay(observedDay, -30);
  const prior = check.inputs ?? history.filter((r) => comparable(row, r) &&
    localDay(r.observedAt) >= priorFrom && localDay(r.observedAt) < observedDay);
  const minimum = prior.reduce((low, r) => !low || low.price > r.price ? r : low, null);
  const points = new Map();
  for (const r of prior) {
    const day = localDay(r.observedAt);
    if (!points.has(day) || r.price < points.get(day).price) points.set(day, { day, price: r.price, observedAt: r.observedAt });
  }
  const days = points.size;
  if (!exclusion(row)) points.set(observedDay, { day: observedDay, price: row.price, reference: row.reference, observedAt: row.observedAt });
  let status = 'insufficient', reason = check.missing ?? 'coverage';
  if (exclusion(row)) reason = 'terms';
  else if (promo?.status === 'percentage' || promo?.status === 'invalid_reference') {
    status = 'suspect'; reason = promo.status;
  } else if (check.status === 'discrepancy') {
    status = 'suspect'; reason = 'earlier_low';
  } else if (check.status === 'clear' && minimum?.price === row.reference) {
    status = 'confirmed'; reason = 'matches_minimum';
  } else if (check.status === 'clear') reason = 'reference_differs';
  else if (!row.reference) reason = 'no_reference';
  return { status, reason, days, campaign: check.campaign ?? null, campaignSource: check.campaign ? row.campaignSource : null,
    from: check.from ?? priorFrom, through: check.through ?? moveDay(observedDay, -1),
    advertised: check.advertised, displayedPercent: row.displayedPercent, saving: minimum && !exclusion(row) ? 1 - row.price / minimum.price : null,
    minimum: minimum && { price: minimum.price, observedAt: minimum.observedAt, url: minimum.url }, points: [...points.values()].sort((a,b) => a.day.localeCompare(b.day)) };
}

export function createDiscountChecker(shop, env) {
  const extractor = createExtractor(env);
  return async (db, mode, body) => {
    const example = mode === 'demo' && body?.example === true;
    const url = listingURL(body?.url);
    if (!example && !url) throw Error('HTTPS mahsulot havolasini kiriting.');
    const source = url && shops.find((s) => productURL(url, s));
    const key = source ? productURL(url, source) : url;
    let capture, checked = false;
    if (mode === 'observed' && source && env.BOZORAI_OFFLINE !== '1') {
      try { capture = await shop.capture(key); checked = true; } catch { /* A dated saved observation may still be available. */ }
    }
    let offers;
    if (capture) offers = [db.history(capture.offerId).findLast((r) => r.observedAt === capture.observedAt)].filter(Boolean);
    else offers = db.catalog().flatMap((p) => p.offers).filter((r) => {
      if (example) return r.store === 'Juniper Market' && r.external === 'P-2' && r.variant === 'retail';
      const stored = listingURL(r.url);
      return stored && (source ? productURL(stored, source) : stored) === key;
    });
    if (!offers.length) return { state: 'unavailable', reason: source ? 'unavailable' : 'unknown_source' };
    if (!checked && body.offerId) offers = offers.filter((r) => r.offerId === body.offerId);
    if (!offers.length) throw Error('Taklif topilmadi.');
    if (offers.length > 1) return { state: 'choose', offers: offers.map((r) => ({
      id: r.offerId, title: r.title, store: r.store, seller: r.seller, variant: r.variant, payment: r.payment, city: r.city, observedAt: r.observedAt
    })) };
    const row = offers[0];
    const history = db.history(row.offerId, row.observedAt);
    const receipt = discountReceipt(row, history);
    const identity = await extractor.extract(row);
    return { state: 'result', checked, mode, receipt, title: row.title, seller: row.seller, store: row.store,
      price: row.price, reference: row.reference, currency: row.currency, payment: row.payment, observedAt: row.observedAt, url: row.url,
      image: mode === 'observed' ? shop.imageFor(row) : null, trackId: trackedVariantId(row, db.productForOffer(row.offerId)),
      attributes: identity.attributes, model: identity.model,
      quotes: (identity.verifiedFields ?? []).map((field) => identity.evidence[field]).filter(Boolean) };
  };
}
