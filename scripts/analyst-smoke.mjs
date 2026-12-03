import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, rmdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright-core';

await mkdir('data', { recursive: true });
const scratch = await mkdtemp(resolve('data', 'analyst-smoke-'));
const port = Number(process.env.BOZORAI_ANALYST_SMOKE_PORT || 4185);
const split = process.argv.includes('--split');
const apiPort = Number(process.env.BOZORAI_ANALYST_SMOKE_API_PORT || port + 1);
const origin = 'http://127.0.0.1:' + port;
const env = { ...process.env, PORT: String(port), BOZORAI_FRONTEND_PORT: String(port), BOZORAI_API_PORT: String(apiPort),
  BOZORAI_MODE: 'demo', BOZORAI_SKIP_SNAPSHOT: '1',
  BOZORAI_OFFLINE: '1', BOZORAI_ENABLE_BGE: '0', BOZORAI_ENABLE_CHRONOS: '0',
  BOZORAI_ADMIN_USERNAME: 'admin', BOZORAI_ADMIN_PASSWORD: 'browser-analyst-test',
  BOZORAI_DEMO_AS_OF: '2026-12-02', BOZORAI_OBSERVED_DB: join(scratch, 'observed.sqlite'), BOZORAI_DEMO_DB: join(scratch, 'demo.sqlite') };
delete env.BOZORAI_OLLAMA_URL;
const scripts = split ? ['backend/server.mjs', 'frontend/server.mjs'] : ['local.mjs'];
const processes = scripts.map((script) => {
  const child = spawn(process.execPath, [script], { env, stdio: ['ignore', 'ignore', 'inherit'], windowsHide: true });
  return { child, quit: new Promise((finish) => child.once('close', finish)) };
});
let browser;

async function axe(page, name) {
  if (!process.env.BOZORAI_AXE_PATH) return;
  await page.addScriptTag({ path: process.env.BOZORAI_AXE_PATH });
  const result = await page.evaluate(() => window.axe.run({ runOnly: {
    type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
  } }));
  assert.deepEqual(result.violations.map(({ id, nodes }) => [id, ...nodes.map(({ target }) => target)]), [], name);
}

