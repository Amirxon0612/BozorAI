import { dayOf } from './store.mjs';

const median = (input) => {
  const values = [...input].sort((a, b) => a - b);
  const middle = Math.floor(values.length / 2);
  return values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2;
};
const sum = (items, key) => items.reduce((value, item) => value + item[key], 0);

function byDay(rows) {
  const map = new Map();
  for (const row of [...rows].sort((a, b) => a.observedAt.localeCompare(b.observedAt))) {
    map.set(dayOf(row.observedAt), row);
  }
  return map;
}

function deltaFor(now, prev) {
  const item = now.listing - prev.listing;
  const total = now.total - prev.total;
  const delivery = prev.delivery == null || now.delivery == null ? null : now.delivery - prev.delivery;
  return { target: now.target, item, total, delivery, fees: total - item - (delivery ?? 0), before: prev, after: now };
}

export function cityIndex(rows, targets, city) {
  const basket = targets.filter((target) => target.basket).map((target) => target.id);
  const expected = basket.length;
  const daily = new Map();
  for (const target of basket) {
    const byTarget = byDay(rows.filter((entry) => entry.target === target && entry.city === city && entry.total != null));
    for (const [day, row] of byTarget) {
      if (!daily.has(day)) daily.set(day, new Map());
      daily.get(day).set(target, row);
    }
  }
  const days = [...daily.keys()].sort();
  const baseDay = days.find((day) => expected > 0 && daily.get(day).size === expected);
  const base = baseDay && daily.get(baseDay);
  const baselineItems = base ? sum([...base.values()], 'listing') : null;
  const baselineTotal = base ? sum([...base.values()], 'total') : null;
  const series = days.map((day) => {
    const records = daily.get(day);
    const comparable = [...records.values()].filter((row) => {
      const counterpart = base?.get(row.target);
      return counterpart && row.sku === counterpart.sku && row.seller === counterpart.seller && row.context === counterpart.context;
    });
    if (day < baseDay || !base || comparable.length !== expected) {
      return { day, count: records.size, comparable: comparable.length, listingIndex: null, totalIndex: null };
    }
    const listing = sum(comparable, 'listing');
    const total = sum(comparable, 'total');
    return {
      day, count: records.size, comparable: comparable.length, listing, total,
      listingIndex: 100 * listing / baselineItems, totalIndex: 100 * total / baselineTotal,
      deltas: comparable.map((row) => deltaFor(row, base.get(row.target))).sort((a, b) => Math.abs(b.total) - Math.abs(a.total)),
    };
  });
  const today = daily.get(dayOf(Date.now()));
  const todayComparable = today && base ? [...today.values()].filter((row) => {
    const counterpart = base.get(row.target);
    return counterpart && row.sku === counterpart.sku && row.seller === counterpart.seller && row.context === counterpart.context;
  }).length : 0;
  return { city, expected, baseDay: baseDay ?? null, series, todayCoverage: today?.size ?? 0, todayComparable };
}

export function productHistory(rows, target, city) {
  const matches = rows.filter((row) => row.target === target.id && row.sku === target.sku && row.url === target.url);
  const inCity = matches.filter((row) => row.city === city);
  const pages = matches.filter((row) => !row.city);
  const latestQuote = inCity.sort((a, b) => b.observedAt.localeCompare(a.observedAt))[0];
  const latestPage = pages.sort((a, b) => b.observedAt.localeCompare(a.observedAt))[0];
  const latest = [latestPage, latestQuote].filter(Boolean).sort((a, b) => b.observedAt.localeCompare(a.observedAt))[0];
  const comparable = latest ? (latest.city ? inCity : pages).filter((row) => row.seller === latest.seller && row.context === latest.context) : [];
  const daily = [...byDay(comparable).entries()];
  const past = daily.filter(([day, row]) => day !== dayOf(latest.observedAt) &&
    Date.parse(row.observedAt) >= Date.parse(latest.observedAt) - 30 * 86_400_000).map(([, row]) => row);
  let alert = null;
  if (past.length >= 3) {
    const typical = median(past.map((row) => row.listing));
    const change = (latest.listing - typical) / typical;
    if (latest.reference && latest.listing >= typical) {
      alert = { kind: 'discount', typical, days: past.length };
    } else if (Math.abs(change) >= 0.15) {
      alert = { kind: 'change', change, typical, days: past.length };
    }
  }
  const listingSeries = latestPage
    ? pages.filter((row) => row.seller === latestPage.seller)
    : comparable;
  // Keep listing history stable when a newer cart quote appears.
  return { ...target, latest: latest ?? null, latestQuote: latestQuote ?? null, alert,
    historyDays: past.length,
    series: [...byDay(listingSeries).entries()].map(([day, row]) => ({ day, ...row })),
  };
}
