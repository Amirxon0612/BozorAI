import { request } from 'node:https';
import { createGunzip } from 'node:zlib';
import { publicIPv4 } from './public-network.mjs';
import { retailerImages } from '../../shared/retailer-images.mjs';

export const shops = [
  { id: 'asaxiy', name: 'Asaxiy', host: 'asaxiy.uz', product: /^\/product\/[\w%-]+$/i, catalogs: ['/sitemap.xml'],
    shard: /^\/sitemap-goods\d+\.xml$/ },
  { id: 'olcha', name: 'Olcha', host: 'olcha.uz', product: /^\/(?:ru|oz)\/product\/view\/[\w%-]+$/i, catalogs: ['/sitemap.xml'],
    shard: /^\/sitemaps\/sitemap\d+\.xml$/ },
  { id: 'mediapark', name: 'MediaPark', host: 'mediapark.uz', product: /^\/uz\/products\/view\/[\w%-]+$/i,
    catalogs: ['/sitemap.xml', '/uz/products/category/smartfonlar-brendi-660/apple-iphone-smartfonlari-211',
      '/uz/products/category/smartfonlar-brendi-660/samsung-smartfonlari-210'],
    shard: /^\/sitemaps\/products-uz(?:-?\d+)?\.xml$/ },
  { id: 'idea', name: 'IDEA', host: 'idea.uz', product: /^(?:\/uz)?\/product\/[\w%-]+$/i,
    catalogs: ['/uz/category/55-smartfonlar', '/uz/category/55-smartfonlar/brand_3-samsung', '/category/55-mobil-nye-telefony/brand_1-iphone'],
    shard: /^(?!)$/ },
  { id: 'uzum', name: 'Uzum Market', host: 'uzum.uz', product: /^\/(?:ru|uz)\/product\/[\w%-]+-\d+$/i,
    query: /^\?skuId=\d{1,15}$/, requiresQuery: true, catalogs: [], shard: /^(?!)$/ },
  { id: 'texnomart', name: 'Texnomart', host: 'texnomart.uz', product: /^\/ru\/product\/detail\/\d+\/$/,
    robots: 'https://mini-io-api.texnomart.uz/newcontent/seo-file/robots.txt',
    catalogs: ['/ru/katalog/smartfony/', '/ru/katalog/smartfony-xiaomi/'], shard: /^(?!)$/ },
  { id: 'openshop', name: 'OpenShop', host: 'openshop.uz', product: /^\/shop\/product\/\d+-[\w%-]+$/i,
    query: /^\?lang=(?:uz|ru)$/, catalogs: ['/sitemap.xml'], shard: /^\/sitemap\/product\d+\.xml$/ },
  { id: 'alifshop', name: 'Alif Shop', host: 'alifshop.uz', product: /^\/(?:ru|uz)\/moderated-offer\/[\w%-]+$/i,
    catalogs: ['/sitemap_index.xml'], shard: /^\/\d+-sitemap\.xml$/ },
  { id: 'mionline', name: 'MiOnline', host: 'mionline.uz',
    product: /^\/(?:uz\/)?[a-z0-9][a-z0-9%-]*-[a-z0-9%-]+$/i,
    catalogs: ['/sitemap.xml'], shard: /^\/uz\/jetsitemap-products-lang-(?:uz|ru)\.xml$/ },
].map((shop) => ({ ...shop, images: retailerImages[shop.id] }));

