import { existsSync, readFileSync } from 'node:fs';
import { retailerImages } from '../shared/retailer-images.mjs';

const imageOrigins = [...new Set(Object.values(retailerImages).flat())].map((host) => 'https://' + host).join(' ');
const source = new URL('./src/', import.meta.url);
const dist = new URL('./dist/', import.meta.url);
const routes = new Map([
  ['/', ['analyst.html', 'text/html']],
  ['/app.webmanifest', ['app.webmanifest', 'application/manifest+json']],
  ['/bozorai-192.png', ['bozorai-192.png', 'image/png']],
  ['/bozorai-512.png', ['bozorai-512.png', 'image/png']],
  ['/admin', ['analyst.html', 'text/html']],
  ['/shop', ['shop.html', 'text/html']],
  ['/monitor', ['index.html', 'text/html']],
]);
for (const name of ['style', 'analyst', 'inter', 'shop', 'tokens', 'monitor-theme', 'workspace']) {
  routes.set('/' + name + '.css', [name + '.css', 'text/css']);
}
for (const name of ['store-history', 'store-mark', 'analyst', 'analyst-ru', 'shop', 'app', 'charts', 'icons', 'preferences', 'price-history', 'navigation', 'language', 'shop-ru', 'variant-desk', 'discount-page', 'tracked-list']) {
  routes.set('/' + name + '.js', [name + '.js', 'text/javascript']);
}
for (const name of ['asaxiy', 'olcha', 'mediapark', 'idea', 'uzum', 'texnomart', 'openshop', 'alifshop', 'mionline', 'wildberries', 'ozon', 'amazon', 'yandex']) {
  const path = 'stores/' + name + '.png';
  routes.set('/' + path, [path, 'image/png']);
}
for (const name of ['geist', 'space-grotesk', 'inter-latin', 'inter-latin-ext', 'inter-cyrillic', 'inter-cyrillic-ext']) {
  const path = 'fonts/' + name + '.woff2';
  routes.set('/' + path, [path, 'font/woff2']);
}

export function serveFrontend(incoming, outgoing, url) {
  if (incoming.method !== 'GET') return false;
  if (url.pathname === '/share/discount') {
    const values = ['url', 'text', 'title'].map((name) => url.searchParams.get(name) ?? '');
    const listing = values.map((v) => v.match(/https:\/\/[^\s<>"«»]+/iu)?.[0]?.replace(/[).,;]+$/, '')).find(Boolean);
    const next = new URLSearchParams({ view: 'discount', mode: 'observed' });
    if (listing && listing.length <= 2048) next.set('q', listing);
    outgoing.writeHead(302, { location: '/?' + next, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' }).end();
    return true;
  }
  if (!routes.has(url.pathname)) return false;
  if (url.pathname === '/shop' && url.searchParams.get('view') === 'stores') {
    const params = new URLSearchParams(url.searchParams);
    params.set('view', 'catalog');
    outgoing.writeHead(302, { location: '/shop?' + params }).end();
    return true;
  }
  const oldShop = url.pathname === '/' && (url.searchParams.get('view') === 'watchlist' ||
    !url.searchParams.has('view') && url.searchParams.has('q'));
  const [file, type] = routes.get(oldShop ? '/shop' : url.pathname);
  const built = new URL(file, dist);
  const path = process.env.BOZORAI_USE_DIST !== '0' && existsSync(built) ? built : new URL(file, source);
  const body = readFileSync(path);
  outgoing.writeHead(200, {
    'content-type': type.startsWith('text/') ? type + '; charset=utf-8' : type,
    'cache-control': 'no-cache',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'content-security-policy': `default-src 'self'; img-src 'self' data: ${imageOrigins}; frame-ancestors 'none'; object-src 'none'; base-uri 'none'`,
  }).end(body);
  return true;
}
