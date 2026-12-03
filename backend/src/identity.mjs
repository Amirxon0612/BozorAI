const aliases = [
  [/самсунг/gu, 'samsung'], [/галакси/gu, 'galaxy'], [/айфон/gu, 'iphone'],
  [/эппл/gu, 'apple'], [/сяоми|ксиаоми/gu, 'xiaomi'], [/редми/gu, 'redmi'],
  [/смартфонлар|смартфони|смартфон|smartfon|smartphone/gu, ' '],
  [/гигабайт|гб/gu, 'gb'], [/терабайт|тб/gu, 'tb'],
  [/белый|белая|\boq\b/gu, 'white'], [/ч[её]рный|ч[её]рная|\bqora\b|қора/gu, 'black'],
  [/т[её]мно[- ]синий|\bto'q ko'k\b/gu, 'dark blue'],
  [/кўк|синий|ko'k/gu, 'blue'], [/оранжевый|\bto'q sariq\b/gu, 'orange'], [/янги|новый|\byangi\b/gu, 'new'],
  [/серый|\bgrey\b|\bkulrang\b/gu, 'gray'], [/зеленый|зелёный|\byashil\b/gu, 'green'],
  [/графитовый|\bgrafit\b/gu, 'graphite'], [/оливковый|\bzaytun\b/gu, 'olive'],
  [/фиолетовый|сиреневый|\bbinafsha\b/gu, 'violet'],
  [/восстановленный|б\/у|qayta tiklangan/gu, 'refurbished'],
];