function valid(raw, shop, image = false) {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const url = new URL(raw, 'https://' + shop.host);
    if (url.protocol === 'https:' && !url.username && !url.password && !url.port &&
      (image ? shop.images.includes(url.hostname) : url.hostname === shop.host && !url.hash &&
        (!url.search || shop.query?.test(url.search)))) return url;
  } catch {}
  return null;
}
export function productURL(raw, shop) {
  const url = valid(raw, shop);
  if (!url || !shop.product.test(url.pathname) || (shop.requiresQuery && !url.search)) return null;
  if (shop.id === 'openshop' && !url.search) url.searchParams.set('lang', 'uz');
  if (shop.id === 'uzum') url.pathname = url.pathname.replace(/^\/uz\//, '/ru/');
  return url.href;
}
export const imageURL = (raw, shop) => valid(raw, shop, true)?.href ?? null;

export function permitsRobots(body, path) {
  let agents = [], hasRules = false;
  let named = false;
  const candidates = [];
  for (const line of body.split(/\r?\n/)) {
    const [, key, value] = line.replace(/#.*/, '').match(/^\s*([\w-]+):\s*(.*?)\s*$/) || [];
    if (!key) continue;
    if (key.toLowerCase() === 'user-agent') {
      if (hasRules) { agents = []; hasRules = false; }
      agents.push(value.toLowerCase());
      if (value.toLowerCase() === 'bozorai') named = true;
      continue;
    }
    const name = key.toLowerCase();
    if (!['allow', 'disallow'].includes(name)) continue;
    hasRules = true;
    if (!(agents.includes('*') || agents.includes('bozorai')) || !value || value.length > 200) continue;
    const end = value.endsWith('$');
    const regex = (end ? value.slice(0, -1) : value).split('*')
      .map((part) => part.replace(/[|\\{}()[\]^$+?.]/g, '\\$&')).join('.*');
    if (new RegExp('^' + regex + (end ? '$' : '')).test(path)) candidates.push({
      length: value.replace(/[\*$]/g, '').length, allow: name === 'allow', named: agents.includes('bozorai'),
    });
  }
  const applicable = named ? candidates.filter((rule) => rule.named) : candidates;
  applicable.sort((a, b) => b.length - a.length || Number(b.allow) - Number(a.allow));
  return applicable[0]?.allow ?? true;
}

async function read(url, limit, timeout) {
  const ip = await publicIPv4(url.hostname);
  return new Promise((resolve, reject) => {
    const req = request(url, { family: 4, signal: AbortSignal.timeout(timeout),
      headers: { 'user-agent': 'BozorAI/1.0 Public Catalog Reader', 'accept-encoding': 'gzip' },
      lookup(_host, options, cb) { cb(null, options.all ? [{ address: ip, family: 4 }] : ip, 4); },
    }, (res) => {
      if (res.statusCode !== 200) { res.resume(); reject(new Error('Store returned HTTP ' + res.statusCode)); return; }
      const stream = res.headers['content-encoding'] === 'gzip' ? res.pipe(createGunzip()) : res;
      const chunks = [];
      let size = 0;
      stream.on('data', (chunk) => {
        size += chunk.length;
        if (size > limit) { req.destroy(new Error('Store page exceeds size limit')); stream.destroy(); }
        else chunks.push(chunk);
      });
      res.on('error', reject); stream.on('error', reject);
      stream.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    });
    req.on('error', reject); req.end();
  });
}
const policies = new Map();
async function shopPolicy(shop, url) {
  let entry = policies.get(shop.id);
  if (!entry || entry.until < Date.now()) {
    entry = { until: Date.now() + 30 * 60_000, policy: read(new URL(shop.robots ?? '/robots.txt', url), 200_000, 5000) };
    policies.set(shop.id, entry);
    void entry.policy.catch(() => { if (policies.get(shop.id) === entry) policies.delete(shop.id); });
  }
  if (!permitsRobots(await entry.policy, url.pathname + url.search)) throw new Error('Store policy restricts this path');
}
export async function permittedProduct(shop, path) {
  const approved = productURL(path, shop);
  if (!approved) throw new Error('Unapproved store URL');
  const url = new URL(approved);
  await shopPolicy(shop, url);
  return url;
}
export async function shopDocument(shop, path, kind) {
  const url = kind === 'product' ? await permittedProduct(shop, path) : valid(path, shop);
  if (!url || kind !== 'product' && !shop.catalogs.includes(url.pathname) && !shop.shard.test(url.pathname)) {
    throw new Error('Unapproved store URL');
  }
  if (kind !== 'product') await shopPolicy(shop, url);
  return read(url, kind === 'product' ? 2_500_000 : 12_000_000, kind === 'product' ? 7000 : 30_000);
}
