import { uid } from './importer.mjs';

const millis = 86_400_000;
const tz = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tashkent', year: 'numeric', month: '2-digit', day: '2-digit' });
export const localDay = (value) => tz.format(new Date(value));
export const moveDay = (iso, days) => new Date(Date.parse(iso + 'T00:00:00Z') + days * millis).toISOString().slice(0, 10);
export const daysApart = (first, second) => (Date.parse(second) - Date.parse(first)) / millis;
export const ratio = (part, base) => part / base;
export const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const end = sorted.length >> 1;
  return sorted.length % 2 ? sorted[end] : (sorted[end - 1] + sorted[end]) / 2;
};

export const defaults = { discountDays: 30, minimumDiscountDays: 14, referenceGap: 0.2, maxSaving: 0.05,
  anomalyChanges: 8, anomalyMovement: 0.10, anomalyZ: 4, minimumForecastDays: 30, forecastHorizon: 7 };

export function dailyPrices(rows, cutoff = null) {
  const byDay = new Map();
  for (const entry of rows) {
    if (!(entry.price > 0) || entry.stock === 'out_of_stock' || (cutoff && entry.observedAt > cutoff)) continue;
    const day = localDay(entry.observedAt);
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day).push(entry);
  }
  return [...byDay].sort(([a], [b]) => a.localeCompare(b)).map(([day, observations]) => ({
    day, price: Math.round(median(observations.map((entry) => entry.price))), count: observations.length,
    observedAt: observations.map((entry) => entry.observedAt).sort().at(-1),
  }));
}

export function discountAnalysis(current, rows, config = defaults) {
  const day = localDay(current.observedAt);
  const start = moveDay(day, -config.discountDays);
  const previous = dailyPrices(rows, current.observedAt).filter((entry) => entry.day >= start && entry.day < day);
  const ready = previous.length >= config.minimumDiscountDays;
  const baseline = ready ? Math.round(median(previous.map((entry) => entry.price))) : null;
  const validPrice = current.price > 0 && current.stock !== 'out_of_stock';
  const reference = current.reference > 0 ? current.reference : null;
  const ad = validPrice && reference != null && reference > current.price ? 1 - ratio(current.price, reference) : null;
  const saving = validPrice && baseline ? 1 - ratio(current.price, baseline) : null;
  const gap = baseline && reference != null ? ratio(reference - baseline, baseline) : null;
  const flags = ready && validPrice && ad != null && gap >= config.referenceGap && saving <= config.maxSaving;
  const status = !ready || !validPrice ? 'insufficient_history' : flags ? 'reference_price_discrepancy' : 'no_rule_triggered';
  return {
    id: uid('discount-v1', current.key, config.discountDays, config.minimumDiscountDays, config.referenceGap, config.maxSaving), status,
    engine: 'Observed daily median rule', from: start, through: moveDay(day, -1), count: previous.length,
    minDays: config.minimumDiscountDays, price: current.price, reference, baseline, ad, saving, gap, provenance: current.provenance,
    referenceGapThreshold: config.referenceGap, savingThreshold: config.maxSaving,
    message: !validPrice ? 'The current observation has no selling price.' :
      !ready ? 'More comparable observed days are needed to assess the reference price.' :
      flags && current.price === baseline ?
        'The advertised discount is ' + (ad * 100).toFixed(1) + '%, but the current price equals the median observed price during the comparison period.' :
        flags ? 'The advertised reference price is elevated against recent comparable observations.' :
          'No reference-price rule triggered in this comparison period.',
  };
}

export function anomalyAnalysis(series, config = defaults) {
  const movements = [];
  let current;
  for (let index = 1; index < series.length; index++) {
    const before = series[index - 1];
    const after = series[index];
    if (daysApart(before.day, after.day) !== 1 || before.price <= 0 || after.price <= 0) continue;
    const change = ratio(after.price - before.price, before.price);
    if (index === series.length - 1) current = { change, day: after.day };
    else movements.push(change);
  }
  const statusOnly = { status: 'insufficient_history', engine: 'Median absolute deviation', count: movements.length,
    minHistory: config.anomalyChanges, minMovement: config.anomalyMovement, zThreshold: config.anomalyZ };
  if (!current || movements.length < config.anomalyChanges) return statusOnly;
  const past = movements.slice(-30);
  const center = median(past);
  const mad = median(past.map((value) => Math.abs(value - center)));
  const distance = Math.abs(current.change - center);
  const score = mad > 0 ? 0.67449 * distance / mad : null;
  const flag = Math.abs(current.change) >= config.anomalyMovement && (mad === 0 ? distance >= config.anomalyMovement : score >= config.anomalyZ);
  return { ...statusOnly, ...current, status: flag ? 'unusual_price_change' : 'no_rule_triggered',
    count: past.length, median: center, mad, score };
}

export function forecastInput(series, config = defaults) {
  const recent = [];
  for (const point of [...series].reverse()) {
    if (recent.length && daysApart(point.day, recent[0].day) !== 1) break;
    if (!(point.price > 0)) break;
    recent.unshift(point);
    if (recent.length === 128) break;
  }
  return { recent, enough: recent.length >= config.minimumForecastDays, horizon: config.forecastHorizon };
}

export function validatedForecast(quantiles, input) {
  if (!Array.isArray(quantiles) || quantiles.length !== input.horizon) throw new Error('The model returned an unexpected horizon.');
  return quantiles.map((values, index) => {
    if (!Array.isArray(values) || values.length !== 3 || !values.every((value) => Number.isFinite(value) && value >= 1 && value <= 1e14) ||
      values[0] > values[1] || values[1] > values[2]) throw new Error('The model returned invalid quantiles.');
    const [p10, p50, p90] = values.map(Math.round);
    return { day: moveDay(input.recent.at(-1).day, index + 1), p10, p50, p90 };
  });
}

export function evaluationMetrics(actual, predicted) {
  if (!actual.length || actual.length !== predicted.length || actual.some((value) => !(value > 0))) throw new Error('Invalid backtest series.');
  const error = actual.reduce((sum, price, index) => sum + Math.abs(price - predicted[index]), 0);
  return { mae: error / actual.length, wape: error / actual.reduce((sum, price) => sum + price, 0) };
}