export function normalized(value = '') {
  const clean = String(value).normalize('NFKC').toLowerCase().replace(/[’‘ʻʼ`´]/gu, "'");
  return aliases.reduce((text, [pattern, word]) => text.replace(pattern, word), clean)
    .replace(/[^\p{L}\p{N}/'.\-]+/gu, ' ').replace(/\s+/gu, ' ').trim();
}

export function phoneColor(value, model) {
  let text = normalized(value).replace(/-/g, ' ');
  if (model === 'a57') text = text.replace(/\bdark blue\b/g, 'navy').replace(/\b(?:lilac|violet)\b/g, 'violet');
  const colors = [...new Set(text.match(/\b(?:dark blue|lightgray|white|black|navy|blue|green|graphite|gray|olive|silver|pink|gold|orange|purple|violet|lilac|teal|ultramarine|sage)\b/g))];
  return colors.length === 1 ? colors[0] : null;
}

const units = (number, unit) => Number(number) * (unit === 'tb' ? 1024 : 1);
const critical = ['brand', 'model', 'network', 'gtin', 'storage', 'ram', 'size', 'color', 'pack', 'condition', 'type'];

export function listingAttributes(title, supplied = {}) {
  const t = normalized(String(title).replace(/(\d)\s*(?:gb|гб)?\s*[+|]\s*(?=\d)/giu, '$1/'));
  const a = {};
  const assign = (name, inferred) => {
    const value = supplied[name] ?? inferred;
    if (value != null && String(value).trim()) a[name] = normalized(value);
  };
  assign('brand', (t.includes('redmi') ? 'xiaomi' : t.match(/\b(samsung|apple|xiaomi|logitech|sony|jbl|anker|kingston|asus|lenovo|hp)\b/)?.[1]) ??
    (t.includes('iphone') ? 'apple' : t.includes('galaxy') ? 'samsung' : undefined));
  const model = t.match(/\b(iphone \d{2}(?: pro max| pro| plus| mini| air|e)?)\b/)?.[1] ??
    t.match(/\b(redmi (?:note )?(?:a?\d{1,2}[a-z]?)(?: pro max| pro plus| pro| plus| ultra)?)\b/)?.[1] ??
    t.match(/\b([as]\d{2}(?: ultra| plus| fe)?)\b/)?.[1];
  assign('model', model);
  assign('network', t.match(/\b([45]g)\b/)?.[1]);
  const pair = t.match(/\b(\d{1,2})\s*(?:gb\s*)?[/+|]\s*(64|128|256|512|1024|2048)\s*(gb)?\b/);
  const cap = [...t.matchAll(/\b(\d{1,4})\s*(gb|tb)\b/g)].at(-1);
  assign('storage', pair?.[2] ?? (cap && units(cap[1], cap[2])));
  assign('ram', pair?.[1] ?? t.match(/\b(\d{1,2})\s*\/\s*\d{2,4}\s*(?:gb|tb)\b/)?.[1] ??
    t.match(/(?:operativ xotira|tezkor xotira|оперативная память)\D{0,8}(\d{1,2})\s*gb\b/u)?.[1] ??
    t.match(/\b(\d{1,2})\s*gb\s*ram\b/)?.[1]);
  const color = phoneColor(supplied.color ?? title, a.model);
  if (color) a.color = color;
  assign('part', t.match(/\b(sm-[a-z]\d{3}[a-z0-9]+)\b/)?.[1]);
  assign('edition');
  assign('itemCode');
  assign('sim');
  assign('bundle', /\b(?:bundle|komplekt|sovg'a|sim karta|sim card)\b|в комплекте|сим-карта/u.test(t) ? 'bundle' : null);
  assign('pack', t.match(/\b(\d{1,3})\s*(?:pack|pcs|dona)\b/)?.[1] ??
    t.match(/(^|\s)(\d{1,3})\s*шт(?:$|\s)/)?.[2] ?? t.match(/\bpack of (\d{1,3})\b/)?.[1]);
  assign('size', t.match(/\b(\d{1,3}(?:\.\d)?)\s*(?:inch|inches|mm|cm)\b/)?.[0]);
  assign('condition', t.match(/\b(refurbished|renewed|used|new)\b/)?.[1]?.replace('renewed', 'refurbished'));
  assign('type', /\b(?:case|cover|chexol|g'ilof|screen protector|tempered glass|charger|charging cable|battery replacement)\b|чехол|защитное стекло|зарядное устройство/u.test(t) ? 'accessory' :
    /\b(?:galaxy tab|ipad|planshet|tablet)\b|планшет/u.test(t) ? 'tablet' : model ? 'device' : null);
  if (supplied.gtin && /^(?:\d{8}|\d{12,14})$/.test(String(supplied.gtin))) a.gtin = String(supplied.gtin);
  for (const field of ['storage', 'ram']) {
    const parsed = a[field]?.match(/^(\d{1,4})\s*(gb|tb)$/);
    if (parsed) a[field] = String(units(parsed[1], parsed[2]));
  }
  return a;
}

export function identityEvidence(left, right) {
  const a = left.attributes || {};
  const b = right.attributes || {};
  const agreements = [];
  const conflicts = [];
  for (const field of critical) {
    if (!a[field] || !b[field]) continue;
    (a[field] === b[field] ? agreements : conflicts).push(field);
  }
  const exactGtin = agreements.includes('gtin');
  const exactModel = agreements.includes('brand') && agreements.includes('model');
  const partial = ['storage', 'ram', 'size', 'color', 'pack', 'condition', 'type', 'network'].some((field) => Boolean(a[field]) !== Boolean(b[field]));
  const enough = agreements.includes('condition') && (agreements.includes('pack') || a.type === 'device') &&
    (a.type !== 'device' || agreements.includes('storage') && agreements.includes('color') &&
      (a.model?.startsWith('iphone') || agreements.includes('ram')));
  return {
    agreements, conflicts, missing: critical.filter((field) => !a[field] || !b[field]),
    strong: !conflicts.length && (exactGtin || (exactModel && !partial && enough)),
    reason: conflicts.length ? 'Critical variant attributes conflict.' :
      exactGtin ? 'Same GTIN across listings.' :
        exactModel ? 'Same brand and model. Confirm the listed variant attributes.' : 'Similarity proposes a candidate for human review.',
  };
}

export function lexicalScore(left, right) {
  const set = (value) => new Set(normalized(value).split(/\s+/).filter(Boolean));
  const a = set(left.title);
  const b = set(right.title);
  const union = new Set([...a, ...b]).size;
  const overlap = [...a].filter((token) => b.has(token)).length;
  const evidence = identityEvidence(left, right);
  return Math.max(union ? overlap / union : 0, evidence.agreements.includes('model') ? 0.62 :
    evidence.agreements.includes('gtin') ? 0.9 : 0);
}

export function matchPair(a, b) { return [a, b].sort().join(':'); }
