import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { createHash } from 'node:crypto';
import { identityEvidence, matchPair } from './identity.mjs';
import { normalizeObservation, uid } from './importer.mjs';

function decode(row) {
  if (!row) return null;
  const item = JSON.parse(row.payload);
  if (row.raw_payload && !item.contentHash) item.contentHash = createHash('sha256').update(row.raw_payload).digest('hex');
  return row.product_id ? { ...item, productId: row.product_id } : item;
}

export function openDatabase(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS products (id TEXT PRIMARY KEY, title TEXT NOT NULL, created TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS listings (id TEXT PRIMARY KEY, product_id TEXT NOT NULL REFERENCES products(id), payload TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS offers (id TEXT PRIMARY KEY, listing_id TEXT NOT NULL REFERENCES listings(id));
    CREATE TABLE IF NOT EXISTS raw_rows (id TEXT PRIMARY KEY, received TEXT NOT NULL, provenance TEXT NOT NULL, payload TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS readings (id TEXT PRIMARY KEY REFERENCES raw_rows(id), offer_id TEXT NOT NULL REFERENCES offers(id),
      observed TEXT NOT NULL, payload TEXT NOT NULL, UNIQUE (offer_id, observed));
    CREATE INDEX IF NOT EXISTS readings_offer_time ON readings (offer_id, observed DESC);
    CREATE TABLE IF NOT EXISTS decisions (id TEXT PRIMARY KEY, left_id TEXT NOT NULL, right_id TEXT NOT NULL,
      decision TEXT NOT NULL, decided TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS records (id TEXT PRIMARY KEY, payload TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS pilot_cases (id TEXT PRIMARY KEY, payload TEXT NOT NULL);
  `);
  const anyRead = db.prepare('SELECT 1 FROM readings LIMIT 1');
  const list = db.prepare('SELECT id, product_id, payload FROM listings ORDER BY rowid');
  const getListing = db.prepare('SELECT id, product_id, payload FROM listings WHERE id = ?');
  const createProduct = db.prepare('INSERT OR IGNORE INTO products VALUES (?, ?, ?)');
  const createListing = db.prepare('INSERT INTO listings VALUES (?, ?, ?)');
  const createOffer = db.prepare('INSERT OR IGNORE INTO offers VALUES (?, ?)');
  const rawPut = db.prepare('INSERT INTO raw_rows VALUES (?, ?, ?, ?)');
  const rawView = db.prepare('SELECT payload FROM raw_rows WHERE id = ?');
  const obsPut = db.prepare('INSERT INTO readings VALUES (?, ?, ?, ?)');
  const readObservation = db.prepare('SELECT payload FROM readings WHERE id = ?');
  const known = db.prepare('SELECT decision FROM decisions WHERE id = ?');
  const addDecision = db.prepare('INSERT INTO decisions VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET decision=excluded.decision, decided=excluded.decided');
  const allDecisions = db.prepare('SELECT id, left_id AS left, right_id AS right, decision, decided AS decidedAt FROM decisions ORDER BY decided DESC');
  const loadRecord = db.prepare('SELECT payload FROM records WHERE id = ?');
  const storeRecord = db.prepare('INSERT INTO records VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload');
  const getProductTitle = db.prepare('SELECT title FROM products WHERE id = ?');
  const latest = db.prepare(`SELECT readings.payload, listings.product_id FROM readings JOIN offers ON offers.id=readings.offer_id
    JOIN listings ON listings.id=offers.listing_id WHERE readings.id IN
    (SELECT (SELECT id FROM readings WHERE offer_id=offers.id ORDER BY observed DESC LIMIT 1) FROM offers)
    ORDER BY readings.observed DESC`);
  const fields = 'SELECT readings.payload, raw_rows.payload AS raw_payload FROM readings JOIN raw_rows ON readings.id=raw_rows.id';
  const series = db.prepare(fields + ' WHERE offer_id = ? ORDER BY observed DESC LIMIT 3000');
  const historic = db.prepare(fields + ' WHERE offer_id = ? AND observed <= ? ORDER BY observed DESC LIMIT 3000');
  const caseInsert = db.prepare('INSERT OR IGNORE INTO pilot_cases VALUES (?, ?)');
  const caseView = db.prepare('SELECT payload FROM pilot_cases WHERE id = ?');
  const caseChange = db.prepare('UPDATE pilot_cases SET payload = ? WHERE id = ?');
  const caseList = db.prepare('SELECT payload FROM pilot_cases');
  const duplicateFields = ['price', 'reference', 'shipping', 'stock', 'campaignStart', 'campaignSource', 'displayedPercent', 'bundle'];
  const changed = (current, previous) => duplicateFields.some((field) => (current[field] ?? null) !== (previous[field] ?? null));

  function addObservation(row, fixtureGroup, remember) {
    const exists = decode(readObservation.get(row.key));
    if (exists) {
      if (changed(row, exists)) throw new Error('An observation for the same offer and time already has different values.');
      return false;
    }
    let listing = decode(getListing.get(row.listingId));
    if (!listing) {
      let productId = fixtureGroup ? uid('fixture-product', fixtureGroup) : row.listingId;
      if (!fixtureGroup && (row.attributes.gtin || row.attributes.model)) {
        const groups = Map.groupBy(remember, (entry) => entry.productId);
        const group = [...groups].find(([, entries]) => entries.some((entry) => entry.store !== row.store) &&
          entries.every((entry) => identityEvidence(entry, row).strong));
        productId = group?.[0] ?? productId;
      }
      const { listingId, store, title, attributes, external, variant, url, specs } = row;
      listing = { id: listingId, store, title, attributes, external, variant, url, specs, productId };
      createProduct.run(productId, fixtureGroup || title, row.receivedAt);
      createListing.run(listingId, productId, JSON.stringify(listing));
      remember.push(listing);
    }
    createOffer.run(row.offerId, row.listingId);
    const { raw, ...normalized } = row;
    rawPut.run(row.key, row.receivedAt, row.provenance, JSON.stringify(raw));
    obsPut.run(row.key, row.offerId, row.observedAt, JSON.stringify(normalized));
    return true;
  }

  return {
    hasData: () => Boolean(anyRead.get()),
    record(name) { return decode(loadRecord.get(name)); },
    raw(key) { return decode(rawView.get(key)); },
    setRecord(name, value) { storeRecord.run(name, JSON.stringify(value)); },
    import(rows, provenance, receivedAt = new Date().toISOString(), { fixture = false } = {}) {
      const result = { inserted: 0, duplicates: 0, errors: [] };
      const shops = new Set();
      const remember = list.all().map(decode);
      db.exec('BEGIN IMMEDIATE');
      try {
        rows.forEach((input, index) => {
          let clean;
          try { clean = normalizeObservation(input, provenance, receivedAt); } catch (error) {
            result.errors.push({ row: index + 1, message: error.message });
            return;
          }
          // Only the trusted fixture generator may supply a pre-confirmed group.
          const old = decode(readObservation.get(clean.key));
          if (old && changed(clean, old)) {
            result.errors.push({ row: index + 1, message: 'An observation for this offer and time already has different values.' });
            return;
          }
          if (addObservation(clean, fixture ? input.fixtureGroup : null, remember)) { result.inserted++; shops.add(clean.store); }
          else result.duplicates++;
        });
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
      return { ...result, stores: [...shops] };
    },
    catalog() {
      const names = db.prepare('SELECT id, title FROM products').all();
      const latestByProduct = Map.groupBy(latest.all().map(decode), (entry) => entry.productId);
      return names.filter(({ id }) => latestByProduct.has(id)).map(({ id, title }) => ({
        id, title, offers: latestByProduct.get(id),
      }));
    },
    product(id) {
      const title = getProductTitle.get(id)?.title;
      if (!title) return null;
      const offers = latest.all().filter((entry) => entry.product_id === id).map(decode);
      return offers.length ? { id, title, offers } : null;
    },
    productForOffer(offer) {
      return db.prepare('SELECT listings.product_id FROM offers JOIN listings ON listings.id=offers.listing_id WHERE offers.id=?').get(offer)?.product_id;
    },
    history(offer, cutoff) {
      const rows = cutoff ? historic.all(offer, cutoff) : series.all(offer);
      return rows.reverse().map(decode);
    },
    observation(key) { return decode(readObservation.get(key)); },
    listings() { return list.all().map(decode); },
    counts() {
      return db.prepare('SELECT (SELECT count(*) FROM readings) AS observations, (SELECT count(*) FROM offers) AS offers, (SELECT count(*) FROM listings) AS listings').get();
    },
    decisions() { return allDecisions.all(); },
    addCase(item) { caseInsert.run(item.id, JSON.stringify(item)); },
    cases() { return caseList.all().map(decode); },
    case(id) { return decode(caseView.get(id)); },
    reviewCase(id, status, note) {
      const item = decode(caseView.get(id));
      if (!item) throw new Error('Tekshiruv topilmadi.');
      if (!['open', 'review', 'closed'].includes(status) || typeof note !== 'string' || note.length > 1000) throw new Error('Holat yoki izoh noto‘g‘ri.');
      item.status = status;
      item.events.push({ status, note: note.trim(), at: new Date().toISOString() });
      caseChange.run(JSON.stringify(item), id);
      return item;
    },
    sourceCounts() {
      const rows = db.prepare(`SELECT json_extract(payload, '$.store') AS store, count(*) AS count,
        max(observed) AS lastCapture, max(json_extract(payload, '$.receivedAt')) AS lastImport,
        group_concat(DISTINCT json_extract(payload, '$.provenance')) AS types FROM readings GROUP BY store`).all();
      return rows;
    },
    review(leftId, rightId, decision) {
      if (leftId === rightId || !['approve', 'reject'].includes(decision)) throw new Error('Invalid review decision.');
      const left = decode(getListing.get(leftId));
      const right = decode(getListing.get(rightId));
      if (!left || !right) throw new Error('A listing is missing.');
      const key = matchPair(leftId, rightId);
      if (known.get(key)?.decision === 'approve' && decision === 'reject') throw new Error('This pair is already linked.');
      const time = new Date().toISOString();
      db.exec('BEGIN IMMEDIATE');
      try {
        if (decision === 'approve' && left.productId !== right.productId) {
          const listings = list.all().map(decode);
          const a = listings.filter((entry) => entry.productId === left.productId);
          const b = listings.filter((entry) => entry.productId === right.productId);
          if (a.some((x) => b.some((y) => identityEvidence(x, y).conflicts.length ||
            known.get(matchPair(x.id, y.id))?.decision === 'reject' && matchPair(x.id, y.id) !== key))) {
            throw new Error('A critical attribute conflict or a prior rejection prevents linking these groups.');
          }
          db.prepare('UPDATE listings SET product_id=? WHERE product_id=?').run(left.productId, right.productId);
        }
        addDecision.run(key, left.id, right.id, decision, time);
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
      return { decision, productId: left.productId, left: left.id, right: right.id, decidedAt: time };
    },
    close() { db.close(); },
  };
}
