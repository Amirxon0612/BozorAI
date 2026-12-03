import { chromium } from 'playwright-core';
import { publicIPv4 } from './public-network.mjs';

const selector = (id) => '[data-test-id="' + id + '"]';
const storefronts = ['uzum.uz', 'www.uzum.uz'];
const dependencies = [...storefronts, 'id.uzum.uz', 'api.uzum.uz', 'graphql.uzum.uz',
  'customer-resources.uzum.uz', 'static.uzum.uz', 'cdn.growthbook.io'];
const integer = (value) => {
  const match = value?.trim().match(/^([\d\s\u00a0\u202f]+)(?:so[’'ʻ‘`]?m|сум)?\s*$/i);
  return match ? Number(match[1].replace(/[^0-9]/g, '')) : null;
};

async function renderedListing(context, target, report) {
  const page = await context.newPage();
  try {
    const nav = await page.goto(target.url, { waitUntil: 'commit', timeout: 12_000 });
    if (!nav?.ok() || !storefronts.includes(new URL(page.url()).hostname)) throw new Error('Storefront HTTP ' + (nav?.status() ?? 'unavailable'));
    await page.locator(selector('text__product-price')).filter({ visible: true }).first().waitFor({ state: 'visible', timeout: 11_000 });
    await page.waitForFunction(() => {
      const seller = document.querySelector('[data-test-id="text__seller-name"], [data-test-id="block__seller-info"] a[href*="/shop/"]');
      return Boolean(seller?.textContent?.trim() || document.querySelector('meta[property="product:brand"]')?.content?.trim());
    }, null, { timeout: 8000 });
    const data = await page.evaluate(() => {
      const read = (id) => {
        const matches = [...document.querySelectorAll('[data-test-id="' + id + '"]')];
        return (matches.find((element) => element.getClientRects().length) ?? matches[0])?.textContent?.trim();
      };
      const sellerBlock = document.querySelector('[data-test-id="block__seller-info"]');
      const sellerLink = sellerBlock?.querySelector('a[href*="/shop/"]');
      return {
        title: read('text__product-name') || document.querySelector('h1')?.textContent?.trim(),
        seller: read('text__seller-name') || sellerLink?.textContent?.trim() ||
          document.querySelector('meta[property="product:brand"]')?.content?.trim(),
        price: read('text__product-price'),
        reference: read('text__product-old-price'),
        canonical: document.querySelector('link[rel="canonical"]')?.href,
        image: document.querySelector('meta[property="og:image"]')?.content,
        stockText: read('button__add-to-cart'),
        chosen: Array.from(document.querySelectorAll('[data-test-id="title_characteristic"]')).map((label) => [
          label.textContent?.trim(), label.parentElement.querySelector('[data-test-id="text__selected-sku-value"]')?.textContent?.trim(),
        ]),
        canAddToCart: Array.from(document.querySelectorAll('button')).some((button) => button.getClientRects().length &&
          !button.disabled && /savatga qo|добавить в корзину/iu.test(button.textContent ?? '')),
      };
    });
    const requested = new URL(target.url);
    const final = new URL(page.url());
    const canonicalSku = data.canonical && new URL(data.canonical).searchParams.get('skuId');
    if (final.pathname !== requested.pathname || final.searchParams.get('skuId') !== target.sku ||
        canonicalSku && canonicalSku !== target.sku) throw new Error('Could not confirm requested variant URL.');
    if (!data.title || !data.seller) throw new Error('Product title or seller was missing.');
    const listing = integer(data.price);
    if (!listing) throw new Error('Rendered price format was not recognized.');
    return {
      target: target.id, title: data.title, seller: data.seller, currency: 'UZS', sku: target.sku,
      url: target.url, observedAt: new Date().toISOString(), kind: 'rendered_listing',
      listing, reference: integer(data.reference), rawPrice: data.price, image: data.image, chosen: data.chosen,
      stock: /нет в наличии|sotuvda yo.q|mavjud emas/iu.test(data.stockText ?? '') ? 'out_of_stock' : data.canAddToCart ? 'in_stock' : 'unknown',
      evidence: 'Price rendered on the public product page.',
    };
  } catch (error) {
    report?.(target.id, String(error.message).split('\n')[0].slice(0, 120));
    return null;
  } finally {
    await page.close();
  }
}

export async function renderUzum(targets, report) {
  const options = process.env.BROWSER_PATH
    ? { executablePath: process.env.BROWSER_PATH }
    : { channel: process.env.BROWSER_CHANNEL || 'msedge' };
  const resolutions = await Promise.allSettled(dependencies.map(async (host) => [host, await publicIPv4(host)]));
  const addresses = new Map(resolutions.filter((entry) => entry.status === 'fulfilled').map((entry) => entry.value));
  if (!addresses.has('uzum.uz')) throw new Error('Public Uzum address did not resolve.');
  const maps = [...addresses].map(([host, ip]) => 'MAP ' + host + ' ' + ip);
  const browser = await chromium.launch({ ...options, headless: true, timeout: 12_000,
    args: ['--host-resolver-rules=' + [...maps, 'MAP * ~NOTFOUND'].join(',')] });
  try {
    const context = await browser.newContext({ locale: 'uz-UZ', serviceWorkers: 'block' });
    await context.route('**/*', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const storefront = storefronts.includes(url.hostname);
      if (url.protocol !== 'https:' || url.port || !addresses.has(url.hostname) ||
          request.isNavigationRequest() && !storefront ||
          url.hostname === 'cdn.growthbook.io' && request.resourceType() !== 'fetch' ||
          ['image', 'font', 'media'].includes(request.resourceType())) return route.abort();
      return route.continue();
    });
    const rows = [];
    for (let index = 0; index < targets.length; index += 3) {
      const batch = await Promise.all(targets.slice(index, index + 3).map((target) => renderedListing(context, target, report)));
      rows.push(...batch.filter(Boolean));
    }
    return rows;
  } finally {
    await browser.close();
  }
}
