import { moveDay } from './evidence.mjs';
import { listingAttributes, identityEvidence, lexicalScore } from './identity.mjs';

export const demoNames = ['Juniper Market', 'Mintline Store', 'Copperleaf Shops'];
const products = [
  ['Logitech MX Master 3S', 'Logitech', 'MX Master 3S', 1_000_000, { color: 'graphite' }],
  ['Samsung Galaxy A56 5G · 8/256 GB', 'Samsung', 'A56', 4_800_000, { storage: 256, ram: 8, color: 'black' }],
  ['Apple iPhone 16 · White · 128 GB', 'Apple', 'iPhone 16', 10_800_000, { storage: 128, color: 'white' }],
  ['Sony WH-1000XM5', 'Sony', 'WH-1000XM5', 3_650_000, {}],
  ['JBL Flip 6', 'JBL', 'Flip 6', 1_450_000, {}],
  ['Kingston NV3 1 TB', 'Kingston', 'NV3', 830_000, { storage: 1024 }],
  ['Anker Nano 30W USB-C', 'Anker', 'A2147', 295_000, {}],
  ['Samsung Galaxy Buds3 FE', 'Samsung', 'Buds3 FE', 1_300_000, {}],
  ['Apple AirPods Pro 2 USB-C', 'Apple', 'MTJV3', 2_760_000, {}],
  ['Xiaomi Redmi Note 14 4G · 8/256 GB', 'Xiaomi', 'Redmi Note 14', 2_360_000, { storage: 256, ram: 8, color: 'black' }],
  ['Logitech K380s Pebble Keys', 'Logitech', 'K380s', 590_000, {}],
  ['Lenovo IdeaPad Slim 3 15IRH8', 'Lenovo', '15IRH8', 6_780_000, {}],
  ['Samsung 990 EVO Plus 1 TB', 'Samsung', 'MZ-V9S1T0B', 1_390_000, { storage: 1024 }],
  ['Sony DualSense Wireless Controller', 'Sony', 'CFI-ZCT1W', 960_000, {}],
  ['Xiaomi Smart Band 9', 'Xiaomi', 'Band 9', 465_000, {}],
  ['Apple 20W USB-C Power Adapter', 'Apple', 'MHJE3', 247_000, {}],
  ['ASUS Vivobook 15 X1504', 'ASUS', 'X1504', 5_930_000, {}],
  ['JBL Tune 520BT', 'JBL', 'Tune 520BT', 530_000, {}],
  ['Logitech G305 Lightspeed', 'Logitech', 'G305', 595_000, {}],
  ['Anker 533 Power Bank', 'Anker', 'A1259', 730_000, {}],
];

function drawRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export function makeDemo(asOf = '2026-12-02') {
  if (!/^\d{4}-\d\d-\d\d$/.test(asOf) || moveDay(asOf, 0) !== asOf) throw new Error('Use a valid --as-of YYYY-MM-DD.');
  const random = drawRandom(22048);
  const rows = [];
  for (const [productIndex, [name, brand, model, basis, attributes]] of products.entries()) {
    for (const [storeIndex, store] of demoNames.entries()) {
      const title = productIndex === 1 ? [
        'Samsung Galaxy A56 5G 8/256 GB black',
        'Смартфон Самсунг Галакси A56 5G 8/256 ГБ чёрный',
        'Samsung Galaxy A56 5G 8/256 GB qora',
      ][storeIndex] : name;
      const priceBasis = basis * (1 + [0, 0.045, -0.028][storeIndex]);
      for (let offset = -89; offset <= 0; offset++) {
        if ((productIndex === 0 && storeIndex === 2 && offset % 13 === -3) || (productIndex === 13 && offset > -7)) continue;
        const day = moveDay(asOf, offset);
        let price = Math.round(priceBasis * (0.99 + 0.021 * Math.sin((offset + productIndex * 3) / 9) + (random() - 0.5) * 0.022) / 1000) * 1000;
        let reference;
        let campaign;
        if (productIndex === 1 && storeIndex === 0 && offset >= -30) {
          price = offset === 0 ? 4_800_000 : offset === -12 ? 5_000_000 : 5_150_000;
          if (offset === 0) { reference = 6_000_000; campaign = day + 'T00:15:00+05:00'; }
        }
        if (productIndex === 1 && storeIndex === 1 && offset >= -7) price = offset === 0 ? 5_824_000 : 5_200_000;
        if (productIndex === 0 && storeIndex === 0) {
          price = offset >= -30 ? basis : Math.round((basis * (1.02 + 0.055 * Math.sin(offset / 12)) + (random() - 0.5) * 12_000) / 1000) * 1000;
          if (offset === 0) reference = 1_400_000;
        }
        if (productIndex === 0 && storeIndex === 1 && offset >= -8) { price -= 122_000; reference = 1_120_000; }
        if (productIndex === 3 && storeIndex === 0 && offset === 0) { reference = basis; price = 3_050_000; }
        if (productIndex === 4 && storeIndex === 2 && offset === 0) price += 480_000;
        if (productIndex === 5 && storeIndex === 0 && offset >= -6) {
          if (offset < -1) price += 140_000;
          else reference = basis + 145_000;
        }
        const out = (productIndex === 6 && storeIndex === 1 || productIndex === 1 && storeIndex === 2) && offset === 0;
        if (out) price = null;
        rows.push({
          fixtureGroup: name, store, seller_id: store.split(' ')[0] + ' Retail',
          external_product_id: 'P-' + (productIndex + 1), variant_id: 'retail',
          title, brand, model_number: model, attributes_json: { ...attributes, pack: 1, condition: 'new' },
          price_uzs: price, reference_price_uzs: reference,
          ...(campaign && { campaign_start: campaign, campaign_source: 'Synthetic merchant campaign bulletin #DEMO-01.',
            displayed_discount_percent: 20, evidence: 'Deterministic scenario · campaign bulletin #DEMO-01.' }),
          shipping_uzs: storeIndex === 0 ? 0 : storeIndex === 1 ? 24_000 : null,
          payment_type: productIndex === 7 && storeIndex === 2 ? 'installment' : 'cash',
          stock_status: out ? 'out_of_stock' : 'in_stock', observed_at: day + 'T08:00:00+05:00',
        });
      }
    }
  }
  const reviewExamples = [
    ['a56-uz', demoNames[0], 'Samsung Galaxy A56 5G 8/256 GB qora', 'A56', { storage: 256, ram: 8, color: 'black', pack: 1 }],
    ['a56-ru', demoNames[1], 'Самсунг A56 256 ГБ черный (витрина)', 'A56', { storage: 256, color: 'black' }],
    ['a56-128', demoNames[2], 'Смартфон Samsung Galaxy A56 8/128 ГБ чёрный', 'A56', { storage: 128, ram: 8, color: 'black', pack: 1 }],
    ['a56-6gb', demoNames[2], 'Samsung Galaxy A56 6/256 GB black', 'A56', { storage: 256, ram: 6, color: 'black', pack: 1 }],
    ['a56-pair', demoNames[2], 'Samsung Galaxy A56 8/256 GB black, 2 pack', 'A56', { storage: 256, ram: 8, color: 'black', pack: 2 }],
    ['a56-used', demoNames[2], 'Samsung A56 8/256 GB, refurbished', 'A56', { storage: 256, ram: 8, condition: 'refurbished' }],
    ['a56-case', demoNames[2], 'Чехол Samsung Galaxy A56 8/256 ГБ', 'A56', { storage: 256, ram: 8, type: 'accessory' }],
    ['a55-ru', demoNames[1], 'Samsung A55 8/256 ГБ чёрный', 'A55', { storage: 256, ram: 8, color: 'black', pack: 1 }],
  ];
  for (const [id, store, title, model, attrs] of reviewExamples) {
    rows.push({ store, seller_id: 'Demo partner', external_product_id: id, variant_id: 'main', title,
      model_number: model, brand: 'Samsung', attributes_json: { condition: 'new', ...attrs },
      price_uzs: id.endsWith('-case') ? 79_000 : id.endsWith('-pair') ? 9_000_000 : 4_740_000,
      payment_type: 'cash', stock_status: 'in_stock', observed_at: asOf + 'T09:00:00+05:00' });
  }
  rows.push({ fixtureGroup: products[1][0], store: demoNames[2], seller_id: 'Copperleaf Instalments',
    external_product_id: 'a56-monthly', variant_id: 'monthly-256', title: 'Samsung Galaxy A56 5G 8/256 GB black, to‘lov oyiga',
    attributes_json: { condition: 'new', pack: 1 }, payment_type: 'installment', stock_status: 'in_stock',
    price_uzs: 410_000, observed_at: asOf + 'T10:00:00+05:00' });
  for (const offset of [-1, 0]) rows.push({ store: demoNames[0], seller_id: 'Juniper Retail',
    external_product_id: 'demo-a17-short', variant_id: 'black-128', title: 'Samsung Galaxy A17 5G 6/128 GB qora yangi',
    payment_type: 'cash', stock_status: 'in_stock', price_uzs: offset === 0 ? 2_500_000 : 2_650_000,
    reference_price_uzs: offset === 0 ? 3_000_000 : null, observed_at: moveDay(asOf, offset) + 'T09:00:00+05:00',
    evidence: 'Synthetic listing extract. Campaign announcement was not supplied.' });
  return rows;
}

export const labeledPairs = [
  ['Samsung Galaxy A56 8/256 GB qora', 'Самсунг A56 8/256 ГБ чёрный', true],
  ['Apple iPhone 16 128 GB oq', 'Айфон 16 128 ГБ белый', true],
  ['Galaxy A56 8/256 GB', 'Galaxy A56 8/128 GB', false],
  ['Galaxy A56 8/256 GB', 'Galaxy A56 6/256 GB', false],
  ['Galaxy A56 8/256 GB', 'Galaxy A55 8/256 GB', false],
  ['Galaxy A56 8/256 GB 1 dona', 'Galaxy A56 8/256 GB 2 pack', false],
  ['Apple iPhone 16 128 GB new', 'iPhone 16 128 ГБ восстановленный', false],
  ['Samsung Galaxy A56 8/256 GB', 'Чехол Samsung Galaxy A56 8/256 ГБ', false],
];

export function fixtureEvaluation() {
  const pairs = labeledPairs.map(([a, b, expected]) => {
    const left = { title: a, attributes: listingAttributes(a) };
    const right = { title: b, attributes: listingAttributes(b) };
    const predicted = lexicalScore(left, right) >= 0.56 && !identityEvidence(left, right).conflicts.length;
    return { a, b, expected, predicted };
  });
  const tp = pairs.filter((item) => item.expected && item.predicted).length;
  const retrieved = pairs.filter((item) => item.predicted).length;
  const relevant = pairs.filter((item) => item.expected).length;
  return { count: pairs.length, precision: retrieved ? tp / retrieved : null, recall: tp / relevant, pairs };
}
