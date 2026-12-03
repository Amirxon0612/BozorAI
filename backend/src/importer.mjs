import { createHash } from 'node:crypto';
import { unzipSync } from 'fflate';
import { readSheet } from 'read-excel-file/universal';
import { listingAttributes, normalized } from './identity.mjs';

export const columns = ['store', 'seller_id', 'external_product_id', 'variant_id', 'product_url', 'title',
  'brand', 'model_number', 'gtin', 'attributes_json', 'price_uzs', 'reference_price_uzs', 'shipping_uzs',
  'payment_type', 'stock_status', 'observed_at', 'spec_text', 'evidence', 'evidence_hash', 'campaign_start', 'campaign_source',
  'displayed_discount_percent', 'region', 'region_basis', 'condition', 'bundle', 'manufacturer_part_number', 'canonical_offer_id', 'canonical_basis'];
export const templateCSV = columns.join(',') + '\r\n';
export const uid = (...values) => createHash('sha256').update(JSON.stringify(values)).digest('hex').slice(0, 24);
const tidy = (value, limit = 240) => String(value ?? '').normalize('NFC').trim().slice(0, limit);
const currencies = new Set(['UZS', 'USD', 'RUB']);
const stores = { 'uzum market': 'Uzum Market', uzum: 'Uzum Market', wildberries: 'Wildberries', wb: 'Wildberries',
  ozon: 'Ozon', amazon: 'Amazon', yandex: 'Market Yandex Go', 'market yandex go': 'Market Yandex Go' };

