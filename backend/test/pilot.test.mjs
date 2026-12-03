import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, writeFile, rm, rmdir } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createServer } from 'node:http';
import { strToU8, zipSync } from 'fflate';
import { createWorkbench } from '../src/workbench.mjs';
import { buildIndex, screenDiscount, screenMovement, screenPromotion, exclusion, verifiedArea } from '../src/pilot-rules.mjs';
import { assess, listing } from '../src/classifier.mjs';
import { baselineExtraction, createExtractor } from '../src/extractor.mjs';
import { moveDay } from '../src/evidence.mjs';

const asOf = '2026-12-02';
const attributes = { brand: 'samsung', model: 'a56', network: '5g', storage: '256', ram: '8', color: 'black', condition: 'new', type: 'device' };
const row = (day, price, extra = {}) => ({ offerId: 'base', key: day + '-base', seller: 'Fixture', store: 'Fixture shop',
  title: 'Samsung Galaxy A56 5G 8/256 GB black', variant: 'black-256', attributes, payment: 'cash', currency: 'UZS', stock: 'in_stock',
  observedAt: day + 'T08:00:00+05:00', price: price * 100, ...extra });
const bundle = (rows) => ({ productId: 'product-id', rows });
const basket = { version: 'unit-test', variants: [{ id: 'a56', title: 'A56', attributes },
  { id: 'a57', title: 'A57', attributes: { ...attributes, model: 'a57' } }] };

test('fixed index pairs identical cash observations, uses geometric links and restarts at 100 after insufficient coverage', () => {
  const date = (offset) => moveDay(asOf, offset);
  const sellerA = [row(date(-3), 100), row(date(-2), 121), row(date(-1), 121), row(date(0), 121)];
  const sellerB = [row(date(-3), 200), row(date(-2), 200), row(date(-1), 200, { stock: 'out_of_stock' }), row(date(0), 200)]
    .map((point) => ({ ...point, offerId: 'other', attributes: { ...attributes, model: 'a57' } }));
  sellerB.splice(2, 0, { ...sellerB[1], observedAt: date(-1) + 'T06:00:00+05:00' });
  const newSeller = [row(date(-2), 10, { offerId: 'new' })];
  const index = buildIndex([bundle(sellerA), bundle(sellerB), bundle(newSeller)], basket, 0.7);
  assert.deepEqual(index.map((point) => point.status), ['base', 'linked', 'gap', 'base']);
  assert.ok(Math.abs(index[1].value - 110) < 1e-10);
  assert.equal(index[1].matched, 2);
  assert.equal(index[1].pairedOffers, 2);
  assert.ok(Math.abs(index[1].contributors.reduce((sum, item) => sum + item.contribution, 0) - Math.log(1.1)) < 1e-10);
  assert.equal(index[2].excluded.stockout, 1);
  assert.equal(index[2].value, null);
  assert.equal(index[3].segment, 2);
  assert.equal(index[3].value, 100);
});

