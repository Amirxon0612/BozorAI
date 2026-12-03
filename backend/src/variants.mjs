import { uid } from './importer.mjs';
import { normalized, listingAttributes } from './identity.mjs';
import { judgeObservation, judgeVariant, crossStoreHistory } from './judge.mjs';
import { variantKey } from './shop.mjs';

const isCash = (row) => row?.stock === 'in_stock' && row.currency === 'UZS' && row.price > 0 &&
  row.payment === 'cash' && row.paymentVerified !== false && !(row.provenance === 'imported' && row.paymentVerified == null);
const words = (value) => normalized(value).replace(/[-/.,]+/g, ' ').replace(/(\d)gb\b/g, '$1 gb');
function urlKey(value) {
  try {
    const u = new URL(value);
    u.hash = '';
    for (const k of [...u.searchParams.keys()]) if (k.startsWith('utm_')) u.searchParams.delete(k);
    u.searchParams.sort();
    return u.href;
  } catch { return null; }
}

export function trackedVariantId(row, productId) {
  const known = judgeVariant(row);
  return known ? uid('verified-variant', known.id) : uid('tracked-variant', variantKey({ id: productId, specs: row.attributes }));
}

export function createVariants(db, shop, hourly, { demo, offline }) {
  const canonicalLink = (value) => {
    const key = urlKey(value);
    return key && shop.canonicalURL(key);
  };
  function catalog() {
    const result = new Map();
    for (const product of db.catalog()) for (const raw of product.offers) {
      const row = judgeObservation(raw);
      const known = judgeVariant(row);
      const id = trackedVariantId(row, product.id);
      if (!result.has(id)) result.set(id, { id, title: known?.title ?? product.title, attrs: row.attributes, rows: [] });
      result.get(id).rows.push(row);
    }
    return result;
  }
  function summary(item) {
    const prices = item.rows.filter(isCash).map((row) => row.price);
    const image = !demo && item.rows.map((row) => shop.imageFor(row)).find(Boolean);
    return { id: item.id, title: item.title, attrs: item.attrs, image: image || null,
      price: prices.length ? Math.min(...prices) : null, storeNames: [...new Set(item.rows.map((row) => row.store))] };
  }
  function details(item) {
    const rows = item.rows.toSorted((a, b) => Number(isCash(b)) - Number(isCash(a)) ||
      (a.price ?? Infinity) - (b.price ?? Infinity) || b.observedAt.localeCompare(a.observedAt));
    return { ...summary(item), offers: rows.map((row) => ({ id: row.offerId, store: row.store, seller: row.seller,
      url: row.url, price: isCash(row) ? row.price : null, observedAt: row.observedAt, stock: row.stock,
      ...(demo ? { lastCheck: row.observedAt, supported: false } : hourly.status(row)) })),
      series: crossStoreHistory(db, rows, null, isCash) };
  }
  return {
    details(ids) {
      const items = catalog();
      return ids.map((id) => items.get(id)).filter(Boolean).map(details);
    },
    async search(q, family) {
      const link = /^https?:\/\//i.test(q) ? canonicalLink(q) : null;
      const terms = words(q).split(/\s+/).filter(Boolean);
      const match = (items) => [...items.values()].filter((item) => link ? item.rows.some((r) => canonicalLink(r.url) === link) :
        item.rows.some((r) => {
          const text = words([item.title, r.title, r.variant, ...Object.values(r.attributes)].join(' '));
          return terms.every((term) => text.includes(term));
        }));
      let all = catalog();
      let hits = match(all);
      if (!hits.length && !demo && !offline && q.length >= 2) {
        if (link) await shop.lookup(link);
        else await shop.query(q);
        all = catalog();
        hits = match(all);
      }
      if (family && hits.length) {
        const model = hits[0].attrs.model || listingAttributes(q).model;
        if (model && (link || hits.every((h) => h.attrs.model === model))) {
          const ids = new Set(hits.map((h) => h.id));
          hits.push(...[...all.values()].filter((h) => !ids.has(h.id) && h.attrs.model === model && h.attrs.brand === hits[0].attrs.brand));
        }
      }
      return hits.map(summary);
    },
  };
}
