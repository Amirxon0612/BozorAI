import { writeFile, readFile } from 'node:fs/promises';
import { load } from 'cheerio';
import { shops, shopDocument, productURL } from '../src/shop-network.mjs';

const path = new URL('../src/shop-index.json', import.meta.url);
const previous = await readFile(path, 'utf8').then(JSON.parse).catch(() => ({}));
const selectors = /<loc>\s*([^<]+)\s*<\/loc>|href=["']([^"'<>]+)["']|"url"\s*:\s*"([^"<>]+)"/gi;

async function index(shop) {
  const paths = new Set();
  const shards = new Set();
  const titles = {};
  function absorb(html) {
    for (const match of html.matchAll(selectors)) {
      const raw = (match[1] ?? match[2] ?? match[3]).trim().replaceAll('\\/', '/').replaceAll('&amp;', '&');
      const product = productURL(raw, shop);
      if (product) {
        const url = new URL(product);
        paths.add(url.pathname + url.search);
      }
      else {
        try {
          const url = new URL(raw, 'https://' + shop.host);
          if (url.hostname === shop.host && shop.shard.test(url.pathname)) shards.add(url.pathname);
        } catch {}
      }
    }
    if (shop.id === 'texnomart' && html.startsWith('<!')) {
      const $ = load(html);
      for (const node of $('a[href*="/product/detail/"]').toArray()) {
        const product = productURL($(node).attr('href'), shop);
        const title = $(node).text().replace(/\s+/g, ' ').trim();
        if (product && title.length > 10 && title.length < 160) titles[new URL(product).pathname] = title;
      }
    }
  }
  async function batch(urls) {
    const results = await Promise.allSettled(urls.map((url) => shopDocument(shop, url, 'index')));
    for (const item of results) {
      if (item.status === 'fulfilled') absorb(item.value);
      else { failures++; console.log(shop.name, item.reason.message); }
    }
  }
  let failures = 0;
  await batch(shop.catalogs);
  const files = [...shards];
  for (let i = 0; i < files.length; i += 2) await batch(files.slice(i, i + 2));
  if (failures && paths.size) {
    for (const oldPath of previous[shop.id]?.paths ?? []) paths.add(oldPath);
    for (const [url, title] of Object.entries(previous[shop.id]?.titles ?? {})) titles[url] ||= title;
  }
  const data = paths.size ? { capturedAt: new Date().toISOString(), paths: [...paths], ...(Object.keys(titles).length ? { titles } : {}) } :
    previous[shop.id] ?? { capturedAt: null, paths: [] };
  console.log(shop.name, data.paths.length, 'product URLs;', failures, 'failed index requests');
  return [shop.id, data];
}

const targets = new Set(process.argv.slice(2));
if ([...targets].some((id) => !shops.some((shop) => shop.id === id))) throw new Error('Unknown store index.');
const snapshot = { ...previous, ...Object.fromEntries(await Promise.all(shops.filter((shop) => !targets.size || targets.has(shop.id)).map(index))) };
if (!Object.values(snapshot).some((item) => item.paths.length)) throw new Error('No store catalogs could be indexed');
await writeFile(path, JSON.stringify(snapshot) + '\n');