test('discount uses the campaign window and comparable advertised cash regardless of a cheaper competitor', () => {
  const promo = row(asOf, 4_800_000, { reference: 600_000_000, campaignStart: '2026-12-01T19:15:00Z', campaignSource: 'Fixture bulletin' });
  const prior = [row('2026-11-12', 5_000_000), row('2026-11-05', 6_000_000),
    row('2026-11-20', 500_000, { offerId: 'competitor' }),
    row('2026-11-21', 500_000, { payment: 'installment' }), row('2026-11-22', 100_000, { stock: 'out_of_stock' }),
    row('2026-11-23', 90_000, { bundle: 'bundle' }), row(asOf, 80_000, { observedAt: asOf + 'T01:00:00+05:00' })];
  const first = screenDiscount(promo, prior);
  assert.equal(first.status, 'discrepancy');
  assert.equal(first.campaign, asOf);
  assert.equal(first.advertised, 0.2);
  assert.equal(first.saving, 0.04);
  assert.equal(first.minimum.price, 500_000_000);
  assert.equal(first.days, 2);
  assert.equal(screenDiscount({ ...promo, observedAt: '2026-12-03T01:00:00+05:00' }, prior).id, first.id);
  assert.equal(screenDiscount({ ...promo, campaignStart: null }, prior).missing, 'campaign');
  assert.equal(screenDiscount(promo, [prior[1], prior[2]]).status, 'insufficient');
  const full = Array.from({ length: 30 }, (_, index) => row(moveDay(asOf, -index - 1), 6_000_000));
  assert.equal(screenDiscount(promo, full).status, 'clear');
  assert.equal(screenDiscount(promo, [...prior, row('2026-11-30', 6_000_000)]).increase.price, 600_000_000);
  assert.equal(screenPromotion({ ...promo, displayedPercent: 35 }).status, 'percentage');
  assert.equal(screenPromotion({ ...promo, displayedPercent: 20 }), null);
  assert.equal(exclusion(row(asOf, 100, { stock: 'unknown' })), 'stock_unknown');
  assert.equal(verifiedArea({ city: 'tashkent', provenance: 'imported' }), null);
});

test('movement needs four distinct prior days, qualifies an exact 10% increase and ignores previous-day stockouts', () => {
  const prior = [1, 2, 3, 4].map((offset) => row(moveDay(asOf, -offset), 100));
  const current = row(asOf, 110);
  assert.equal(screenMovement(current, prior, 0.1).status, 'movement');
  assert.equal(screenMovement(row(asOf, 90), prior, 0.1).movement, -0.1);
  assert.equal(screenMovement(current, [...prior.slice(0, 3), prior[2]], 0.1).status, 'insufficient');
  assert.equal(screenMovement(row(asOf, 109), prior, 0.1).status, 'clear');
  assert.equal(screenMovement(current, [...prior, { ...prior[0], stock: 'out_of_stock', observedAt: moveDay(asOf, -1) + 'T20:00:00+05:00' }], 0.1).status, 'insufficient');
});

test('matches aliases with exact attributes and explains contradictions or missing data', () => {
  const title = 'Samsung Galaxy A56 5G 8/256 GB qora yangi';
  const left = listing(title);
  const right = listing('Самсунг Галакси A56 5G 8/256 ГБ чёрный новый');
  assert.equal(assess(left, right).outcome, 'exact');
  assert.equal(assess(left, listing(title.replace('256', '128'))).outcome, 'different');
  assert.equal(assess(left, listing(title.replace('5G', '4G'))).outcome, 'different');
  assert.equal(assess(left, listing(title.replace('8/', ''))).outcome, 'review');
  const record = baselineExtraction(right.title);
  assert.equal(record.evidence.ram, '8/256 ГБ');
  assert.equal(record.attributes.storage, '256');
});

