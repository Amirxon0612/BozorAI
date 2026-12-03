import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, rm, rmdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright-core';

await mkdir('data', { recursive: true });
const scratch = await mkdtemp(resolve('data', 'judge-smoke-'));
const port = Number(process.env.BOZORAI_JUDGE_SMOKE_PORT || 4186);
const origin = 'http://127.0.0.1:' + port;
const env = { ...process.env, PORT: String(port), BOZORAI_OFFLINE: '1', BOZORAI_MODE: 'observed',
  BOZORAI_ADMIN_USERNAME: 'admin', BOZORAI_ADMIN_PASSWORD: 'browser-judge-password',
  BOZORAI_ENABLE_BGE: '0', BOZORAI_ENABLE_CHRONOS: '0',
  BOZORAI_OBSERVED_DB: join(scratch, 'observed.sqlite'), BOZORAI_DEMO_DB: join(scratch, 'demo.sqlite') };
for (const key of ['BOZORAI_LLAMA_URL', 'BOZORAI_OLLAMA_URL', 'BOZORAI_SKIP_SNAPSHOT']) delete env[key];
const child = spawn(process.execPath, ['local.mjs'], { env, stdio: ['ignore', 'ignore', 'inherit'], windowsHide: true });
const quit = new Promise((done) => child.once('exit', done));
let browser;
try {
  let ready = false;
  for (let retry = 0; retry < 50 && child.exitCode == null; retry++) {
    if ((await fetch(origin + '/api/health').catch(() => null))?.ok) { ready = true; break; }
    await delay(150);
  }
  assert.ok(ready, 'The replay server started');
  const pilot = await fetch(origin + '/api/analyst/judges?mode=observed').then((result) => result.json());
  assert.equal(pilot.captured.replayed, true);
  assert.equal(pilot.model.configured, false);
  assert.ok(pilot.variants.filter((item) => item.offers.some((offer) => offer.stock === 'in_stock')).length >= 5);
  assert.ok(pilot.traces.some((item) => item.result === 'same' && item.evidence.some((field) => field.field === 'storage')));
  assert.ok(pilot.traces.some((item) => item.result === 'different' && item.conflicts.includes('storage')));
  assert.ok(pilot.traces.every((item) => item.fingerprint && item.provider === 'llama.cpp'));
  const blocked = await fetch(origin + '/api/analyst/judges/refresh?mode=observed', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}',
  });
  assert.equal(blocked.ok, false);
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 1366, height: 1024 }, bypassCSP: !!process.env.BOZORAI_AXE_PATH });
  const external = [], errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/*', (route) => {
    if (route.request().url().startsWith(origin + '/')) return route.continue();
    external.push(route.request().url());
    return route.abort();
  });
  await page.goto(origin + '/?view=discount&mode=demo');
  await page.getByRole('button', { name: 'Demo misolini tekshirish' }).click();
  await page.getByRole('heading', { name: 'Shubhali chegirma' }).waitFor();
  assert.match(await page.locator('.discount-metrics').innerText(), /20%/);
  assert.match(await page.locator('.discount-metrics').innerText(), /4%/);
  await page.getByRole('button', { name: 'Kuzatuvga qo‘shish' }).click();
  const sharedListing = pilot.variants.find(({ id }) => id === 'a57-gray-256').offers[0].url;
  await page.goto(origin + '/share/discount?' + new URLSearchParams({ text: 'Bozor Scan ' + sharedListing }));
  assert.equal(await page.getByLabel('Mahsulot havolasi').inputValue(), sharedListing);
  await page.locator('.discount-output .panel').first().waitFor();
  if (await page.getByRole('heading', { name: 'Sotuvchi taklifini tanlang' }).count()) await page.locator('.discount-output button').first().click();
  await page.getByRole('heading', { name: 'Dalil yetarli emas' }).waitFor();
  await page.getByLabel('Interfeys tili').selectOption('ru');
  await page.getByRole('heading', { name: 'Проверка скидки' }).waitFor();
  await page.getByLabel('Язык интерфейса').selectOption('uz');
  await page.goto(origin + '/?view=compare');
  const search = page.getByRole('searchbox');
  await search.fill('Samsung Galaxy A57 8/256 GB Gray');
  await search.press('Enter');
  const boxes = page.locator('.variant-option input[type=checkbox]');
  await boxes.nth(1).waitFor();
  const start = page.getByRole('button', { name: 'Solishtirish', exact: true });
  assert.ok(await start.isDisabled());
  await boxes.nth(0).check();
  assert.ok(await start.isDisabled());
  await boxes.nth(1).check();
  await start.click();
  await page.locator('.variant-summary').nth(1).waitFor();
  await page.locator('.variant-results meter').first().waitFor();
  await page.locator('.variant-results .cross-history svg').waitFor();
  await page.getByRole('heading', { name: 'Xususiyatlar', exact: true }).waitFor();
  assert.ok(await boxes.count() >= 4);
  await boxes.nth(2).check();
  await boxes.nth(3).check();
  for (const box of (await boxes.all()).slice(4)) assert.ok(await box.isDisabled());
  await start.click();
  await page.locator('.variant-summary').nth(3).waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
  await page.setViewportSize({ width: 1366, height: 1024 });
  await search.fill(pilot.variants.find(({ id }) => id === 'a57-gray-256').offers[0].url);
  await search.press('Enter');
  await boxes.nth(1).waitFor();
  assert.equal(await page.locator('.variant-option input:checked').count(), 0);
  await page.goto(origin + '/?view=products');
  await page.getByRole('button', { name: 'Mahsulot qo‘shish' }).click();
  await page.getByRole('searchbox').fill('Galaxy A57');
  await page.getByRole('searchbox').press('Enter');
  await page.getByRole('button', { name: 'Kuzatuvga qo‘shish' }).first().click();
  await page.locator('.tracked-card').waitFor();
  await page.reload();
  await page.locator('.tracked-card .cross-history svg').waitFor();
  await page.getByRole('button', { name: 'Olib tashlash' }).click();
  await page.getByRole('heading', { name: 'Kuzatuv ro‘yxati bo‘sh' }).waitFor();
  await page.goto(origin + '/');
  await page.getByLabel('Interfeys tili').selectOption('ru');
  await page.getByRole('link', { name: 'Uzum Market', exact: true }).click();
  await page.getByRole('heading', { name: 'Каталог товаров' }).waitFor();
  await page.locator('#directory-source option[value="uzum"]').waitFor({ state: 'attached' });
  assert.equal(await page.locator('#directory-source').inputValue(), 'uzum');
  await page.getByRole('link', { name: 'Сравнение вариантов' }).click();
  await page.getByRole('heading', { name: 'Сравнение вариантов' }).waitFor();
  await page.getByLabel('Язык интерфейса').selectOption('uz');
  await page.goto(origin + '/admin?mode=observed&view=pilot');
  await page.getByLabel('Login', { exact: true }).fill('admin');
  await page.getByLabel('Parol').fill(env.BOZORAI_ADMIN_PASSWORD);
  await page.getByRole('button', { name: 'Kirish', exact: true }).click();
  await page.getByRole('heading', { name: 'Bir xil telefon. Qancha farq?' }).waitFor();
  const variant = page.getByLabel('Telefon variantini tanlang');
  assert.equal(await variant.inputValue(), 'a57-gray-256');
  const gray = pilot.variants.find(({ id }) => id === 'a57-gray-256');
  const prices = gray.offers.filter(({ stock }) => stock === 'in_stock').map(({ price }) => price);
  const spread = (Math.max(...prices) - Math.min(...prices)) / 100;
  assert.equal(Number((await page.locator('.price-metric').innerText()).replace(/[^0-9]/g, '')), spread);
  await variant.selectOption('a57-navy-256');
  assert.match(page.url(), /variant=a57-navy-256/);
  assert.equal(await page.locator('.offer-line').count(), pilot.variants.find(({ id }) => id === 'a57-navy-256').offers.filter(({ stock }) => stock === 'in_stock').length);
  await variant.selectOption('a57-gray-256');
  assert.equal(await page.getByRole('button', { name: 'Do‘kon narxlarini yangilash' }).count(), 0);
  await page.getByRole('button', { name: '128 GB va 256 GB' }).click();
  await page.getByRole('heading', { name: 'Xotira hajmi boshqa' }).waitFor();
  assert.equal(await page.locator('.compare-cash').count(), 2);
  await page.getByText('Qwen dalillarini ochish', { exact: true }).click();
  await page.locator('.compare-stage').getByText(/Model SHA-256/).waitFor();
  if (process.env.BOZORAI_AXE_PATH) {
    await page.addScriptTag({ path: process.env.BOZORAI_AXE_PATH });
    const violations = await page.evaluate(async () => (await window.axe.run({ runOnly: {
      type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
    } })).violations.map(({ id, nodes }) => [id, ...nodes.map((item) => item.target)]));
    assert.deepEqual(violations, []);
  }
  await page.getByText('Qwen dalillarini ochish', { exact: true }).click();
  await page.getByRole('button', { name: '128 GB narxlarini ko‘rish' }).click();
  assert.equal(await variant.inputValue(), 'a57-gray-128');
  assert.match(page.url(), /variant=a57-gray-128/);
  await variant.selectOption('a57-gray-256');
  await page.getByRole('button', { name: 'Tanlangan variant' }).click();
  if (process.env.BOZORAI_JUDGE_SCREENSHOT) {
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: process.env.BOZORAI_JUDGE_SCREENSHOT, animations: 'disabled' });
  }
  await page.getByRole('link', { name: 'Narx tarixini ochish', exact: true }).click();
  await page.getByRole('heading', { name: 'Do‘konlar bo‘yicha narx tarixi' }).waitFor();
  const graph = page.getByRole('img', { name: 'Do‘konlar bo‘yicha naqd narx grafigi' });
  await graph.waitFor();
  assert.ok(await graph.locator('.cross-line').count() > 0);
  await graph.focus();
  await page.keyboard.press('ArrowLeft');
  assert.deepEqual(await page.locator('.cross-history .chart-caption').count(), 1);
  await page.getByRole('button', { name: '24 soat', exact: true }).click();
  await page.getByRole('button', { name: /Olcha/ }).first().click();
  await graph.waitFor();
  await page.getByText('Do‘konlar bo‘yicha narx dalillari', { exact: true }).first().click();
  assert.ok(await page.locator('tr[data-selected]').count());
  if (process.env.BOZORAI_HISTORY_SCREENSHOT) await page.screenshot({ path: process.env.BOZORAI_HISTORY_SCREENSHOT });
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
  await page.getByRole('link', { name: 'Narxlarni tekshirishga qaytish' }).click();
  assert.equal(await variant.inputValue(), 'a57-gray-256');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
  if (process.env.BOZORAI_JUDGE_MOBILE_SCREENSHOT) {
    await page.screenshot({ path: process.env.BOZORAI_JUDGE_MOBILE_SCREENSHOT, fullPage: true });
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  console.log('PASS judge offline replay · saved local Qwen evidence, hard storage mismatch, retailer history chart and table, keyboard, 390px mobile');
} finally {
  await browser?.close();
  if (child.exitCode == null) child.kill();
  await quit;
  for (const file of ['observed.sqlite', 'demo.sqlite']) for (const suffix of ['', '-wal', '-shm']) await rm(join(scratch, file + suffix), { force: true });
  await rmdir(scratch);
}
