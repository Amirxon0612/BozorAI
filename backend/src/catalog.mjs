export const sources = [
  { id: 'uzum', name: 'Uzum Market', initials: 'U', market: 'O‘zbekiston', host: 'uzum.uz', homepage: 'https://uzum.uz/uz', currency: 'UZS' },
  { id: 'yandex', name: 'Market Yandex Go', initials: 'Я', market: 'O‘zbekiston', host: 'market.yandex.uz', homepage: 'https://market.yandex.uz/', currency: 'UZS' },
  { id: 'wb', name: 'Wildberries', initials: 'WB', market: 'O‘zbekiston', host: 'wildberries.uz', homepage: 'https://www.wildberries.uz/', currency: 'UZS' },
  { id: 'ozon', name: 'Ozon', initials: 'O', market: 'O‘zbekiston', host: 'ozon.uz', homepage: 'https://www.ozon.uz/', currency: 'UZS' },
  { id: 'amazon', name: 'Amazon', initials: 'a', market: 'AQSh', host: 'amazon.com', homepage: 'https://www.amazon.com/', currency: 'USD' },
];

export const cities = [
  { id: 'tashkent', name: 'Toshkent' },
  { id: 'samarkand', name: 'Samarqand' },
];

const defaultTargets = [
  { id: 'uzum-a56-128', source: 'uzum', title: 'Samsung Galaxy A56 5G · 8/128 GB', sku: '12149403', basket: false, url: 'https://uzum.uz/ru/product/smartfon-samsung-galaxy-3290444?skuId=12149403' },
  { id: 'uzum-iphone16', source: 'uzum', title: 'Apple iPhone 16 · oq · 128 GB', sku: '11957655', basket: true, url: 'https://uzum.uz/uz/product/smartfon-apple-iphone-16-5g-128gb-3244451?skuId=11957655' },
  { id: 'uzum-iphone16-alt', source: 'uzum', title: 'Apple iPhone 16 · 128 GB', sku: '4189038', basket: false, url: 'https://uzum.uz/uz/product/smartfon-apple-iphone-1307769?skuId=4189038' },
  { id: 'uzum-iphone15', source: 'uzum', title: 'Apple iPhone 15 · 128 GB', sku: '4090977', basket: false, url: 'https://uzum.uz/uz/product/smartfon-apple-iphone-1283460?skuId=4090977' },
  { id: 'uzum-iphone15-blue', source: 'uzum', title: 'Apple iPhone 15 · ko‘k · 128 GB', sku: '7133551', basket: false, url: 'https://uzum.uz/uz/product/apple-iphone-15-2012245?skuId=7133551' },
  { id: 'uzum-a36', source: 'uzum', title: 'Samsung Galaxy A36 5G', sku: '9086802', basket: false, url: 'https://uzum.uz/uz/product/samsung-galaxy-a36-2520019?skuId=9086802' },
  { id: 'uzum-a37', source: 'uzum', title: 'Samsung Galaxy A37 5G', sku: '10125721', basket: false, url: 'https://uzum.uz/uz/product/smartfon-samsung-galaxy-a37-5g-8128gb-2771978?skuId=10125721' },
  { id: 'yandex-a56-256', source: 'yandex', title: 'Samsung Galaxy A56 5G · 8/256 GB', sku: '103834378682', basket: false, url: 'https://market.yandex.uz/uz/card/smartfon-samsung-galaxy-a56-8256gb-sm-a566-bds-graphitegrafitovyy/103834378682' },
  { id: 'ozon-a56-256', source: 'ozon', title: 'Samsung Galaxy A56 5G · 8/256 GB', sku: '1957085726', basket: false, url: 'https://www.ozon.uz/product/samsung-smartfon-samsung-galaxy-a56-5g-global-8-256-gb-nano-sim-esim-temno-seryy-1957085726/' },
  { id: 'amazon-990', source: 'amazon', title: 'Samsung SSD 990 EVO Plus · 1 TB', sku: 'B0DHLFWBQ1', basket: false, url: 'https://www.amazon.com/dp/B0DHLFWBQ1' },
];

export function sourceLink(value, source) {
  try {
    const url = new URL(value);
    const hosts = source.id === 'ozon' ? ['ozon.uz', 'ozon.ru'] : [source.host];
    const isHost = hosts.some((host) => url.hostname === host || url.hostname === 'www.' + host);
    if (url.protocol === 'https:' && isHost && !url.username && !url.password && !url.port) return url;
  } catch {}
  return null;
}

export function loadCatalog(env = {}) {
  if (!env.BOZORAI_TARGETS_JSON) return defaultTargets;
  const targets = JSON.parse(env.BOZORAI_TARGETS_JSON);
  if (!Array.isArray(targets) || !targets.length || targets.length > 20) {
    throw new Error('Configure 1–20 watchlist targets.');
  }
  const ids = new Set();
  return targets.map((target) => {
    const source = sources.find((item) => item.id === target.source);
    if (!source || typeof target.id !== 'string' || !/^[a-z0-9-]{1,60}$/.test(target.id) || ids.has(target.id) ||
      typeof target.title !== 'string' || !target.title.trim() ||
      typeof target.sku !== 'string' || !target.sku.trim() ||
      !sourceLink(target.url, source) || (target.basket && source.currency !== 'UZS')) {
      throw new Error('Invalid target. Each target needs a unique ID, exact SKU and a marketplace URL.');
    }
    ids.add(target.id);
    return {
      id: target.id, source: source.id, title: target.title.trim().slice(0, 160),
      sku: target.sku.trim().slice(0, 100), url: target.url, basket: target.basket === true,
    };
  });
}
