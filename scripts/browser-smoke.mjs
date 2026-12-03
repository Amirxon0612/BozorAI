import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, writeFile, rm, rmdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright-core';

await mkdir('data', { recursive: true });
const scratch = await mkdtemp(resolve('data', 'browser-smoke-'));
const port = Number(process.env.BOZORAI_SMOKE_PORT || 4178);
const origin = 'http://127.0.0.1:' + port;
const env = { ...process.env, PORT: String(port), BOZORAI_MODE: 'demo', BOZORAI_UZUM_PUBLIC: '0',
  BOZORAI_ADMIN_USERNAME: 'admin', BOZORAI_ADMIN_PASSWORD: 'browser-import-test',
  BOZORAI_ENABLE_CHRONOS: '0', BOZORAI_ENABLE_BGE: '0', BOZORAI_DEMO_AS_OF: '2026-12-02',
  BOZORAI_OBSERVED_DB: join(scratch, 'observed.sqlite'), BOZORAI_DEMO_DB: join(scratch, 'demo.sqlite') };
const runtime = spawn(process.execPath, ['local.mjs'], { env, stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true });
let browser;
const quit = new Promise((done) => runtime.once('exit', done));
const manifest = ['import.json', 'demo.sqlite', 'observed.sqlite'];
try {
  let ready = false;
  for (let n = 0; n < 50 && runtime.exitCode == null; n++) {
    const health = await fetch(origin + '/api/health').catch(() => null);
    if (health?.ok) { ready = true; break; }
    await delay(150);
  }
  assert.ok(ready, 'Test server did not start');
  const store1 = 'E2E Cedar';
  const store2 = 'E2E Willow';
  const base = { seller_id: 'E2E seller', external_product_id: 'E2E-256-black', variant_id: 'v256',
    model_number: 'A56', brand: 'Samsung', price_uzs: 4_890_000, stock_status: 'in_stock', observed_at: '2026-12-02T12:00:00+05:00' };
  const rows = [{ ...base, store: store1, title: 'Samsung A56 256 GB black E2E' },
    { ...base, store: store2, title: 'Самсунг A56 256 ГБ чёрный E2E', price_uzs: 4_790_000, shipping_uzs: 20_000 },
    { ...base, store: store2, title: 'Invalid example', price_uzs: 0 }];
  await writeFile(join(scratch, 'import.json'), JSON.stringify(rows));
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(origin + '/admin');
  await page.getByLabel('Login', { exact: true }).fill('admin');
  await page.getByLabel('Parol').fill(env.BOZORAI_ADMIN_PASSWORD);
  await page.getByRole('button', { name: 'Kirish', exact: true }).click();
  await page.getByRole('button', { name: 'Chiqish', exact: true }).waitFor();

  await page.goto(origin + '/monitor?mode=demo');
  await page.getByRole('heading', { name: 'Market overview' }).waitFor();
  await page.getByText('Synthetic demo data', { exact: true }).waitFor();
  await page.getByRole('button', { name: '30D' }).click();
  await page.getByRole('link', { name: 'Inspect offer' }).click();
  await page.getByText('The advertised discount is 28.6%, but the current price equals the median observed price during the comparison period.').waitFor();
  const evidence = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export evidence' }).click();
  assert.match((await evidence).suggestedFilename(), /^bozorai-evidence-/);
  await page.getByRole('button', { name: 'Generate forecast' }).click();
  await page.getByText(/Last observed price baseline · disabled/).waitFor();
  await page.getByRole('button', { name: 'Observed', exact: true }).click();
  await page.getByText('Observed dataset', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Intraday', exact: true }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Intraday', exact: true }).getAttribute('aria-pressed'), 'true');
  assert.ok(await page.locator('.chart-dot').count() >= 2);
  await page.getByRole('link', { name: 'Data & models', exact: true }).click();
  await page.getByLabel('Upload CSV or JSON').setInputFiles(join(scratch, 'import.json'));
  await page.getByRole('button', { name: 'Import observations' }).click();
  await page.getByText('2 imported · 0 duplicates · 1 rejected.', { exact: true }).waitFor();
  await page.getByText(/Row 3 · Price is out of range/).waitFor();
  await page.getByRole('button', { name: 'Import observations' }).click();
  await page.getByText('0 imported · 2 duplicates · 1 rejected.', { exact: true }).waitFor();

  await page.getByRole('link', { name: 'Matching review' }).click();
  await page.getByLabel('Anchor listing').selectOption({ label: store1 + ' · ' + rows[0].title });
  const candidate = page.locator('.review-item').filter({ hasText: rows[1].title });
  await candidate.getByRole('button', { name: 'Approve exact match' }).click();
  await page.getByText('Approved', { exact: true }).waitFor();
  await page.getByRole('link', { name: 'Compare products' }).click();
  await page.getByRole('searchbox', { name: 'Search products' }).fill('самсунг A56 E2E');
  await page.getByRole('link', { name: /Samsung A56 256 GB black E2E/ }).click();
  await page.getByRole('link', { name: store1 }).waitFor();
  await page.getByRole('link', { name: store2 }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Generate forecast' }).isEnabled(), false);
  await page.getByText(/Insufficient history. 1 consecutive observed days available/).waitFor();
  assert.equal(await page.getByText('Unknown', { exact: true }).count() > 0, true);
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
  assert.deepEqual(errors, []);
  console.log('PASS browser · import, idempotency, persisted review, multilingual search, comparison, evidence download, fallback and insufficient forecast, mobile width.');
} finally {
  await browser?.close();
  if (runtime.exitCode == null) { runtime.kill(); await quit; }
  for (const file of [...manifest, 'demo.sqlite-wal', 'demo.sqlite-shm', 'observed.sqlite-wal', 'observed.sqlite-shm']) {
    await rm(join(scratch, file), { force: true });
  }
  await rmdir(scratch);
}
