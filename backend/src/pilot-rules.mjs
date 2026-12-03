import { uid } from './importer.mjs';
import { localDay, median, moveDay } from './evidence.mjs';

export const ruleVersions = { index: 'fixed-smartphone-geometric-v1', discount: 'campaign-minimum-30d-v1',
  movement: 'prior-seven-day-median-v2', promotion: 'captured-promotion-terms-v1', identity: 'exact-attributes-v2' };

export function exclusion(row) {
  if (!row || row.stock !== 'in_stock') return row?.stock === 'out_of_stock' ? 'stockout' : 'stock_unknown';
  if (row.currency !== 'UZS') return 'currency';
  if (!(row.price > 0) || row.price % 100 !== 0) return 'price';
  if (row.payment !== 'cash' || row.paymentVerified === false || row.paymentVerified == null && row.provenance === 'imported') return 'payment';
  if (!row.seller || row.seller === 'unknown') return 'seller';
  if (row.attributes?.type === 'accessory') return 'accessory';
  if (row.bundle && row.bundle !== 'standard' || Number(row.attributes?.pack) > 1) return 'bundle';
  if (row.attributes?.condition && row.attributes.condition !== 'new') return 'condition';
  return null;
}

function lastByDay(rows) {
  const days = new Map();
  for (const row of rows) {
    const day = localDay(row.observedAt);
    if (!days.has(day) || days.get(day).observedAt < row.observedAt) days.set(day, row);
  }
  return days;
}

export function basketVariant(row, basket) {
  const attrs = row.attributes || {};
  if (attrs.type !== 'device' || attrs.condition !== 'new') return null;
  return basket.variants.find((variant) => Object.entries(variant.attributes).every(([key, value]) =>
    attrs[key] === value || key === 'network' && !attrs.network && variant.networkSource));
}
const evidence = (row) => ({ key: row.key, offerId: row.offerId, title: row.title, store: row.store, seller: row.seller,
  variant: row.variant, url: row.url, price: row.price, reference: row.reference, observedAt: row.observedAt,
  receivedAt: row.receivedAt, provenance: row.provenance, region: row.region ?? null, city: row.city ?? null,
  regionBasis: row.regionBasis ?? null,
  evidence: row.evidence, sha256: row.contentHash ?? null, sourceSha256: row.sourceHash ?? null,
  payment: row.payment, stock: row.stock, currency: row.currency,
  campaignStart: row.campaignStart ?? null, campaignSource: row.campaignSource ?? null, displayedPercent: row.displayedPercent ?? null,
});

export function verifiedArea(row) {
  return row.regionBasis && row.region ? row.region : row.provenance === 'collected' && row.city ? row.city : null;
}