test('optional structured extraction validates loopback model text and falls back on invented spans', async (t) => {
  let answer = { fields: [{ field: 'ram', value: '8', evidence: '8/256 ГБ' }] };
  const server = createServer(async (request, response) => {
    assert.equal(request.url, '/api/chat');
    let body = '';
    for await (const chunk of request) body += chunk;
    const input = JSON.parse(body);
    assert.equal(input.options.temperature, 0);
    assert.equal(input.format.properties.fields.type, 'array');
    response.setHeader('Content-Type', 'application/json');
    response.end(JSON.stringify({ model: 'mock-local-fixture', message: { content: JSON.stringify(answer) } }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const { port } = server.address();
  const extractor = createExtractor({ BOZORAI_OLLAMA_URL: 'http://127.0.0.1:' + port });
  const listing = { title: 'Самсунг A56 5G 8/256 ГБ чёрный новый' };
  assert.equal((await extractor.extract(listing)).engine, 'ollama+validated-rules');
  answer = { fields: [{ field: 'ram', value: '16', evidence: '16/256 ГБ' }] };
  assert.equal((await extractor.extract(listing)).engine, 'exact-attributes-v2');
  assert.throws(() => createExtractor({ BOZORAI_OLLAMA_URL: 'https://example.com/' }), /loopback/);
});

test('offline API isolates modes, imports idempotently, records the drop receipt and freezes review evidence', async () => {
  const root = await mkdtemp(join(tmpdir(), 'bozorai-pilot-'));
  const drop = join(root, 'drop');
  await mkdir(drop);
  const DB = { BOZORAI_DEMO_DB: join(root, 'demo.sqlite'), BOZORAI_OBSERVED_DB: join(root, 'observed.sqlite'),
    BOZORAI_SKIP_SNAPSHOT: '1', BOZORAI_UZUM_PUBLIC: '0', BOZORAI_OFFLINE: '1', BOZORAI_DROP_FOLDER: drop,
    BOZORAI_ENABLE_BGE: '0', BOZORAI_ENABLE_CHRONOS: '0', BOZORAI_ADMIN_PASSWORD: 'temporary-test-password' };
  const sample = { store: 'Imported test seller', seller_id: 'shop', external_product_id: 'a57', variant_id: 'gray-256',
    title: 'Samsung Galaxy A57 5G 8/256 GB kulrang yangi', product_url: 'https://example.com/p/phone', payment_type: 'cash',
    price_uzs: 6_000_000, stock_status: 'in_stock', observed_at: '2026-11-25T08:00:00+05:00' };
  const source = join(drop, 'observation.json');
  await writeFile(source, JSON.stringify([sample]));
  let app = createWorkbench(DB);
  let cookie = '';
  async function call(path, mode, post, mime = 'application/json') {
    const url = new URL('http://127.0.0.1' + path);
    if (mode) url.searchParams.set('mode', mode);
    const headers = cookie ? { cookie } : {};
    const response = await app.handle(new Request(url, post === undefined ? { headers } :
      { method: 'POST', headers: { ...headers, 'content-type': mime }, body: JSON.stringify(post) }));
    return { response, body: await response.json() };
  }
  async function signIn() {
    const { response } = await call('/api/admin/login', null, { username: 'admin', password: DB.BOZORAI_ADMIN_PASSWORD });
    assert.equal(response.status, 200);
    const session = response.headers.get('set-cookie');
    assert.match(session, /HttpOnly; SameSite=Strict/);
    cookie = session.split(';')[0];
  }
  try {
    assert.equal((await call('/api/health')).body.initial, 'demo');
    assert.equal((await call('/api/analyst/overview', 'observed')).body.selected, null);
    assert.deepEqual((await call('/api/analyst/overview', 'demo')).body.open, []);
    assert.equal((await call('/api/analyst/cases', 'demo')).response.status, 401);
    assert.equal((await call('/api/imports?format=json', 'observed', [sample])).response.status, 401);
    assert.equal((await call('/api/collection/run', 'observed', {})).response.status, 401);
    assert.equal((await call('/api/admin/login', null, { username: 'admin', password: 'incorrect-password' })).response.status, 401);
    await signIn();
    const demo = (await call('/api/analyst/overview', 'demo')).body;
    assert.ok(demo.selected.value > 0);
    assert.ok(demo.weekly.some((point) => point.change != null));
    const id = demo.open.find((item) => item.kind === 'discount').id;
    const prefix = '/api/analyst/cases/' + id;
    const original = (await call(prefix, 'demo')).body;
    assert.deepEqual(original.cash, { observed: 4_800_000, advertisedBefore: 6_000_000, historicalMin: 5_000_000, median: null });
    const exportResult = await call('/api/analyst/cases/export.json?queue=discount', 'demo');
    assert.match(exportResult.response.headers.get('content-disposition'), /attachment/);
    assert.ok(exportResult.body.items.length > 0 && exportResult.body.items.every((item) => item.kind === 'discount' && item.priority > 0));
    assert.equal((await call(prefix, 'observed')).response.status, 404);
    assert.equal((await call(prefix, 'demo', { status: 'review', note: '<script>literal</script>' })).body.status, 'review');
    const run = (await call('/api/collection/run', 'observed', {})).body;
    assert.equal(run.sources.find((item) => item.id === 'drop').accepted, 1);
    assert.match(run.sources.find((item) => item.id === 'drop').receipts[0].hash, /^[a-f0-9]{64}$/);
    assert.equal((await call('/api/collection/run', 'observed', {})).body.sources.find((item) => item.id === 'drop').accepted, 0);
    assert.equal((await call('/api/imports?format=json', 'observed', [sample])).body.duplicates, 1);
    assert.equal((await call('/api/imports?format=json', 'observed', [{ ...sample, observed_at: '2026-11-25T10:00:00+05:00', price_uzs: 6_100_000 }])).body.inserted, 1);
    assert.equal((await call('/api/imports?format=json', 'demo', [sample])).response.status, 409);
    assert.equal((await call('/api/health')).body.initial, 'observed');
    const product = (await call('/api/analyst/products?q=https%3A%2F%2Fexample.com%2Fp%2Fphone', 'observed')).body.items[0];
    assert.equal(product.min, 610_000_000);
    assert.equal(product.median, product.min);
    assert.equal(product.sellers, 1);
    const spreadsheet = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
    const relationships = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    const rows = [Object.keys(sample), Object.values({ ...sample, external_product_id: 'xlsx-a57' })];
    const worksheet = rows.map((values, index) => '<row r="' + (index + 1) + '">' +
      values.map((value, column) => '<c r="' + String.fromCharCode(65 + column) + (index + 1) + '" t="inlineStr"><is><t>' + value + '</t></is></c>').join('') +
      '</row>').join('');
    const workbook = zipSync({
      'xl/workbook.xml': strToU8('<workbook xmlns="' + spreadsheet + '" xmlns:r="' + relationships + '"><sheets><sheet name="Prices" sheetId="1" r:id="rId1"/></sheets></workbook>'),
      'xl/_rels/workbook.xml.rels': strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="' +
        relationships + '/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'),
      'xl/worksheets/sheet1.xml': strToU8('<worksheet xmlns="' + spreadsheet + '"><sheetData>' + worksheet + '</sheetData></worksheet>'),
    });
    const upload = () => app.handle(new Request('http://127.0.0.1/api/imports?format=xlsx&mode=observed', {
      method: 'POST', headers: { cookie, 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }, body: workbook,
    }));
    assert.equal((await (await upload()).json()).inserted, 1);
    assert.equal((await (await upload()).json()).duplicates, 1);
    assert.match((await call('/api/analyst/products?q=https%3A%2F%2Funavailable.example%2Fphone', 'observed')).body.hint, /import/);
    app.close();
    app = createWorkbench(DB);
    assert.equal((await call(prefix, 'demo')).response.status, 401);
    await signIn();
    const { response, body } = await call(prefix + '/evidence.json', 'demo');
    assert.match(response.headers.get('content-disposition'), /attachment/);
    assert.equal(body.status, 'review');
    assert.deepEqual(body.cash, original.cash);
    assert.equal(body.events[0].note, '<script>literal</script>');
    assert.deepEqual(body.inputs, original.inputs);
    assert.equal((await call('/api/analyst/overview', 'demo')).body.open.filter((item) => item.id === id).length, 1);
    assert.equal((await call('/api/admin/logout', null, {})).response.status, 200);
    assert.equal((await call(prefix, 'demo')).response.status, 401);
  } finally {
    app.close();
    for (const base of ['demo.sqlite', 'observed.sqlite']) for (const suffix of ['', '-wal', '-shm']) await rm(join(root, base + suffix), { force: true });
    await rm(source, { force: true });
    await rmdir(drop);
    await rmdir(root);
  }
});
