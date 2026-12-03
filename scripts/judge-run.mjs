import { mkdirSync, writeFileSync } from 'node:fs';

const origin = new URL(process.argv[2] || 'http://127.0.0.1:4174');
if (origin.protocol !== 'http:' || origin.hostname !== '127.0.0.1' || origin.username || origin.password || origin.pathname !== '/') {
  throw new Error('Use the local BozorAI origin.');
}
const base = new URL('/api/analyst/judges', origin);
const login = await fetch(new URL('/api/admin/login', origin), {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ username: process.env.BOZORAI_ADMIN_USERNAME || 'admin', password: process.env.BOZORAI_ADMIN_PASSWORD }),
});
if (!login.ok) throw new Error('Use the configured BozorAI administrator credentials.');
const cookie = login.headers.get('set-cookie').split(';')[0];
async function api(action, value) {
  const url = new URL(base.href + (action ? '/' + action : ''));
  url.searchParams.set('mode', 'observed');
  const result = await fetch(url, value === undefined ? {} :
    { method: 'POST', body: JSON.stringify(value), signal: AbortSignal.timeout(120_000), headers: { 'content-type': 'application/json', cookie } });
  const body = await result.json();
  if (!result.ok) throw new Error(body.error);
  return body;
}
const report = await api('refresh', {});
let data = await api('');
console.log('Retailer checks: ' + report.checks.length + ', verified: ' + report.checks.filter((item) => item.offerId).length);
for (const item of report.checks.filter((entry) => entry.error)) console.log('  ' + item.url + ' · ' + item.error);
const byId = Object.fromEntries(data.variants.map(({ id, offers }) => [id, offers]));
const samples = [];
for (const variant of data.variants) {
  const offers = [...variant.offers].sort((a, b) => Number(b.stock === 'in_stock') - Number(a.stock === 'in_stock') ||
    Number(!!b.specs) - Number(!!a.specs));
  const a = offers[0];
  const b = a && offers.find((offer) => offer.store !== a.store);
  if (b) samples.push({ expected: 'same', a, b });
}
const a = byId['a57-gray-128']?.[0];
const b = a && byId['a57-gray-256']?.find((offer) => offer.store !== a.store && offer.stock === 'in_stock');
if (a && b) samples.push({ expected: 'different', a, b });
const runs = [];
if (data.model.configured) for (const { expected, a, b } of samples) {
  try {
    const result = await api('compare', { leftId: a.offerId, rightId: b.offerId });
    runs.push({ expected, ...result });
    console.log([a.store + ' ' + a.title, b.store + ' ' + b.title, result.modelDecision + ' / ' + result.result,
      Math.round(result.milliseconds) + ' ms', result.evidence.map(({ field }) => field).join(', ')].join(' · '));
  } catch (error) {
    console.log('Qwen: ' + error.message);
    runs.push({ expected, a: a.offerId, b: b.offerId, error: error.message });
  }
}
data = await api('');
mkdirSync('data', { recursive: true });
writeFileSync('data/judges-latest-report.json', JSON.stringify({ captured: report, variants: data.variants, model: data.model, runs }, null, 2) + '\n');