export function buildIndex(histories, basket, threshold) {
  const days = new Map();
  for (const { productId, rows } of histories) for (const [day, row] of lastByDay(rows)) {
    if (!days.has(day)) days.set(day, { groups: new Map(), excluded: {} });
    const record = days.get(day);
    const variant = basketVariant(row, basket);
    const reason = exclusion(row) ?? (!variant ? (row.attributes?.type === 'device' ? 'basket' : 'identity') : null);
    if (reason) { record.excluded[reason] = (record.excluded[reason] ?? 0) + 1; continue; }
    if (!record.groups.has(variant.id)) record.groups.set(variant.id, new Map());
    const scope = verifiedArea(row) ?? 'unlocalized';
    // A merchant-supplied canonical ID is the only cross-URL equivalence accepted here.
    const offer = row.canonicalOffer && row.canonicalBasis ?
      uid(row.store, row.seller, row.canonicalOffer, row.variant, scope, row.context) : row.offerId;
    const comparableTerms = uid(offer, row.attributes.condition, row.bundle ?? 'standard');
    const offers = record.groups.get(variant.id);
    if (!offers.has(comparableTerms) || offers.get(comparableTerms).row.observedAt < row.observedAt) {
      offers.set(comparableTerms, { row, productId });
    }
  }
  const dates = [...days.keys()].sort();
  const history = [];
  let last = null;
  let base = null;
  let segment = 0;
  // A single explicit missing day is sufficient to break each blank run.
  for (const [index, day] of dates.entries()) {
    const previousDay = moveDay(day, -1);
    if (index && dates[index - 1] !== previousDay) {
      history.push({ day: moveDay(dates[index - 1], 1), value: null, status: 'gap', total: basket.variants.length,
        eligible: 0, matched: 0, pairedOffers: 0, excluded: {}, contributors: [] });
      last = null;
    }
    const { groups, excluded } = days.get(day);
    const prior = days.get(previousDay)?.groups;
    const contributors = [];
    for (const variant of basket.variants) {
      const current = groups.get(variant.id);
      const previous = prior?.get(variant.id);
      if (!current || !previous) continue;
      const pairs = [...current].flatMap(([id, offer]) => {
        const old = previous.get(id);
        return old ? [{ productId: offer.productId, before: evidence(old.row), after: evidence(offer.row),
          ratio: offer.row.price / old.row.price }] : [];
      });
      if (!pairs.length) continue;
      const log = pairs.reduce((sum, pair) => sum + Math.log(pair.ratio), 0) / pairs.length;
      contributors.push({ id: variant.id, title: variant.title, log, ratio: Math.exp(log), pairs });
    }
    const total = basket.variants.length;
    const enough = (count) => count > 0 && count / total >= threshold;
    const point = { day, value: null, change: null, status: 'gap', eligible: groups.size, matched: contributors.length,
      total, pairedOffers: contributors.reduce((sum, item) => sum + item.pairs.length, 0),
      base: null, segment: null, excluded, contributors: [] };
    if (!last && enough(groups.size)) {
      base = day; segment++;
      Object.assign(point, { value: 100, status: 'base', base, segment });
    } else if (last && enough(contributors.length)) {
      for (const item of contributors) item.contribution = item.log / contributors.length;
      contributors.sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution));
      const factor = Math.exp(contributors.reduce((sum, item) => sum + item.contribution, 0));
      Object.assign(point, { value: last.value * factor, change: factor - 1, status: 'linked', base, segment, contributors });
    }
    last = point.value == null ? null : point;
    history.push(point);
  }
  return history;
}

export function weeklyIndex(index, through) {
  if (!index.length || !through) return [];
  const first = index[0].day;
  const byDay = new Map(index.map((point) => [point.day, point]));
  const sunday = moveDay(through, -new Date(through + 'T00:00:00Z').getUTCDay());
  const weeks = [];
  for (let day = sunday; day >= first && weeks.length < 18; day = moveDay(day, -7)) {
    const current = byDay.get(day);
    const before = byDay.get(moveDay(day, -7));
    const linked = current?.value != null && before?.value != null && current.segment === before.segment;
    weeks.unshift({ day, value: current?.value ?? null, change: linked ? current.value / before.value - 1 : null,
      segment: current?.segment ?? null, base: current?.base ?? null, status: current?.status ?? 'gap',
      eligible: current?.eligible ?? 0, matched: current?.matched ?? 0, total: index[0].total });
  }
  return weeks;
}

export function comparable(a, b) {
  return a.offerId === b.offerId && a.seller === b.seller && a.variant === b.variant && a.city === b.city &&
    (a.region ?? null) === (b.region ?? null) && (a.regionBasis ?? null) === (b.regionBasis ?? null) &&
    (a.bundle ?? 'standard') === (b.bundle ?? 'standard') && a.attributes?.condition === b.attributes?.condition &&
    ['brand', 'model', 'network', 'storage', 'ram', 'color', 'gtin', 'type', 'size', 'pack', 'part'].every((key) => a.attributes?.[key] === b.attributes?.[key]) &&
    !exclusion(b);
}