export function parseMoney(value, { required = false, positive = false } = {}) {
  if (value == null || String(value).trim() === '') {
    if (required) throw new Error('Price is required.');
    return null;
  }
  const text = String(value).normalize('NFKC').trim().replace(/\s*(?:UZS|USD|RUB|so[‘ʻ’']?m|сум)$/iu, '').trim();
  let decimal = '';
  const decimalMatch = text.match(/^(.+)[,.](\d{1,2})$/u);
  const base = decimalMatch?.[1] ?? text;
  const grouping = decimalMatch && text[base.length] === ',' ? '.' : ',';
  const validGrouping = base.match(/^\d{1,3}([ ,.'’])\d{3}(?:\1\d{3})*$/u);
  if (decimalMatch) {
    decimal = decimalMatch[2];
    if (!/^\d+$/.test(base) && (!validGrouping || ![grouping, ' ', "'", '’'].includes(validGrouping[1]))) {
      throw new Error('Invalid price grouping.');
    }
  } else if (!/^\d+$/.test(base) && !validGrouping) {
    throw new Error('Use a nonnegative price with at most two decimal places.');
  }
  const integer = Number(base.replace(/[^\d]/gu, ''));
  const minor = integer * 100 + Number(decimal.padEnd(2, '0'));
  if (!Number.isSafeInteger(minor) || minor > 1e14 || (positive && minor <= 0)) throw new Error('Price is out of range.');
  return minor;
}

export function utcTimestamp(value) {
  const date = tidy(value, 64);
  if (!/^\d{4}-\d\d-\d\d[Tt ]\d\d:\d\d(?::\d\d(?:\.\d{1,3})?)?(?:[zZ]|[+-]\d\d:\d\d)$/.test(date)) {
    throw new Error('observed_at requires an ISO-8601 timestamp with a timezone.');
  }
  const [year, month, day] = date.slice(0, 10).split('-').map(Number);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.toISOString().slice(0, 10) !== date.slice(0, 10) ||
      Number(date.slice(11, 13)) > 23 || Number(date.slice(14, 16)) > 59) throw new Error('Invalid calendar date or time.');
  const time = Date.parse(date);
  if (!Number.isFinite(time)) throw new Error('Invalid observation timestamp.');
  return new Date(time).toISOString();
}

function parseCSV(text, limit) {
  const grid = [];
  let row = [];
  let value = '';
  let quoted = false;
  let closed = false;
  const finishCell = () => { row.push(value); value = ''; closed = false; };
  const finishRow = () => {
    finishCell();
    if (row.some((cell) => cell.trim())) grid.push(row);
    row = [];
    if (grid.length > limit + 1) throw new Error('This file exceeds the row limit.');
  };
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (quoted && char === '"' && text[index + 1] === '"') { value += '"'; index++; }
    else if (quoted && char === '"') { quoted = false; closed = true; }
    else if (quoted) value += char;
    else if (char === '"' && !value && !closed) quoted = true;
    else if (char === ',') finishCell();
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[index + 1] === '\n') index++;
      finishRow();
    } else if (closed || char === '"') throw new Error('Malformed CSV quotation.');
    else value += char;
  }
  if (quoted) throw new Error('Unterminated quoted CSV field.');
  finishRow();
  const header = grid.shift()?.map((name) => name.trim().toLowerCase());
  if (!header?.length || new Set(header).size !== header.length) throw new Error('CSV requires unique header columns.');
  return grid.map((cells) => cells.length === header.length ?
    Object.fromEntries(header.map((name, index) => [name, cells[index]])) :
    { __error: 'Field count does not match the header.' });
}

export function parseInput(input, type, limit = 1500) {
  const text = input.replace(/^\uFEFF/, '');
  if (!text.trim()) throw new Error('The file is empty.');
  if (type === 'csv') return parseCSV(text, limit);
  if (type !== 'json') throw new Error('Choose a CSV or JSON file.');
  const value = JSON.parse(text);
  const rows = Array.isArray(value) ? value : value?.observations;
  if (!Array.isArray(rows) || rows.length > limit) throw new Error('JSON needs an array of observations within the row limit.');
  return rows;
}

export async function parseWorkbook(input, limit = 1500) {
  const bytes = new Uint8Array(input);
  let totalSize = 0;
  let entries = 0;
  let grid;
  try {
    // Inspect archive sizes without inflating entries before passing the file to the spreadsheet reader.
    unzipSync(bytes, { filter({ originalSize }) {
      totalSize += originalSize;
      if (++entries > 256 || totalSize > 8_388_608) throw new Error('Workbook exceeds the archive limit.');
      return false;
    } });
    grid = await readSheet(bytes);
  } catch {
    throw new Error('Use a valid .xlsx workbook with at most 8 MB of expanded content.');
  }
  if (grid.length > limit + 1) throw new Error('This file exceeds the row limit.');
  const [first, ...rows] = grid;
  const header = first?.map((cell) => tidy(cell).replace(/^\uFEFF/, '').toLowerCase());
  if (!header?.length || !header.every(Boolean) || new Set(header).size !== header.length) {
    throw new Error('The first Excel sheet requires unique header columns.');
  }
  return rows.filter((cells) => cells.some((cell) => cell != null && cell !== '')).map((cells) =>
    Object.fromEntries(header.map((name, index) => {
      const cell = cells[index];
      // Excel date cells carry a wall time without a time zone. Interpret local shop uploads in Asia/Tashkent.
      return [name, cell instanceof Date ? cell.toISOString().replace(/Z$/, '+05:00') : cell];
    })));
}

function sourceURL(value) {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.username && !url.password && !url.port &&
        url.hostname.includes('.') && !/^\d|\.(?:local|internal|localhost)$/i.test(url.hostname)) return url.href;
  } catch {}
  throw new Error('product_url must be an ordinary public HTTPS link.');
}