try {
  let ready = false;
  for (let n = 0; n < 50 && processes.every(({ child }) => child.exitCode == null); n++) {
    if ((await fetch(origin + '/api/health').catch(() => null))?.ok) { ready = true; break; }
    await delay(150);
  }
  assert.ok(ready);
  if (split) {
    const backend = 'http://127.0.0.1:' + apiPort;
    assert.equal((await fetch(backend + '/shop')).status, 404);
    assert.equal((await fetch(backend + '/api/health')).status, 200);
    assert.equal((await fetch(origin + '/shop')).status, 200);
    const catalog = await fetch(origin + '/api/shop/catalog?category=computers');
    assert.equal(catalog.status, 200);
    assert.ok((await catalog.json()).items.length > 0);
    assert.equal((await fetch(origin + '/api/watchlist', { method: 'POST', headers: { origin: 'https://example.test' } })).status, 403);
  }
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 }, colorScheme: 'dark', reducedMotion: 'reduce',
    acceptDownloads: true, bypassCSP: !!process.env.BOZORAI_AXE_PATH });
  const errors = [];
  const external = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/*', (route) => {
    if (!route.request().url().startsWith(origin + '/')) {
      external.push(route.request().url());
      return route.abort();
    }
    return route.continue();
  });
  await page.goto(origin + '/?mode=demo');
  await page.getByRole('searchbox').waitFor();
  assert.equal(await page.getByRole('heading', { name: 'Smartfon narxlari indeksi' }).count(), 0);
  assert.equal(await page.getByRole('heading', { name: 'Indeks tafsilotlari' }).count(), 0);
  assert.equal(await page.getByRole('link', { name: 'Manbalar va import' }).count(), 0);
  assert.equal(await page.getByRole('link', { name: 'Tekshiruvlar' }).count(), 0);
  if (process.env.BOZORAI_ANALYST_SCREENSHOT) await page.screenshot({ path: process.env.BOZORAI_ANALYST_SCREENSHOT });
  await page.goto(origin + '/admin?view=cases&mode=demo');
  await page.getByLabel('Login', { exact: true }).fill('admin');
  await page.getByLabel('Parol').fill('wrong-admin-password');
  await page.getByRole('button', { name: 'Kirish', exact: true }).click();
  await page.getByText('Login yoki parol xato.').waitFor();
  await page.getByLabel('Parol').fill(env.BOZORAI_ADMIN_PASSWORD);
  await page.getByRole('button', { name: 'Kirish', exact: true }).click();
  await page.getByRole('heading', { name: 'Tekshiruvlar', exact: true }).waitFor();
  assert.deepEqual(await page.locator('#navigation a').allTextContents(), ['Tekshiruvlar', 'Manbalar va import', 'Pilot va model nazorati']);
  await page.goto(origin + '/?mode=demo&view=trends');
  await page.getByText('Indeks grafigi', { exact: true }).click();
  const graph = page.getByRole('img', { name: 'Smartfon narxlari indeksi grafigi' });
  await graph.waitFor();
  assert.equal(await page.getByLabel('Ma’lumotlar to‘plami').isVisible(), false);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 1366);
  await axe(page, 'desktop overview');
  await page.getByLabel('Davr').selectOption('week');
  await page.getByRole('img', { name: 'Haftalik narxlar indeksi grafigi' }).waitFor();
  await page.getByLabel('Interfeys tili').selectOption('ru');
  await page.getByRole('heading', { name: 'Индекс цен', exact: true }).waitFor();
  await page.getByLabel('Язык интерфейса').selectOption('uz');
  await page.getByLabel('Davr').selectOption('');
  await page.getByText('Indeks grafigi', { exact: true }).click();
  await graph.waitFor();
  await graph.focus();
  await page.keyboard.press('ArrowLeft');
  assert.equal(await graph.locator('.chart-tooltip').getAttribute('hidden'), null);
  await page.keyboard.press('Enter');
  await page.waitForURL('**date=2026-12-01');
  await page.goBack();
  await page.getByText('Indeksga ta’sir qilgan mahsulotlar', { exact: true }).click();
  await page.getByRole('heading', { name: 'Kunlik hissa' }).waitFor();
  const contributor = page.locator('.contributor').getByText(/Galaxy A56/).first();
  await contributor.click();
  await page.getByRole('heading', { name: 'Sotuvchi takliflari' }).waitFor();
  await page.getByText(/410 000/).first().waitFor();
  const retailChart = page.getByRole('img', { name: 'Naqd narx tarixi grafigi' });
  await retailChart.focus();
  await page.keyboard.press('ArrowLeft');
  await page.getByText('Narx va dalillar jadvali').click();
  assert.equal(await page.locator('tr[data-selected]').count(), 1);
  assert.equal(await page.getByRole('button', { name: 'Mahalliy ajratishni tekshirish' }).count(), 0);
  await page.goto(origin + '/admin?view=cases&mode=demo');
  await page.getByRole('link', { name: 'Chegirma tafovuti', exact: true }).first().click();
  await page.getByRole('heading', { name: 'Dalil va hisob' }).waitFor();
  await page.getByRole('img', { name: 'Tekshiruv narxlari grafigi' }).waitFor();
  await page.locator('.claim-score').getByText('20%', { exact: true }).waitFor();
  await page.locator('.reference-score').getByText('4%', { exact: true }).waitFor();
  assert.match(await page.locator('.stat-grid').innerText(), /4 800 000/);
  assert.match(await page.locator('.stat-grid').innerText(), /6 000 000/);
  assert.match(await page.locator('.stat-grid').innerText(), /5 000 000/);
  await page.getByLabel('Tahlilchi izohi').fill('Fixture smoke · dalil tekshirildi.');
  await page.getByRole('button', { name: 'Tekshiruvni boshlash', exact: true }).click();
  await page.getByText('Qaror saqlandi.', { exact: true }).waitFor();
  await page.reload();
  await page.getByText('Qarorlar tarixi', { exact: true }).click();
  await page.getByText(/Fixture smoke · dalil tekshirildi/).waitFor();
  const pending = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Dalillarni yuklab olish' }).click();
  const artifact = JSON.parse(await readFile(await (await pending).path(), 'utf8'));
  assert.equal(artifact.status, 'review');
  assert.equal(artifact.mode, 'demo');
  assert.equal(artifact.saving, 0.04);
  assert.equal(artifact.inputs.length, 30);
  await page.setViewportSize({ width: 1920, height: 1080 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 1920);
  await axe(page, 'projector case');
  if (process.env.BOZORAI_CASE_SCREENSHOT) await page.screenshot({ path: process.env.BOZORAI_CASE_SCREENSHOT });
  await page.getByRole('button', { name: 'Tekshiruvni yopish', exact: true }).click();
  await page.locator('.status-label').filter({ hasText: /^Yopildi$/ }).waitFor();
  await page.getByRole('button', { name: 'Tekshiruvni qayta ochish', exact: true }).click();
  await page.locator('.status-label').filter({ hasText: /^Ochiq$/ }).waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
  await page.goto(origin + '/?view=trends&mode=observed');
  await page.locator('main').getByRole('link', { name: 'Kuzatilgan mahsulotlar', exact: true }).click();
  await page.getByRole('button', { name: 'Mahsulot qo‘shish' }).click();
  const search = page.getByRole('searchbox');
  await search.fill('fixture-no-such-phone-555444');
  await search.press('Enter');
  await page.getByText('Mos taklif topilmadi.').waitFor();
  await page.goto(origin + '/?view=trends&mode=observed');
  await page.getByText('Indeks grafigi', { exact: true }).click();
  await page.getByText('Taqqoslanadigan smartfon narxlari hali yig‘ilmagan.').waitFor();
  await page.goto(origin + '/admin?mode=observed');
  await page.getByLabel('CSV, Excel yoki JSON fayli').waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
  assert.equal(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), true);
  await axe(page, 'mobile empty observed sources');
  await page.goto(origin + '/');
  const shopperSearch = page.getByRole('searchbox', { name: 'Mahsulot nomi yoki do‘kon havolasi' });
  const query = 'Galaxy A57 256 GB';
  await shopperSearch.fill(query);
  await shopperSearch.press('Enter');
  await page.waitForURL((url) => url.pathname === '/shop' && url.searchParams.get('q') === query);
  assert.equal(await page.locator('#q').inputValue(), query);
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme), 'light');
  await page.getByRole('button', { name: 'Menyuni ochish' }).click();
  assert.equal(await page.locator('#navigation a[aria-current="page"]').textContent(), 'Narx qidirish');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Menyuni ochish' }).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  console.log('PASS analyst ' + (split ? '(separate frontend and backend) ' : '') + '· offline assets, dates and Back, 390/1366/1920 widths, index/contributor, evidence chart/table, deterministic fallback, persistent review and JSON export, empty observed and empty search' +
    (process.env.BOZORAI_AXE_PATH ? ' · axe WCAG 2.1 A/AA on three screens' : ''));
} finally {
  await browser?.close();
  for (const { child } of processes) if (child.exitCode == null) child.kill();
  await Promise.all(processes.map(({ quit }) => quit));
  for (const file of ['demo.sqlite', 'observed.sqlite']) {
    for (const suffix of ['', '-shm', '-wal']) await rm(join(scratch, file + suffix), { force: true });
  }
  await rmdir(scratch);
}