export function screenDiscount(current, rows) {
  const base = { kind: 'discount', rule: ruleVersions.discount, observation: evidence(current), days: 0, window: 30,
    status: 'insufficient', advertised: null, saving: null, minimum: null };
  if (exclusion(current) || !current.reference || current.reference <= current.price) return { ...base, missing: 'terms' };
  base.advertised = (current.reference - current.price) / current.reference;
  if (!current.campaignStart || !current.campaignSource) return { ...base, missing: 'campaign' };
  const campaign = localDay(current.campaignStart);
  if (campaign > localDay(current.observedAt)) return { ...base, missing: 'campaign' };
  const from = moveDay(campaign, -30);
  const prior = rows.filter((row) => {
    if (row.observedAt >= current.observedAt || !comparable(current, row)) return false;
    const day = localDay(row.observedAt);
    return day >= from && day < campaign;
  });
  const days = new Set(prior.map((row) => localDay(row.observedAt))).size;
  const low = prior.reduce((lowest, row) => !lowest || row.price < lowest.price ? row : lowest, null);
  const minimum = low && evidence(low);
  const status = low?.price < current.reference ? 'discrepancy' : days === 30 ? 'clear' : 'insufficient';
  const recent = prior.findLast((row) => localDay(row.observedAt) >= moveDay(campaign, -7));
  const increase = status === 'discrepancy' && recent && low.observedAt < recent.observedAt &&
    recent.price >= current.reference && recent.price > low.price ? evidence(recent) : null;
  return { ...base, status, missing: status === 'insufficient' ? 'coverage' : null,
    id: status === 'discrepancy' ? uid(base.rule, current.offerId, campaign, current.reference, current.price, low.key) : null,
    minimum, increase, days, campaign, from, through: moveDay(campaign, -1),
    saving: low ? (low.price - current.price) / low.price : null,
    formula: '(old - current) / old; (minimum - current) / minimum', inputs: prior.map(evidence) };
}

export function screenPromotion(current) {
  if (exclusion(current) || !current.reference && !current.displayedPercent) return null;
  const advertised = current.reference ? (current.reference - current.price) / current.reference : null;
  const issue = advertised != null && advertised <= 0 ? 'invalid_reference' :
    advertised != null && current.displayedPercent != null && Math.abs(advertised * 100 - current.displayedPercent) > 0.51 ? 'percentage' :
    !current.reference ? 'missing_reference' :
    !current.campaignStart || !current.campaignSource || localDay(current.campaignStart) > localDay(current.observedAt) ? 'campaign' : null;
  if (!issue) return null;
  return { kind: 'promotion', rule: ruleVersions.promotion, status: issue,
    id: uid(ruleVersions.promotion, current.offerId, current.campaignStart ?? null, current.reference, current.price, current.displayedPercent ?? null, issue),
    observation: evidence(current), advertised, days: 0, window: 0, inputs: [] };
}

export function screenMovement(current, rows, threshold) {
  const day = localDay(current.observedAt);
  const from = moveDay(day, -7);
  const baseline = [...lastByDay(rows.filter((row) => row.observedAt < current.observedAt))].filter(([date, row]) =>
    date >= from && date < day && comparable(current, row)).map(([, row]) => row);
  const center = baseline.length ? median(baseline.map((row) => row.price)) : null;
  const eligible = !exclusion(current) && baseline.length >= 4;
  const movement = eligible ? (current.price - center) / center : null;
  const flagged = eligible && Math.abs(movement) >= threshold;
  // Keep IDs for existing increase cases so saved review decisions remain attached.
  const idRule = movement > 0 ? 'prior-seven-day-median-v1' : ruleVersions.movement;
  return { kind: 'movement', rule: ruleVersions.movement, observation: evidence(current), median: center,
    id: flagged ? uid(idRule, current.offerId, day, current.price, threshold, ...baseline.map((row) => row.key)) : null,
    status: !eligible ? 'insufficient' : flagged ? 'movement' : 'clear',
    days: baseline.length, from, through: moveDay(day, -1), window: 7, threshold, movement,
    inputs: baseline.map(evidence), formula: '(current - median) / median' };
}

export function dailyCash(rows, eligible = (row) => !exclusion(row)) {
  return [...lastByDay(rows)].filter(([, row]) => eligible(row)).map(([day, row]) =>
    ({ day, price: row.price, reference: row.reference, count: 1, observedAt: row.observedAt, key: row.key }));
}
