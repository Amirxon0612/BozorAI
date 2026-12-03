import { normalized } from './identity.mjs';
import { localDay, moveDay } from './evidence.mjs';
import { dailyCash, exclusion } from './pilot-rules.mjs';
import { shops } from './shop-network.mjs';
import { sources as marketplaces } from './catalog.mjs';

const categories = [
  ['accessories', 'Aksessuarlar', /chexol|chehol|case for|g'ilof|zaschitnoe steklo|protective|quvvatlagich|zaryadnoe|charging cable|power bank/u],
  ['audio', 'Quloqchin va audio', /airpods|naushnik|quloqchin|headphone|earbud|soundbar|kolonka|akustik|mikrofon/u],
  ['computers', 'Noutbuk va kompyuter', /noutbu|nootbu|laptop|macbook|monoblok|kompyuter|komputer|videokart|protsessor|ssd|monitor|klaviatur/u],
  ['phones', 'Smartfon va planshet', /iphone|mobilephone|galaxy [as]|redmi (?:a?\d|note|pad)|planshet|ipad|telefon|планшет|телефон/u],
  ['appliances', 'Maishiy texnika', /muzlat|xolodilnik|holodilnik|muzlatgich|stiral|kir yuv|pylesos|changyut|mikrovol|mikroto|konditsioner|kondicioner|elektrochainik|choynak|televizor|smart tv|multivark|blender|myasorub|fen |rabot|rotisserie/u],
  ['home', 'Uy va bog‘', /mebel|divan|matras|kovyor|kover|gilam|shtor|parda|posuda|skovorod|tov[ao]q|tarelka|santex|santeh|instrument|dreli?|shurupo|trimmer|sado[vw]|lamp|svetilnik/u],
  ['clothes', 'Kiyim va poyabzal', /futbolk|sviter|krossov|poyabzal|kiyim|obuv|platie|platye|ko'ylak|shim|bryuki|kurtka|koylak|tufli|sumka/u],
  ['beauty', 'Go‘zallik va parvarish', /kosmetik|parfyum|parfum|shampun|shampoo|tush |krem|loson|tonal|pomada|manikyur/u],
  ['family', 'Bolalar va sport', /igrushk|o'yinchoq|oyinchoq|kolyaska|bolalar|lego|sport|trenaj|velosiped|samokat|detski/u],
  ['books', 'Kitob va ofis', /kitob|knig|roman|uchebnik|slovar|qog'oz|kanc|bloknot|printer|kartridj/u],
  ['groceries', 'Oziq-ovqat va gigiyena', /produkty pitan|yog'|konfet|shokolad|shakar|saxar|sahar|krupa|napitok|makaron|salfet|poroshok|mylo|sovun|pasta zub/u],
  ['pets', 'Hayvonlar uchun', /zooto|pitomc|korm|sobak|koshk|hayvon|aquarium|akvarium/u],
  ['other', 'Boshqa mahsulotlar', /./u],
];
const brands = Object.entries({ apple: 'Apple', samsung: 'Samsung', xiaomi: 'Xiaomi', honor: 'Honor',
  artel: 'Artel', lg: 'LG', sony: 'Sony', philips: 'Philips', bosch: 'Bosch', tefal: 'Tefal', epson: 'Epson',
  lenovo: 'Lenovo', asus: 'ASUS', acer: 'Acer', hp: 'HP', dell: 'Dell', jbl: 'JBL', dyson: 'Dyson',
  huawei: 'Huawei', oppo: 'OPPO', vivo: 'Vivo', tecno: 'TECNO', infinix: 'Infinix', nokia: 'Nokia',
  realme: 'realme', nike: 'Nike', adidas: 'Adidas', lego: 'LEGO', logitech: 'Logitech', anker: 'Anker' });
const brandMatchers = brands.map(([id]) => [id, new RegExp('\\b' + id + '\\b', 'u')]);
const brandLabels = new Map(brands);
const storeByName = new Map(shops.map((shop) => [normalized(shop.name), shop.id]));
const pageSize = 24;

function words(value) {
  return normalized(value.replace(/smartfon\p{L}*|smartphone\p{L}*|смартфон\p{L}*/giu, ' mobilephone '))
    .replace(/[-./]/g, ' ').replace(/\s+/g, ' ').trim();
}

export function classifyProduct(title) {
  const item = words(title);
  const category = categories.find(([, , pattern]) => pattern.test(item))?.[0] ?? 'other';
  const brand = brandMatchers.find(([, pattern]) => pattern.test(item))?.[0] ??
    (/\b(?:iphone|ipad|airpods|macbook)\b/u.test(item) ? 'apple' : /\b(?:redmi|poco)\b/u.test(item) ? 'xiaomi' : null);
  return { category, brand };
}

function catalogTitle(candidate) {
  if (candidate.linked || candidate.named) return candidate.words;
  const label = candidate.words.replace(/^\d{2,}-/, '').replace(/-p-\d{3,}$/i, '')
    .replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim()
    .replace(/\b([a-z]+)\b/gi, (word) => brandLabels.get(word.toLowerCase()) ?? word)
    .replace(/\b(\d+)(gb|tb)\b/gi, (_, count, unit) => count + ' ' + unit.toUpperCase());
  return label ? label[0].toUpperCase() + label.slice(1) : '';
}

export function verifiedHistoricalDrop(offer, history, now = new Date()) {
  const age = Number(now) - Date.parse(offer.observedAt);
  if (offer.provenance !== 'collected' || exclusion(offer) || age > 86_400_000 || age < -60_000) return null;
  const today = localDay(offer.observedAt);
  const start = moveDay(today, -90);
  const prior = dailyCash(history.filter((row) => row.provenance === 'collected' && row.offerId === offer.offerId &&
    localDay(row.observedAt) >= start && localDay(row.observedAt) < today));
  if (prior.length < 3) return null;
  const previousLow = Math.min(...prior.map((row) => row.price));
  return offer.price < previousLow ? { previousLow, days: prior.length, savings: previousLow - offer.price } : null;
}

export function createDirectory(catalog, index, observed, listingKey, preview = () => null) {
  let materialized;
  const latest = (rows) => new Map([...rows].sort((a, b) => a.observedAt.localeCompare(b.observedAt))
    .map((offer) => [listingKey(storeByName.get(normalized(offer.store)), offer.url), offer]));
  function entries() {
    if (materialized) return materialized;
    const rows = [];
    for (const shop of shops) {
      const seen = new Set();
      for (const item of catalog.get(shop.id).values()) {
        const key = listingKey(shop.id, item.path);
        const title = catalogTitle(item);
        if (!title || /^\d+$/.test(title) || seen.has(key)) continue;
        seen.add(key);
        rows.push({ key, title, source: shop.id, store: shop.name, url: item.path,
          text: words(title), priority: item.linked ? 0 : item.named ? 1 : 2, ...classifyProduct(title) });
      }
    }
    materialized = rows.sort((a, b) => a.priority - b.priority || a.title.localeCompare(b.title) || a.key.localeCompare(b.key));
    return materialized;
  }

  return (filters = {}, now = new Date()) => {
    const seenOffers = observed.catalog().flatMap((product) => product.offers).filter((offer) => offer.provenance === 'collected' && offer.url && offer.currency === 'UZS' &&
      offer.payment === 'cash' && !offer.city && !offer.context);
    const quoted = latest(seenOffers);
    const needle = words(String(filters.term ?? '').slice(0, 100)).split(' ').filter(Boolean);
    const mode = filters.view === 'deals' ? 'deals' : 'catalog';
    const inventory = entries();
    const quantity = (items, key) => items.reduce((counts, item) => counts.set(item[key], (counts.get(item[key]) ?? 0) + 1), new Map());
    const bySource = quantity(inventory, 'source');
    const stores = shops.map((shop) => ({ id: shop.id, label: shop.name, count: bySource.get(shop.id) ?? 0,
      indexedAt: index[shop.id]?.capturedAt ?? null, scope: shop.id === 'uzum' ? 'sku' : 'catalog', url: 'https://' + shop.host }));
    stores.push(...marketplaces.filter(({ id }) => !stores.some((item) => item.id === id))
      .map(({ id, name, homepage }) => ({ id, label: name, count: 0, scope: 'feed', url: homepage })));
    const sourceRows = mode === 'deals' ? seenOffers.flatMap((offer) => {
      const source = storeByName.get(normalized(offer.store));
      const key = listingKey(source, offer.url);
      if (quoted.get(key) !== offer || !source) return [];
      const drop = verifiedHistoricalDrop(offer, observed.history(offer.offerId), now);
      return drop ? [{ key, source, store: offer.store, title: offer.title, url: offer.url, drop, text: words(offer.title),
        ...classifyProduct(offer.title) }] : [];
    }).sort((a, b) => b.drop.savings - a.drop.savings || a.title.localeCompare(b.title)) : inventory;
    const amount = (value) => /^\d{1,12}$/.test(value ?? '') ? Number(value) * 100 : null;
    const min = amount(filters.min), max = amount(filters.max);
    const eligiblePrice = (row) => {
      const offer = quoted.get(row.key);
      return offer?.stock === 'in_stock' && offer.price > 0 ? offer.price : null;
    };
    const filtered = sourceRows.filter((row) => (!filters.source || row.source === filters.source) &&
      (!filters.category || row.category === filters.category) && (!filters.brand || row.brand === filters.brand) &&
      needle.every((term) => row.text.includes(term)) &&
      (min === null && max === null || eligiblePrice(row) !== null && (min === null || eligiblePrice(row) >= min) && (max === null || eligiblePrice(row) <= max)));
    if (filters.sort === 'low' || filters.sort === 'high') {
      const direction = filters.sort === 'low' ? 1 : -1;
      filtered.sort((a, b) => {
        const first = eligiblePrice(a), second = eligiblePrice(b);
        if (first === null || second === null) return Number(first === null) - Number(second === null);
        return direction * (first - second);
      });
    } else if (filters.sort === 'recent') {
      filtered.sort((a, b) => (quoted.get(b.key)?.observedAt ?? '').localeCompare(quoted.get(a.key)?.observedAt ?? ''));
    }
    const maxPage = Math.max(1, Math.ceil(filtered.length / pageSize));
    const page = Math.min(maxPage, Math.max(1, Number.parseInt(filters.page, 10) || 1));
    const counts = quantity(inventory, 'category');
    const brandCounts = quantity(inventory, 'brand');
    const items = filtered.slice((page - 1) * pageSize, page * pageSize).map(({ key, text, priority, ...item }) => {
      const offer = quoted.get(key);
      return { ...item, title: offer?.title ?? item.title, images: preview(key)?.images ?? [],
        quote: offer ? { price: offer.price, observedAt: offer.observedAt, stock: offer.stock, seller: offer.seller } : null };
    });
    return { items, total: filtered.length, indexed: inventory.length, page, maxPage, stores,
      categories: categories.map(([id, label]) => ({ id, label, count: counts.get(id) ?? 0 })),
      brands: brands.map(([id, label]) => ({ id, label, count: brandCounts.get(id) ?? 0 })).filter((item) => item.count > 0) };
  };
}