export function normalizeObservation(value, provenance, receivedAt = new Date().toISOString()) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Each row must be an object.');
  if (value.__error) throw new Error(value.__error);
  const storeText = tidy(value.store, 100);
  const store = stores[normalized(storeText)] ?? storeText;
  const seller = tidy(value.seller_id, 100) || 'unknown';
  const external = tidy(value.external_product_id, 100);
  const variant = tidy(value.variant_id, 100);
  const title = tidy(value.title, 380);
  if (!store || !external || !variant || !title) throw new Error('store, external_product_id, variant_id and title are required.');
  const url = sourceURL(tidy(value.product_url, 1024));
  const currency = tidy(value.currency || 'UZS', 3).toUpperCase();
  if (!currencies.has(currency)) throw new Error('Unsupported currency. Use UZS, USD or RUB.');
  const payment = tidy(value.payment_type || 'cash').toLowerCase();
  if (!['cash', 'installment', 'unknown'].includes(payment)) throw new Error('payment_type must be cash, installment or unknown.');
  const stock = tidy(value.stock_status || 'unknown').toLowerCase();
  if (!['in_stock', 'out_of_stock', 'unknown'].includes(stock)) throw new Error('Invalid stock_status.');
  const observedAt = utcTimestamp(value.observed_at);
  if (provenance !== 'synthetic' && Date.parse(observedAt) > Date.parse(receivedAt) + 60_000) {
    throw new Error('Observation time is in the future.');
  }
  const rawPrice = value.price_uzs ?? value.price;
  const price = parseMoney(rawPrice, { required: stock === 'in_stock', positive: true });
  const reference = parseMoney(value.reference_price_uzs ?? value.reference_price, { positive: true });
  const shipping = parseMoney(value.shipping_uzs ?? value.shipping);
  let attr = value.attributes_json || {};
  if (typeof attr === 'string') {
    try { attr = JSON.parse(attr); } catch { throw new Error('attributes_json is invalid JSON.'); }
  }
  if (typeof attr !== 'object' || Array.isArray(attr) || !attr) throw new Error('attributes_json must be an object.');
  const specs = tidy(value.spec_text, 2500);
  const titleAttributes = listingAttributes(title);
  const attributes = listingAttributes(title + (specs ? ' ' + specs : ''), { ...attr, brand: value.brand || attr.brand,
    model: value.model_number || attr.model, gtin: value.gtin || attr.gtin, condition: value.condition || attr.condition,
    type: attr.type || titleAttributes.type, bundle: value.bundle || attr.bundle || titleAttributes.bundle,
    part: value.manufacturer_part_number || attr.part });
  const market = uid(normalized(store));
  const listingId = uid(market, external, variant);
  const city = ['tashkent', 'samarkand'].includes(value.city) ? value.city : null;
  const context = tidy(value.context, 100);
  const regionBasis = tidy(value.region_basis, 500) || null;
  const region = regionBasis ? tidy(value.region, 100).toLowerCase() || null : null;
  const offerId = region ? uid(listingId, seller, payment, currency, city, provenance, context, region, regionBasis) :
    uid(listingId, seller, payment, currency, city, provenance, context);
  const key = uid(offerId, observedAt);
  const start = tidy(value.campaign_start, 64);
  const campaignStart = start ? utcTimestamp(/^\d{4}-\d\d-\d\d$/.test(start) ? start + 'T00:00:00+05:00' : start) : null;
  const displayed = tidy(value.displayed_discount_percent, 16);
  const displayedPercent = displayed ? Number(displayed.replace(/%$/, '').trim().replace(',', '.')) : null;
  if (displayed && (!Number.isFinite(displayedPercent) || displayedPercent < 0 || displayedPercent > 100)) throw new Error('Invalid displayed discount.');
  const providedHash = tidy(value.evidence_hash, 64);
  if (providedHash && !/^[a-f0-9]{64}$/i.test(providedHash)) throw new Error('evidence_hash must be SHA-256 in hex.');
  const contentHash = createHash('sha256').update(JSON.stringify(value)).digest('hex');
  return { key, market, listingId, offerId, store, seller, external, variant, title, url, currency, payment, stock,
    observedAt, receivedAt, price, reference, shipping, city, context, provenance, attributes,
    specs, region, regionBasis, campaignStart, campaignSource: tidy(value.campaign_source, 700) || null, displayedPercent,
    bundle: attributes.bundle || (Number(attributes.pack) > 1 ? 'multi-pack' : null), contentHash, sourceHash: providedHash || null,
    canonicalOffer: tidy(value.canonical_offer_id, 100) || null, canonicalBasis: tidy(value.canonical_basis, 500) || null,
    paymentVerified: Boolean(value.payment_type && payment !== 'unknown'),
    evidence: tidy(value.evidence, 700), rawPrice: rawPrice == null ? null : String(rawPrice), raw: value };
}
