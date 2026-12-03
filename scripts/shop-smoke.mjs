import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, rm, rmdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright-core';

const port = Number(process.env.BOZORAI_SHOP_SMOKE_PORT || 4181);
const site = 'http://127.0.0.1:' + port;
const axe = process.env.BOZORAI_AXE_PATH;
await mkdir('data', { recursive: true });
const scratch = await mkdtemp(resolve('data', 'shop-smoke-'));
const env = { ...process.env, PORT: String(port), BOZORAI_MODE: 'observed', BOZORAI_UZUM_PUBLIC: '0',
  BOZORAI_ENABLE_CHRONOS: '0', BOZORAI_ENABLE_BGE: '0',
  BOZORAI_OBSERVED_DB: join(scratch, 'observed.sqlite'), BOZORAI_DEMO_DB: join(scratch, 'demo.sqlite') };
const runtime = spawn(process.execPath, ['local.mjs'], { env, stdio: ['ignore', 'ignore', 'inherit'], windowsHide: true });
const stopped = new Promise((finish) => runtime.once('exit', finish));
let browser;

async function accessibility(page, mode) {
  if (!axe) return;
  await page.addScriptTag({ path: axe });
  const results = await page.evaluate(() => window.axe.run({ runOnly: {
    type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
  } }));
  assert.deepEqual(results.violations.map(({ id, nodes }) => ({ id, targets: nodes.map(({ target }) => target) })), [], mode);
}
try {
  let ready = false;
  for (let i = 0; i < 50 && runtime.exitCode == null; i++) {
    if ((await fetch(site + '/api/health').catch(() => null))?.ok) { ready = true; break; }
    await delay(150);
  }
  assert.ok(ready, 'Test server did not start');
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 930 }, bypassCSP: !!axe, colorScheme: 'light' });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(site + '/shop');
  const firstCard = page.locator('#result-list .offer-card').first();
  const rows = firstCard.locator('.offer-table tbody tr');
  await rows.nth(1).waitFor({ timeout: 45000 });
  await page.locator('#offer-picks').getByText('Eng arzon narx', { exact: true }).waitFor();
  assert.ok(await rows.locator('.store-mark img').count() >= 2);
  const retailers = await rows.locator('.store-button > span:last-child').allTextContents();
  const priceColumn = firstCard.getByRole('columnheader', { name: 'Narx', exact: true });
  assert.equal(await priceColumn.getAttribute('aria-sort'), 'ascending');
  const before = await rows.first().locator('td.price-cell').innerText();
  await priceColumn.getByRole('button').click();
  assert.equal(await priceColumn.getAttribute('aria-sort'), 'descending');
  assert.notEqual(await rows.first().locator('td.price-cell').innerText(), before);
  await priceColumn.getByRole('button').click();
  const specs = firstCard.getByText('Xususiyatlar va funksiyalar', { exact: true });
  await specs.click();
  await firstCard.getByRole('rowheader', { name: 'Ichki xotira' }).waitFor();
  await specs.click();
  const graph = page.getByRole('img', { name: 'Do‘konlar bo‘yicha naqd narx grafigi' });
  await page.getByText('Narx tarixini ko‘rish', { exact: true }).click();
  await graph.waitFor();
  await graph.focus();
  await page.keyboard.press('ArrowLeft');
  assert.match(await page.locator('.cross-history .chart-caption').textContent(), /so‘m/);
  for (const range of ['60 kun', '90 kun', '30 kun']) {
    const toggle = page.getByRole('button', { name: range, exact: true });
    await toggle.click();
    assert.equal(await toggle.getAttribute('aria-pressed'), 'true');
  }
  if (process.env.BOZORAI_SHOP_SCREENSHOT) {
    await page.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0); });
    await page.screenshot({ path: process.env.BOZORAI_SHOP_SCREENSHOT });
  }
  await accessibility(page, 'light search');
  await page.getByRole('button', { name: 'Ixcham ko‘rinish' }).click();
  assert.equal(await page.locator('html').getAttribute('data-density'), 'compact');
  await page.evaluate(() => localStorage.setItem('bozorai:theme', 'dark'));
  await page.emulateMedia({ colorScheme: 'dark' });
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
  const target = page.getByRole('button', { name: 'Maqsad narxi', exact: true });
  await target.click();
  const dialog = page.getByRole('dialog');
  await dialog.waitFor();
  await dialog.getByRole('spinbutton').fill('10000000');
  await dialog.getByRole('button', { name: 'Saqlash' }).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.getByText('Maqsad narxi saqlandi.').waitFor();
  const history = await page.getByRole('link', { name: 'Dalillar' }).getAttribute('href');
  await page.locator('#nav-watch').click();
  await page.getByText('Maqsadga yetdi').waitFor();
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
  assert.equal(await page.locator('html').getAttribute('data-density'), 'compact');
  await page.getByRole('button', { name: 'Narxlarni tekshirish' }).click();
  await page.getByText('1 ta taklif tekshirildi.').waitFor({ timeout: 15000 });
  await page.setViewportSize({ width: 390, height: 850 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
  await accessibility(page, 'mobile watchlist');
  await page.getByRole('button', { name: 'Maqsad', exact: true }).click();
  await dialog.getByRole('button', { name: 'O‘chirish', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.getByText('Maqsad narxi o‘chirildi.').waitFor();
  await page.getByRole('button', { name: /taklifini o‘chirish/ }).click();
  await page.getByText('Hali taklif saqlanmagan').waitFor();
  await page.goto(new URL(history, site).href);
  await page.getByRole('heading', { level: 1 }).waitFor();
  assert.equal(new URL(page.url()).searchParams.get('view'), 'product');
  await page.goto(site + '/shop');
  const input = page.getByRole('textbox', { name: 'Mahsulot modeli yoki do‘kon havolasi' });
  await input.fill('iPhone 16 128GB');
  await input.press('Enter');
  await page.locator('#result-list .offer-heading').filter({ hasText: 'iPhone 16' }).first().waitFor({ timeout: 45000 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
  await input.fill('no-such-hackathon-product-424242');
  await input.press('Enter');
  await page.getByText('Mos taklif topilmadi').waitFor();
  await page.goto(site + '/shop?view=stores');
  assert.equal(new URL(page.url()).searchParams.get('view'), 'catalog');
  await page.goto(site + '/');
  await page.getByRole('link', { name: 'MiOnline', exact: true }).click();
  await page.locator('#directory-category').selectOption('phones');
  await page.locator('#directory-brand').selectOption('xiaomi');
  await page.locator('#directory-form').getByRole('button', { name: 'Qidirish', exact: true }).click();
  await page.getByRole('link', { name: 'Keyingi', exact: true }).click();
  await page.locator('.directory-card').first().waitFor();
  assert.equal(await page.locator('.directory-card').count(), 24);
  assert.equal(await page.locator('#directory-brand').inputValue(), 'xiaomi');
  assert.equal(await page.locator('#directory-source').inputValue(), 'mionline');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
  await page.goto(site + '/shop?view=deals');
  await page.locator('#directory-results > :is(.directory-grid,.empty)').waitFor();
  assert.deepEqual(errors, []);
  console.log('PASS storefront · ' + retailers.join(', ') + ' · sorting, specs, chart ranges, keyboard, targets, preferences, mobile, and empty states' + (axe ? ' · axe WCAG 2.1 A/AA' : ''));
} finally {
  await browser?.close();
  if (runtime.exitCode == null) runtime.kill();
  await stopped;
  for (const file of ['demo.sqlite', 'observed.sqlite']) {
    for (const suffix of ['', '-shm', '-wal']) await rm(join(scratch, file + suffix), { force: true });
  }
  await rmdir(scratch);
}
