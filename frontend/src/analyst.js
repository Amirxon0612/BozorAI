import { icon } from './icons.js';
import { chart as drawChart } from './charts.js';
import { storeHistory } from './store-history.js';
import { setupNavigation } from './navigation.js';
import { lang, locale, t } from './language.js';
import { discountPage } from './discount-page.js';
import { variantDesk } from './variant-desk.js';
import { storeMark } from './store-mark.js';
const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
document.documentElement.lang = lang === 'ru' ? 'ru' : 'uz-Latn';
const chart = (history, future, format, options) => drawChart(history, future, format, {
  ...options, locale, label: t(options.label), empty: t(options.empty), keyboard: t(options.keyboard),
});
const titles = { discount: 'Chegirmani tekshirish', overview: 'Bosh sahifa', trends: 'Narx indeksi', products: 'Kuzatilgan mahsulotlar', product: 'Mahsulot', cases: 'Tekshiruvlar',
  case: 'Tekshiruv', sources: 'Manbalar va import', compare: 'Variantlarni solishtirish', pilot: 'Pilot va model nazorati' };
const adminPath = location.pathname === '/admin';
const privateViews = new Set(['sources', 'cases', 'case']);
const requestedView = params.get('view');
const view = adminPath && ['overview', 'compare', 'discount', 'trends', 'products'].includes(requestedView) ? 'sources' :
  !adminPath && requestedView === 'pilot' ? 'compare' :
  Object.hasOwn(titles, requestedView) ? requestedView : adminPath ? 'sources' : 'overview';
let operator = false;
const num = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
const sign = new Intl.NumberFormat(locale, { maximumFractionDigits: 2, signDisplay: 'exceptZero' });
const abbr = new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 2 });
const dateTime = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Tashkent' });
const localDate = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Asia/Tashkent' });
const excludes = { stockout: 'Sotuvda yo‘q', stock_unknown: 'Zaxira noma’lum', payment: 'Naqd narx tasdiqlanmagan',
  currency: 'Boshqa valyuta', price: 'Naqd narx yo‘q', bundle: 'Boshqa to‘plam', accessory: 'Aksessuar', condition: 'Holati mos kelmaydi',
  seller: 'Sotuvchi noma’lum', basket: 'Savatdan tashqari', identity: 'Variant dalili yetishmaydi' };
const states = { open: 'Ochiq', review: 'Ko‘rib chiqilmoqda', closed: 'Yopildi' };
const kinds = { discount: 'Chegirma tafovuti', promotion: 'Aksiya shartlari', movement: 'Narx o‘zgarishi' };
const priorities = { 1: 'Past', 2: 'O‘rta', 3: 'Yuqori' };
const confidence = { complete: 'To‘liq qamrov', partial: 'Qisman qamrov', direct: 'Bevosita tafovut', limited: 'Dalil cheklangan' };
const areaNames = { tashkent: 'Toshkent', samarkand: 'Samarqand', national: 'Respublika bo‘yicha' };
const categoryNames = { phones: 'Smartfon va planshet', audio: 'Audio', computers: 'Kompyuterlar', appliances: 'Maishiy texnika',
  home: 'Uy va bog‘', clothes: 'Kiyim va poyabzal', beauty: 'Go‘zallik va parvarish', family: 'Bolalar va sport', books: 'Kitob va ofis',
  groceries: 'Oziq-ovqat va gigiyena', pets: 'Hayvonlar uchun', accessories: 'Aksessuarlar', other: 'Boshqa mahsulotlar' };
const fields = { brand: 'Brend', model: 'Model', network: 'Tarmoq', storage: 'Xotira', ram: 'RAM', color: 'Rang', condition: 'Holat',
  bundle: 'To‘plam', type: 'Turi', part: 'Qism raqami', gtin: 'GTIN' };
const money = (minor) => minor == null ? '—' : num.format(minor / 100).replace(/[\u202f\u00a0]/g, ' ') + (lang === 'ru' ? '\u00a0сум' : '\u00a0so‘m');
const pct = (value) => value == null ? '—' : num.format(value * 100) + '%';
const signed = (value) => value == null ? '—' : sign.format(value * 100) + '%';
const dayOf = (value) => value ? localDate.format(new Date(value)) : null;
let mode;

function el(tag, content, className) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (Array.isArray(content)) node.append(...content.filter((item) => item != null).map(t));
  else if (content != null) node.textContent = t(content);
  return node;
}
const div = (className, ...items) => el('div', items, className);
const time = (value) => value ? Object.assign(el('time', dateTime.format(new Date(value))), { dateTime: value }) : '—';
const tag = (label, tone = '') => el('span', label, 'status-label ' + tone);
const moneyCell = (value) => el('span', money(value), 'numeric');
const offerMoney = (row, value = row.price) => row.currency === 'UZS' || value == null ? money(value) : num.format(value / 100) + '\u00a0' + row.currency;
const paragraph = (text) => el('p', text, 'bits');
const box = (body, action = null, tone = '') => div('box-msg ' + tone, el('p', body), action);
const panel = (name, ...body) => el('section', [el('h2', name), ...body], 'panel');
const head = (name, summary, controls = null) => el('header', [div('', el('h1', name), summary ? el('p', summary) : null), controls], 'page-head');
const label = (text, control) => el('label', [el('span', text), control], 'compound');
const detail = (title, ...items) => el('details', [el('summary', title), ...items], 'disclosures');

function link(href, text, className, external = false) {
  const item = el('a', text, className);
  item.href = href;
  if (external) { item.target = '_blank'; item.rel = 'noopener noreferrer'; }
  return item;
}
function control(text, action, glyph) {
  const button = el('button', glyph ? [icon(glyph), text] : text, 'button');
  button.type = 'button';
  button.addEventListener('click', action);
  return button;
}
function select(items, value, onChange) {
  const node = el('select', items.map(([key, title]) => Object.assign(el('option', title), { value: key })));
  node.value = value ?? '';
  node.addEventListener('change', () => onChange(node.value));
  return node;
}
function route(target, changes = {}) {
  const next = new URLSearchParams({ mode });
  if (lang === 'ru') next.set('lang', lang);
  if (target !== 'overview') next.set('view', target);
  for (const key of ['date', 'source', 'area', 'category', 'period', 'q', 'queue']) if (params.has(key)) next.set(key, params.get(key));
  for (const [key, value] of Object.entries(changes)) {
    if (value == null || value === '') next.delete(key);
    else next.set(key, value);
  }
  return (operator ? '/admin?' : '/?') + next;
}
function api(endpoint, extras = {}) {
  const query = new URLSearchParams({ mode });
  for (const [key, value] of Object.entries(extras)) if (value) query.set(key, value);
  return '/api/' + endpoint + '?' + query;
}
async function read(path, options) {
  const response = await fetch(path, options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}
const post = (path, body) => read(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const context = () => ({ date: params.get('date'), source: params.get('source'), area: params.get('area') });
function table(name, columns, rows) {
  const header = el('tr', columns.map((title) => Object.assign(el('th', title), { scope: 'col' })));
  const grid = el('table', [el('thead', [header]), el('tbody', rows.map(({ values, key, store }) => {
    const row = el('tr', values.map((value) => el('td', [value ?? '—'])));
    if (key) row.dataset.key = key;
    if (store) row.dataset.store = store;
    return row;
  }))]);
  grid.setAttribute('aria-label', t(name));
  const region = div('scroll-table', grid);
  region.setAttribute('role', 'region');
  region.setAttribute('aria-label', t(name));
  region.tabIndex = 0;
  return region;
}
function queueTable(items) {
  return table('Tekshiruvlar', ['Signal', 'Ustuvorlik', 'Mahsulot va sotuvchi', 'Dalil qamrovi', 'Kuzatuv vaqti', 'Holat'], items.map((item) => ({ values: [
    link(route('case', { id: item.id }), item.movement < 0 ? 'Narx tushishi' : item.movement > 0 ? 'Narx oshishi' : kinds[item.kind]),
    tag(priorities[item.priority], item.priority === 3 ? 'attention' : ''), div('', item.title, el('small', item.store + ' · ' + item.seller)),
    div('', confidence[item.confidence], item.window ? el('small', item.days + ' / ' + item.window + (lang === 'ru' ? ' дн.' : ' kun')) : null),
    time(item.observedAt), tag(states[item.status], item.status === 'review' ? 'attention' : ''),
  ] })));
}
function observations(rows, name) {
  return table(name, ['Kuzatuv vaqti', 'Mahsulot va manba', 'Naqd narx', 'E’lon qilingan eski narx', 'Holat'], rows.map((row) => ({
    key: row.key, values: [time(row.observedAt), div('', row.title, el('small', row.store + ' · ' + row.seller)),
      row.payment === 'cash' ? el('span', offerMoney(row), 'numeric') : '—', el('span', offerMoney(row, row.reference), 'numeric'),
      row.exclusion ? excludes[row.exclusion] : 'Sotuvda bor'],
  })));
}
function controls(data) {
  const date = Object.assign(el('input'), { type: 'date', value: data.date ?? '' });
  if (data.newest) date.max = dayOf(data.newest);
  date.addEventListener('change', () => { location.href = route('trends', { date: date.value }); });
  const choices = [['', 'Barcha manbalar'], ...data.sources.filter((row) => row.count > 0).map((row) => [row.store, row.store])];
  if (params.get('source') && !choices.some(([id]) => id === params.get('source'))) choices.push([params.get('source'), params.get('source')]);
  const areas = [...new Set([...data.areas, params.get('area')].filter(Boolean))];
  const regional = areas.length ? label('Hudud', select([['', 'Barcha hududlar'], ...areas.map((id) => [id, areaNames[id] ?? id])],
    params.get('area'), (value) => { location.href = route('trends', { area: value }); })) : null;
  return div('filters', label('Kuzatuv sanasi', date), label('Manba', select(choices, params.get('source'),
    (value) => { location.href = route('trends', { source: value }); })), regional);
}
function indexPanel(data) {
  const weekly = params.get('period') === 'week';
  const points = weekly ? data.weekly : data.index;
  const point = weekly ? points.at(-1) : data.selected;
  const trend = point?.change != null ? el('span', [icon(point.change > 0 ? 'up' : point.change < 0 ? 'down' : 'minus'), signed(point.change)], 'change') :
    tag(point?.status === 'base' ? 'O‘zgarish uchun ikkinchi kun kerak' : 'Indeks e’lon qilinmagan', 'attention');
  const last = data.sources.map((source) => source.lastRun || source.lastSuccess || source.lastImport).filter(Boolean).sort().at(-1);
  const header = div('index-heading', div('', el('span', (weekly ? point?.day : data.date) || 'Sana tanlanmagan', 'kpi-title'),
    el('div', point?.value == null ? '—' : num.format(point.value), 'index-value numeric')), trend);
  const series = points.filter((item) => item.value != null).map((item) => ({ ...item, price: item.value, count: 1 }));
  const coverage = series.length > 0 && series.length <= 3 ? el('p', [
    num.format(series.length), lang === 'ru' ? ' · Опубликованные точки' : ' ta e’lon qilingan indeks nuqtasi',
    point?.change === 0 ? (lang === 'ru' ? ' · Без изменений' : ' · O‘zgarish kuzatilmadi') : '',
  ], 'bits') : null;
  const graph = chart(series, [], num.format, { label: weekly ? 'Haftalik narxlar indeksi grafigi' : 'Smartfon narxlari indeksi grafigi', locale: 'uz-Latn-UZ', width: 700,
    minPad: 0.5, compactPrecision: false, periodDays: weekly ? 7 : 1, empty: 'Taqqoslanadigan smartfon narxlari hali yig‘ilmagan.',
    keyboard: 'Sana uchun chap va o‘ng tugmalarni, tanlash uchun Enter tugmasini bosing.',
    onActivate: (item) => { location.href = route('trends', { date: item.day }); } });
  const reasons = Object.entries(point?.excluded ?? {}).map(([id, count]) => excludes[id] + ' · ' + count);
  const grid = points.length ? detail('Indeks jadvali', table('Indeks jadvali', ['Sana', 'Indeks', weekly ? 'Haftalik farq' : 'Kunlik farq', 'Qamrov', 'Segment'],
    [...points].reverse().map((item) => ({ values: [link(route('trends', { date: item.day }), item.day), item.value == null ? '—' : num.format(item.value),
      signed(item.change), (item.status === 'base' ? item.eligible : item.matched) + ' / ' + item.total,
      item.segment ? item.segment + ' · ' + item.base : 'Qamrov yetarli emas'] })))) :
    (operator ? link(route('sources'), 'Manbalarni ulash yoki fayl import qilish', 'empty-link') : null);
  const graphDetails = detail('Indeks grafigi', graph);
  graphDetails.open = operator || params.get('period') === 'week' || params.has('date');
  const card = panel('Smartfon narxlari indeksi', header, coverage, graphDetails,
    weekly ? paragraph('Hafta yakuni yakshanba kungi savat indeksidan olinadi.') : null,
    point?.status === 'gap' ? box('Qamrov yetarli emas yoki bir xil takliflar ikki kunda qayd etilmagan.') : null,
    detail('Indeks qamrovi va ma’lumotlar',
      el('p', ['So‘nggi kuzatuv · ', time(mode === 'demo' ? data.newest : last)], 'bits'),
      paragraph(point?.base ? 'Segment bazasi · ' + point.base + ' · 100 punkt' : 'Nashr chegarasi · ' + pct(data.threshold)),
      reasons.length ? paragraph('Indeksdan chiqarildi · ' + reasons.join(' · ')) : null), grid);
  card.classList.add('dashboard-index');
  return card;
}
function contributors(data) {
  const items = data.selected?.contributors ?? [];
  const product = (pair) => route('product', { id: pair.productId, offer: pair.after.offerId, date: data.date });
  return panel('Kunlik hissa', items.length ? null :
    box('Bu sanada indeks harakati hisoblanmagan. Kamida ikki qo‘shni kunlik mos kuzatuv kerak.'),
  ...items.map((item) => div('contributor', div('spread', link(product(item.pairs[0]), item.title),
    el('strong', [icon(item.contribution > 0 ? 'up' : item.contribution < 0 ? 'down' : 'minus'), sign.format(item.contribution * 100) + ' log-b.'], 'numeric')),
  el('details', [el('summary', item.pairs.length + ' juft dalil'), ...item.pairs.map((pair) => el('span', [
    link(product(pair), pair.after.store + ' · ' + pair.after.seller),
    el('small', [time(pair.before.observedAt), ' · ', money(pair.before.price), ' → ', time(pair.after.observedAt), ' · ', money(pair.after.price)], 'bits'),
  ], 'pair'))]))));
}
async function trends() {
  const data = await read(api('analyst/overview', context()));
  setDataset(data.newest);
  const metric = (label, value, glyph) => div('dashboard-metric', el('span', [icon(glyph), label]), el('strong', value, 'numeric'));
  return [head(titles.trends, null, div('filters', label('Davr', select([['', 'Kunlik'], ['week', 'Haftalik']], params.get('period'),
    (value) => { location.href = route('trends', { period: value }); })), controls(data))), indexPanel(data),
    div('dashboard-tiles',
      metric('Kuzatilgan mahsulotlar', num.format(data.monitored.products), 'layers'),
      metric('Faol sotuvchilar', num.format(data.monitored.sellers), 'store'),
      operator ? link(route('cases'), [metric('Ochiq tekshiruvlar', num.format(data.open.length), 'receipt'), icon('arrow')], 'dashboard-action-tile') :
        metric('Savat qamrovi', (data.selected?.status === 'base' ? data.selected.eligible : data.selected?.matched ?? 0) + ' / ' + data.basket.variants.length, 'compare')),
    el('section', [el('header', [el('h2', 'Indeks tafsilotlari'),
      link(route('products'), 'Kuzatilgan mahsulotlar', 'button')], 'dashboard-details-head'), operator ?
      div('dashboard-details-grid', contributors(data), panel('Ochiq tekshiruvlar', data.open.length ? queueTable(data.open) : box('Bu sana va manbada ochiq signal yo‘q.'),
      !data.open.length && data.latest.length ? observations(data.latest, 'So‘nggi kuzatuvlar') : null,
      data.open.length ? link(route('cases'), 'Barcha tekshiruvlarni ko‘rish', 'empty-link') : null)) :
      div('panel', detail('Indeksga ta’sir qilgan mahsulotlar', contributors(data)))], 'dashboard-details')];
}

function dashboardSearch() {
  const input = Object.assign(el('input'), { id: 'dashboard-search', name: 'q', type: 'search', required: true,
    minLength: 2, maxLength: 500, placeholder: t('Model yoki havola') });
  const inputLabel = Object.assign(el('label', 'Mahsulot nomi yoki do‘kon havolasi', 'sr-only'), { htmlFor: input.id });
  const submit = Object.assign(el('button', ['Qidirish', icon('arrow')], 'button primary'), { type: 'submit' });
  const form = Object.assign(el('form', [inputLabel, icon('search'), input, submit], 'dashboard-query'), { action: '/shop' });
  form.setAttribute('role', 'search');
  input.addEventListener('input', () => input.setCustomValidity(''));
  form.addEventListener('submit', (event) => {
    input.value = input.value.trim();
    if (input.value.length >= 2) return;
    event.preventDefault();
    input.setCustomValidity(t('Kamida ikki belgi kiriting.'));
    input.reportValidity();
  });
  const stores = div('marketplace-strip');
  stores.setAttribute('aria-label', t('Katalogdagi do‘konlar'));
  const load = async () => {
    try {
      const data = await read('/api/shop/marketplaces');
      stores.replaceChildren(...data.stores.map((s) => {
        const item = link('/shop?' + new URLSearchParams({ view: 'catalog', source: s.id }), [storeMark(s.name, s.id), s.name], 'marketplace-link');
        if (!s.count) item.title = t('Hozircha taklif yo‘q');
        return item;
      }));
    } catch { stores.replaceChildren(control('Qayta urinish', load)); }
  };
  void load();
  return el('section', [el('h1', 'Mahsulot qidirish'), form, el('h2', 'Katalogdagi do‘konlar', 'strip-heading'), stores], 'dashboard-search');
}

function trackingView() {
  return variantDesk({ compare: view === 'compare', mode, el, div, head, panel, table, control, money, time, read, post });
}

const variant = (attrs) => [attrs?.model?.toUpperCase(), attrs?.ram && attrs.ram + ' GB RAM',
  attrs?.storage && attrs.storage + ' GB', attrs?.network?.toUpperCase()].filter(Boolean).join(' · ');
const saving = (value) => value == null ? '' : value < 0 ? 'Minimumga nisbatan narx oshishi ' + pct(-value) : 'Minimumga nisbatan pasayish ' + pct(value);
function attributeList(info) {
  return el('dl', Object.entries(info.attributes).filter(([key]) => fields[key]).flatMap(([key, value]) => [
    el('dt', fields[key]), el('dd', [value, el('small', info.evidence[key] ? ' «' + info.evidence[key] + '»' : ' · manbaning tuzilgan maydoni', 'muted')]),
  ]));
}
const csvRow = (values) => values.map((value) => {
  const cell = String(value ?? '');
  return '"' + (/^[\s]*[=+@-]/.test(cell) ? "'" : '') + cell.replaceAll('"', '""') + '"';
}).join(',');
function extraction(data) {
  const cards = data.rows.slice(0, 8).map((row) => div('original', el('h3', row.store + ' · ' + row.seller), el('p', row.title),
    row.specs ? paragraph(row.specs) : null, attributeList(data.fields.find(({ id }) => id === row.offerId)),
    row.url ? link(row.url, 'Asl sahifa', 'empty-link', true) : null));
  const response = div('result-status');
  response.setAttribute('role', 'status');
  const extract = operator && data.selected ? control('Mahalliy ajratishni tekshirish', async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    response.textContent = 'Belgilar ajratilmoqda…';
    try {
      const info = await post(api('analyst/extract'), { offer: data.selected.offerId });
      response.replaceChildren(paragraph((info.reason ?? info.engine) + ' · ' + Math.round(info.milliseconds) + ' ms'),
        div('original', el('h3', info.model || info.engine), attributeList(info)));
    } catch (error) { response.replaceChildren(box(error.message, null, 'error')); }
    finally { button.disabled = false; }
  }, 'spark') : null;
  const pending = data.candidates.filter((candidate) => candidate.outcome === 'review');
  const download = operator && pending.length ? control('Yorliqlash uchun CSV olish', () => {
    const records = [csvRow(['family', 'split', 'left_title', 'right_title', 'label']), ...pending.map((candidate) =>
      csvRow([data.selected?.attributes?.model, '', data.selected?.title, candidate.listing.title, '']))].join('\r\n');
    const href = URL.createObjectURL(new Blob([records], { type: 'text/csv;charset=utf-8' }));
    const file = link(href, 'Yorliq fayli'); file.download = 'bozorai-ambiguous-' + mode + '.csv'; file.click();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  }) : null;
  const matchTable = table('Moslik nomzodlari', ['Manba e’loni', 'Xulosa', 'Mos belgilar', 'Zid belgilar'], data.candidates.map((candidate) => ({ values: [
    div('', candidate.listing.title, el('small', candidate.listing.store)), tag({ exact: 'Aniq mos', review: 'Tekshirish kerak', different: 'Boshqa variant' }[candidate.outcome],
      candidate.outcome === 'review' ? 'attention' : candidate.outcome === 'exact' ? 'match' : ''),
    candidate.agreements.map((key) => fields[key] ?? key).join(', ') || '—',
    candidate.conflicts.map((key) => fields[key] ?? key).join(', ') || '—',
  ] })));
  return panel('Asl e’lonlar va moslik dalili', data.alias ? link(data.alias, 'Variant va tarmoq · ishlab chiqaruvchi dalili', 'empty-link', true) : null,
    div('originals', ...cards),
    data.candidates.length ? detail('Moslik nomzodlari · ' + data.model, matchTable, download) : null, div('actions source-form', extract), response);
}
function discountInfo(screen) {
  if (!screen) return null;
  const description = screen.status === 'discrepancy' ? 'Oldingi mos kuzatuv eski e’lon narxidan past bo‘lgan.' :
    screen.status === 'clear' ? 'Kuzatuvlarda tafovut topilmadi.' : 'Ma’lumot yetarli emas. ' +
      ({ terms: 'Narx turi yoki taklif shartlari tasdiqlanmagan.', campaign: 'Kampaniya boshlangan sana va manbasi tasdiqlanmagan.',
        coverage: '30 kunlik kuzatuv qamrovi to‘liq emas.' }[screen.missing] ?? '');
  return box(description, paragraph(screen.days + ' / 30 kun · Hisoblangan chegirma ' + pct(screen.advertised) +
    (screen.saving == null ? '' : ' · ' + saving(screen.saving))));
}
async function product() {
  const data = await read(api('analyst/product/' + params.get('id'), { date: params.get('date'), offer: params.get('offer') }));
  const fromPilot = params.get('from') === 'pilot';
  const offers = data.rows.map((row) => {
    const seller = link(route('product', { id: data.id, offer: row.offerId, from: fromPilot ? 'pilot' : null, variant: params.get('variant') }) + '#sotuvchi-tarixi',
      [storeMark(row.store), row.store === row.seller ? row.store : row.store + ' · ' + row.seller], 'comparison-store');
    seller.setAttribute('aria-label', row.store + ' narx tarixini ochish');
    return { values: [
    seller,
    row.payment === 'cash' ? el('span', offerMoney(row), 'numeric') : '—',
    row.payment === 'installment' ? el('span', offerMoney(row) + ' / oy', 'numeric') : '—',
    row.exclusion ? tag(excludes[row.exclusion], 'attention') : tag('Taqqoslanadi', 'match'), time(row.observedAt),
  ] };
  });
  const raw = observations(data.observations, 'Narx dalillari');
  const campaign = data.selected?.campaignStart;
  const graph = chart(data.points, [], (amount, short) => short ? abbr.format(amount / 100) : money(amount), {
    width: 680, label: 'Naqd narx tarixi grafigi', locale: 'uz-Latn-UZ', compareReference: true, campaignDay: dayOf(campaign),
    empty: 'Taqqoslanadigan naqd narx kuzatuvi yo‘q.', keyboard: 'Kuzatuv uchun chap va o‘ng strelkadan foydalaning.',
    onPoint(point) {
      for (const node of raw.querySelectorAll('[data-key]')) node.toggleAttribute('data-selected', node.dataset.key === point.key);
    },
  });
  const legend = div('legend', el('span', [el('i'), 'Naqd narx']), el('span', [el('i', null, 'old'), 'E’lon qilingan eski narx']),
    campaign ? el('span', [el('i', null, 'event'), 'Kampaniya boshi · ' + dayOf(campaign)]) : null);
  const comparable = data.crossStore ?? [];
  const crossRows = comparable.flatMap((item) => {
    const points = new Map([...item.daily, ...item.intraday].map((point) => [point.key, point]));
    return [...points.values()].map((point) => ({ ...point, store: item.store, url: item.url }));
  }).sort((a, b) => b.observedAt.localeCompare(a.observedAt));
  const historyTable = comparable.length ? table('Do‘konlar bo‘yicha narx dalillari', ['Manba', 'Kuzatuv vaqti', 'Naqd narx'],
    crossRows.map((point) => ({ key: point.key, values: [point.url ? link(point.url, point.store, '', true) : point.store,
      time(point.observedAt), moneyCell(point.price)] }))) : null;
  const compare = comparable.length ? div('section', panel('Do‘konlar bo‘yicha narx tarixi',
    storeHistory(comparable, money, historyTable), detail('Do‘konlar bo‘yicha narx dalillari', historyTable))) : null;
  const listing = panel('Sotuvchi takliflari', offers.length ? table('Sotuvchi takliflari',
    ['Sotuvchi tarixi', 'Naqd narx', 'Oyiga to‘lov', 'Holat', 'Kuzatuv'], offers) : box('Bu sanada taklif yo‘q.'));
  if (data.median != null) listing.insertBefore(paragraph(['Median narx · ', moneyCell(data.median), ' · ', String(data.sellers), ' sotuvchi']), listing.children[1]);
  const regions = data.regions.length ? panel('Hududlar bo‘yicha narx', table('Hududlar bo‘yicha narx',
    ['Hudud', 'Sotuvchilar', 'Median narx'], data.regions.map((row) => ({ values: [areaNames[row.area] ?? row.area, row.sellers, moneyCell(row.median)] })))) : null;
  const sellerChart = panel('Naqd narx tarixi', data.selected ? paragraph([data.selected.store, ' · ', time(data.selected.observedAt)]) : null,
    legend, graph, discountInfo(data.discount), detail('Narx va dalillar jadvali', raw));
  sellerChart.id = 'sotuvchi-tarixi';
  sellerChart.tabIndex = -1;
  return [head(data.title, variant(data.selected?.attributes) || 'Saqlangan mahsulot', fromPilot ?
    link(route('pilot', { variant: params.get('variant') }), 'Narxlarni tekshirishga qaytish', 'button') :
    operator ? link(route('cases'), 'Tekshiruvlarga qaytish', 'button') : link(route('products'), 'Mahsulotlarga qaytish', 'button')),
    fromPilot ? compare : listing, fromPilot ? div('section', listing) : compare,
    regions, div('section detail-columns', sellerChart, extraction(data))];
}
async function queue() {
  const active = params.get('queue') ?? '';
  const scope = { ...context(), queue: active };
  const { items } = await read(api('analyst/cases', scope));
  const filters = [['', 'Barcha signallar'], ...Object.entries(kinds), ...Object.entries(states)];
  return [head('Tekshiruvlar', 'Sotuvchi takliflariga oid dalilga asoslangan signallar.', div('filters',
    label('Signal yoki holat', select(filters, active, (value) => { location.href = route('cases', { queue: value }); })),
    items.length ? link(api('analyst/cases/export.json', scope), 'Hisobotni yuklab olish', 'button') : null)),
  panel('Tekshiruv navbati', items.length ? queueTable(items) : box('Tanlangan filtrda tekshiruv yo‘q.'))];
}
function evidenceTable(packet) {
  const entries = [packet.observation, packet.minimum, packet.increase, ...packet.inputs].filter(Boolean);
  const unique = [...new Map(entries.map((row) => [row.key, row])).values()];
  return table('Manba dalillari', ['Kuzatuv va import', 'Naqd narx', 'Asl e’lon', 'Dalil'], unique.map((row) => ({ values: [
    div('', time(row.observedAt), el('small', [time(row.receivedAt)])), moneyCell(row.price),
    div('', row.url ? link(row.url, row.title, '', true) : row.title, el('small', row.store + ' · ' + row.seller)),
    div('', row.evidence || 'Saqlangan kuzatuv', row.sha256 ? el('small', 'Yozuv SHA-256 ' + row.sha256) : null,
      row.sourceSha256 ? el('small', 'Manba fayli SHA-256 ' + row.sourceSha256) : null),
  ] })));
}
async function review() {
  const id = params.get('id');
  const path = api('analyst/cases/' + id);
  let packet = await read(path);
  const discount = packet.kind === 'discount';
  const promotion = packet.kind === 'promotion';
  const promotionFindings = { invalid_reference: 'E’lon qilingan eski narx joriy narxdan yuqori emas.',
    percentage: 'E’londagi foiz kuzatilgan narxlardan hisoblangan foizga mos kelmaydi.',
    missing_reference: 'Foiz ko‘rsatilgan, eski narx esa kuzatuvda qayd etilmagan.',
    campaign: 'Kuzatuvda aksiya boshlangan sana yoki uni tasdiqlovchi manba yetishmaydi.' };
  const finding = discount ? 'Eski narx avval kuzatilgan minimumdan yuqori.' :
    promotion ? promotionFindings[packet.finding] :
      (packet.movement < 0 ? 'Naqd narx oldingi yetti kun medianidan past.' : 'Naqd narx oldingi yetti kun medianidan yuqori.');
  const item = (name, value) => div('', el('small', name), el('strong', value));
  const stats = discount ? div('stat-grid', item('Kampaniyadagi narx', money(packet.observation.price)),
    item('E’lon qilingan eski narx', money(packet.observation.reference)), item('Kuzatilgan minimum', money(packet.minimum.price))) :
    promotion ? div('stat-grid', item('Joriy naqd narx', money(packet.observation.price)), item('E’lon qilingan eski narx', money(packet.observation.reference)),
      item('E’londagi foiz', packet.observation.displayedPercent == null ? '—' : num.format(packet.observation.displayedPercent) + '%')) :
    div('stat-grid', item('Joriy naqd narx', money(packet.observation.price)), item('Oldingi 7 kun mediani', money(packet.median)),
      item('O‘zgarish', signed(packet.movement)));
  const note = Object.assign(el('textarea'), { rows: 3, maxLength: 1000, placeholder: t('Dalil yoki qaror izohi') });
  const feedback = el('p', null, 'result-status'); feedback.setAttribute('role', 'status');
  const log = el('ol', [], 'activity');
  const badge = tag(states[packet.status], 'attention');
  badge.tabIndex = -1;
  const buttons = div('actions');
  function draw() {
    badge.textContent = t(states[packet.status]);
    badge.className = 'status-label ' + (packet.status === 'closed' ? 'match' : 'attention');
    const events = packet.events.slice().reverse().map((event) => el('li', [time(event.at), ' · ', states[event.status], event.note ? ' · ' + event.note : '']));
    log.replaceChildren(...(events.length ? events : [el('li', 'Hali ko‘rib chiqish amali yo‘q.')]));
    for (const button of buttons.querySelectorAll('button')) {
      button.disabled = false;
      button.hidden = button.value === packet.status || packet.status === 'closed' && button.value !== 'open';
      button.classList.toggle('primary', button.value === ({ open: 'review', review: 'closed', closed: 'open' })[packet.status]);
    }
  }
  for (const [value, title] of [['review', 'Tekshiruvni boshlash'], ['closed', 'Tekshiruvni yopish'], ['open', 'Tekshiruvni qayta ochish']]) {
    const button = control(title, async () => {
      for (const action of buttons.querySelectorAll('button')) action.disabled = true;
      try { packet = await post(path, { status: value, note: note.value }); note.value = ''; feedback.textContent = t('Qaror saqlandi.'); }
      catch (error) { feedback.textContent = error.message; }
      finally { draw(); badge.focus(); }
    });
    button.value = value;
    buttons.append(button);
  }
  draw();
  const discountScore = (name, value, style) =>
    div('discount-score ' + style, el('span', name), el('strong', value));
  const compare = discount ? div('discount-comparison',
    discountScore('Eski narx bo‘yicha chegirma', pct(packet.advertised), 'claim-score'),
    discountScore(packet.saving < 0 ? 'Kuzatilgan minimumdan yuqori' : 'Minimumga nisbatan chegirma',
      pct(packet.saving == null ? null : Math.abs(packet.saving)), 'reference-score')) : null;
  const context = detail('Hisob-kitob va kuzatuv yozuvlari',
    packet.window ? paragraph([packet.days + ' / ' + packet.window + ' kun · ' + packet.from + ' – ' + packet.through + ' · ' + packet.rule]) : null,
    discount ? paragraph(['Minimum kuzatilgan vaqt ', time(packet.minimum.observedAt), ' · Kampaniya boshi ',
      time(packet.observation.campaignStart), ' · ', packet.observation.campaignSource,
      ...(packet.observation.displayedPercent == null ? [] : [' · E’londagi foiz ' + num.format(packet.observation.displayedPercent) + '%'])]) :
      promotion ? paragraph(packet.rule) : paragraph('Signal chegarasi ' + pct(packet.threshold) + ' · kamida 4 avvalgi kun.'), evidenceTable(packet));
  const byDay = new Map([...packet.inputs, packet.observation].sort((a, b) => a.observedAt.localeCompare(b.observedAt))
    .map((row) => [dayOf(row.observedAt), { day: dayOf(row.observedAt), price: row.price, reference: row.reference, count: 1 }]));
  const graph = chart([...byDay.values()], [], (amount, short) => short ? abbr.format(amount / 100) : money(amount), {
    label: 'Tekshiruv narxlari grafigi', locale: 'uz-Latn-UZ', compareReference: discount || promotion,
    campaignDay: dayOf(packet.observation.campaignStart), empty: 'Narx tarixi mavjud emas.',
    keyboard: 'Kuzatuv uchun chap va o‘ng strelkadan foydalaning.',
  });
  const source = packet.observation;
  return [head(kinds[packet.kind], packet.observation.title, link(route('cases'), 'Tekshiruvlarga qaytish', 'button')),
    div('detail-columns', panel('Dalil va hisob', div('spread', el('p', finding, 'case-finding'), badge), compare, stats,
      el('p', [t('Ustuvorlik') + ' · ', priorities[packet.priority], ' · ', confidence[packet.confidence], ' · ', time(source.observedAt), ' · ',
        source.url ? link(source.url, source.store, '', true) : source.store], 'bits'),
      packet.increase ? el('p', [t('Aksiya oldidan kuzatilgan narx oshishi') + ' · ', moneyCell(packet.increase.price), ' · ', time(packet.increase.observedAt)], 'bits') : null,
      graph,
      div('actions source-form', link(api('analyst/cases/' + id + '/evidence.json'), [icon('upload'), 'Dalillarni yuklab olish'], 'button'),
        link(route('product', { id: packet.productId, offer: packet.observation.offerId, date: dayOf(packet.observation.observedAt) }), 'Mahsulot tarixini ochish', 'button')), context),
    panel('Qaror', label('Tahlilchi izohi', note), buttons, feedback, detail('Qarorlar tarixi', log)))];
}

const sourceStates = { observed: 'Kuzatildi', stale: 'Eskirgan', failed: 'Ulanmadi', synthetic: 'Demo', unconfigured: 'Sozlanmagan',
  restricted: 'Kirish cheklangan', closed: 'Faoliyat yakunlangan', license_required: 'Litsenziya kerak', waiting: 'Kutilmoqda' };
const types = { fixture: 'Deterministik demo', historical_import: 'Sotuvchi fayli', drop: 'Kuzatiladigan jild', feed: 'Ruxsatli oqim',
  public_page: 'Mahsulot sahifasi', adapter: 'Adapter' };
function sourceTable(items) {
  return table('Ma’lumot manbalari', ['Manba va turi', 'Holat', 'Yozuvlar', 'Oxirgi kuzatuv', 'Oxirgi import', 'Izoh'], items.map((row) => ({
    store: row.store, values: [div('', div('comparison-store', storeMark(row.store, row.id), row.store), el('small', types[row.sourceType] || row.sourceType)),
      tag(sourceStates[row.status] ?? row.status, row.status === 'failed' ? 'issue' : row.status === 'stale' ? 'attention' : ''),
      String(row.count), time(row.lastCapture), time(row.lastImport ?? row.lastRun),
      div('', row.reason, row.nextRetry ? el('small', ['Qayta urinish ', time(row.nextRetry)]) : null,
        ...(row.receipts || []).slice(0, 3).map((receipt) => el('small', [receipt.name + ' · ' + receipt.count + ' yozuv · ',
          time(receipt.receivedAt), ' · SHA-256 ' + receipt.hash])))],
  })));
}
async function sources() {
  const data = await read(api('analyst/status'));
  setDataset(data.newest);
  const feedback = el('p', null, 'result-status');
  feedback.setAttribute('role', 'status');
  let grid = sourceTable(data.sources);
  async function updateGrid(changed) {
    const latest = await read(api('analyst/status'));
    const replacement = sourceTable(latest.sources);
    for (const row of replacement.querySelectorAll('tr[data-store]')) if (changed.includes(row.dataset.store)) row.classList.add('changed-row');
    grid.replaceWith(replacement);
    grid = replacement;
  }
  const formats = { csv: 'text/csv', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', json: 'application/json' };
  const upload = Object.assign(el('input'), { type: 'file', accept: '.csv,.xlsx,.json', required: true });
  const submit = el('button', 'Kuzatuvlarni import qilish', 'button primary');
  submit.type = 'submit';
  const form = el('form', [label('CSV, Excel yoki JSON fayli', upload), submit, link(api('import-template.csv'), 'CSV andozasi', 'button')], 'filters source-form');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const file = upload.files[0];
    const format = file?.name.split('.').at(-1).toLowerCase();
    if (!Object.hasOwn(formats, format) || file.size > 1_048_576) { feedback.textContent = '1 MB gacha bo‘lgan CSV, XLSX yoki JSON faylini tanlang.'; return; }
    submit.disabled = true;
    feedback.textContent = 'Kuzatuvlar tekshirilmoqda…';
    try {
      const report = await read(api('imports', { format }), { method: 'POST', body: file,
        headers: { 'content-type': formats[format] } });
      feedback.replaceChildren(document.createTextNode(report.inserted + ' yozuv kiritildi · ' + report.duplicates + ' takror · ' + report.errors.length + ' rad etildi.'),
        ...(report.errors.length ? [el('span', ' ' + report.errors[0].row + '-qator · ' + report.errors[0].message)] : []));
      await updateGrid(report.stores ?? []);
    } catch (error) { feedback.textContent = error.message; }
    finally { submit.disabled = false; submit.focus(); }
  });
  const run = control('Bir marta yig‘ish', async () => {
    run.disabled = true;
    feedback.textContent = 'Manbalar tekshirilmoqda…';
    try {
      const result = await post(api('collection/run'), {});
      feedback.textContent = result.started ? 'Yig‘ish tugadi. Quyida har bir manbaning holati ko‘rsatilgan.' : result.reason;
      await updateGrid(result.sources?.filter((row) => row.accepted).map((row) => row.name) ?? []);
    } catch (error) { feedback.textContent = error.message; }
    finally { run.disabled = false; run.focus(); }
  }, 'refresh');
  let scheduled = !!data.collection?.enabled;
  const period = control(scheduled ? 'Jadvalni to‘xtatish' : 'Jadvalni yoqish', async () => {
    period.disabled = true;
    try {
      const result = await post(api('collection/periodic'), { enabled: !scheduled });
      scheduled = result.enabled;
      period.setAttribute('aria-pressed', String(scheduled));
      period.textContent = scheduled ? 'Jadvalni to‘xtatish' : 'Jadvalni yoqish';
      feedback.textContent = scheduled ? 'Yig‘ish jadvali ishga tushdi.' : 'Yig‘ish jadvali faol emas.';
    } catch (error) { feedback.textContent = error.message; }
    finally { period.disabled = false; period.focus(); }
  });
  period.setAttribute('aria-pressed', String(scheduled));
  const methodology = panel('Indeks metodikasi',
    el('p', 'Savat versiyasi ' + data.basket.version + '. Har bir aniq smartfon variantiga teng vazn beriladi.'),
    paragraph('Bir xil taklifning qo‘shni kunlardagi oxirgi mos naqd narxlari juftlanadi. Har variant ichida va variantlar orasida geometrik o‘rtacha olinadi. Uzilishdan keyin yangi segment 100 dan boshlanadi.'),
    paragraph('Nashr chegarasi ' + pct(data.threshold) + '. Narx oshishi signali uchun ' + pct(data.movementThreshold) + ' va kamida 4 avvalgi kun.'),
    el('ul', data.basket.variants.map((item) => el('li', item.title))),
    paragraph('Chegirma signali kampaniya e’lonidan oldingi 30 kalendar kunidagi eng past mos narxga tayanadi. Qishloq xo‘jaligi mahsulotlariga istisno bor.'),
    link(data.law, 'Chakana savdo qoidalari · 187²²-band', 'empty-link', true));
  const report = data.model?.report;
  const metrics = (name, item) => paragraph(name + ' · TP ' + item.tp + ' · FP ' + item.fp + ' · FN ' + item.fn + ' · Aniqlik ' + pct(item.precision) +
    ' · Qamrab olish ' + pct(item.recall) + ' · Tekshiruvga qoldi ' + pct(item.reviewRate) + ' · ' + num.format(item.milliseconds) + ' ms');
  const models = panel('Moslik modeli',
    el('p', 'Aniq qoidalar model, tarmoq, xotira va variant daliliga tayanadi. Zid xotira yoki tarmoq avtomatik moslikni bekor qiladi.'),
    paragraph(data.extraction.configured ? 'Mahalliy Ollama sozlangan · ' + data.extraction.model : 'Ollama ulanmagan. Mahalliy deterministik ajratgich ishlaydi.'),
    report ? paragraph((data.model.simulated ? 'Simulyatsiya' : 'Yorliqlangan ma’lumot') + ' · ' + report.trained.pairs + ' juft · ' + report.trained.families + ' test oilasi') :
      box('Baholangan model ulanmagan. Alohida mahsulot oilalari bo‘yicha inson tekshirgan juftliklar kerak.'),
    report ? metrics('Qoidalar', report.rules) : null, report ? metrics('Logistik regressiya', report.trained) : null,
    report?.trained.error ? paragraph('Xato misoli · ' + report.trained.error.right + ' · ' + report.trained.error.outcome) : null);
  const cadence = data.collection ? paragraph('Yig‘ish oralig‘i ' + data.collection.interval + ' daqiqa' +
    (data.collection.configured ? '' : ' · Ruxsatli oqim yoki kuzatiladigan jild sozlanmagan')) : null;
  return [head('Manbalar va import', 'Yig‘ish holati, savat qamrovi va qoida versiyalari.'),
    panel('Ma’lumot manbalari', paragraph(data.counts.observations + ' kuzatuv · ' + data.counts.offers + ' taklif'), cadence,
      mode === 'observed' ? div('actions source-form', run, period) : null,
      mode === 'observed' ? form : box('Demo yozuvlari belgilangan sana bilan qayta tiklanadi. Import kuzatilgan to‘plamga yoziladi.'),
      feedback, grid),
    div('section detail-columns', methodology, models)];
}
function setDataset(newest) {
  const banner = $('dataset-state');
  banner.hidden = mode === 'observed' && view === 'pilot';
  banner.classList.toggle('demo', mode === 'demo');
  banner.textContent = t(mode === 'demo' ? 'Demo · Sun’iy ssenariy' : 'Manba kuzatuvlari');
  if (newest) banner.append(' · ', time(newest));
}
function loginPanel(configured) {
  document.body.classList.add('admin-login');
  const user = Object.assign(el('input'), { type: 'text', name: 'username', autocomplete: 'username', required: true, maxLength: 128 });
  const password = Object.assign(el('input'), { type: 'password', name: 'password', autocomplete: 'current-password', required: true, maxLength: 256 });
  const submit = Object.assign(el('button', 'Kirish', 'button primary'), { type: 'submit', disabled: !configured });
  const status = el('p', configured ? null : 'Administrator paroli sozlanmagan.', 'result-status');
  status.setAttribute('role', 'status');
  const form = Object.assign(el('form', [label('Login', user), label('Parol', password), submit, status], 'admin-form'), { method: 'post' });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    submit.disabled = true;
    try {
      await post('/api/admin/login', { username: user.value, password: password.value });
      location.reload();
    } catch (error) {
      status.textContent = error.message;
      password.value = '';
      password.focus();
      submit.disabled = false;
    }
  });
  return el('section', [el('h1', 'Administrator'), form], 'panel admin-login-panel');
}

async function boot() {
  const page = $('page');
  document.title = 'BozorAI · ' + t(titles[view]);
  if (!adminPath && privateViews.has(view)) {
    location.replace('/');
    return;
  }
  if (adminPath) {
    try {
      const session = await read('/api/admin/session');
      operator = session.authenticated;
      if (!operator) {
        document.title = 'BozorAI · Administrator';
        page.replaceChildren(loginPanel(session.configured));
        page.removeAttribute('aria-busy');
        $('notice').textContent = 'Kirish oynasi tayyor.';
        return;
      }
    } catch (error) {
      page.replaceChildren(box(error.message, control('Qayta urinish', () => location.reload()), 'error'));
      page.removeAttribute('aria-busy');
      return;
    }
    $('mode-control').hidden = false;
    const brand = document.querySelector('.brand');
    brand.href = '/admin';
    brand.setAttribute('aria-label', 'BozorAI, administrator');
    $('mode').closest('.topbar-settings').append(control('Chiqish', async (event) => {
      event.currentTarget.disabled = true;
      try { await post('/api/admin/logout', {}); location.replace('/admin'); }
      catch (error) { $('notice').textContent = error.message; event.currentTarget.disabled = false; }
    }));
  }
  setupNavigation({
    admin: operator,
    active: ({ product: operator ? 'cases' : 'products', case: 'cases' }[view] ?? view),
    analystRoute(id) {
      const next = new URLSearchParams();
      if (lang === 'ru') next.set('lang', lang);
      const requested = params.get('mode');
      if (id === 'pilot') next.set('mode', 'observed');
      else if (requested === 'observed' || requested === 'demo') next.set('mode', requested);
      if (id !== 'overview') next.set('view', id);
      const root = operator && id !== 'overview' ? '/admin' : '/';
      return next.size ? root + '?' + next : root;
    },
  });
  if (view === 'overview') {
    document.body.classList.add('search-workspace');
    page.replaceChildren(dashboardSearch());
    page.removeAttribute('aria-busy');
    $('notice').textContent = t('Qidiruv tayyor.');
    return;
  }
  const skeleton = div('panel loading', el('span'), el('span'), el('span'));
  skeleton.setAttribute('aria-hidden', 'true');
  page.replaceChildren(skeleton);
  try {
    const requested = params.get('mode');
    mode = ['demo', 'observed'].includes(requested) ? requested : (await read('/api/health')).initial;
    if (requested !== mode) history.replaceState(null, '', route(view, { id: params.get('id'), offer: params.get('offer') }));
    $('mode').disabled = false;
    $('mode').value = mode;
    $('mode').addEventListener('change', (event) => {
      mode = event.target.value;
      const target = ['product', 'case'].includes(view) ? (view === 'product' ? 'products' : 'cases') : view === 'pilot' ? 'trends' : view;
      location.href = route(target, { date: null, source: null, area: null, q: null, queue: null });
    });
    setDataset();
    $('breadcrumb').textContent = t(titles[view]);
    const screens = { discount: () => discountPage({ mode, params, el, div, head, panel, label, link, control, detail, chart, money, pct, time, post, route }), trends, products: trackingView, product, cases: queue, case: review, sources, pilot, compare: trackingView };
    page.replaceChildren(...(await screens[view]()).filter(Boolean));
    if (view === 'case' || view === 'product') page.dataset.viewIn = 'detail';
    if (view === 'product' && location.hash === '#sotuvchi-tarixi') $('sotuvchi-tarixi')?.focus();
    $('notice').textContent = titles[view] + ' yuklandi.';
  } catch (error) {
    const failure = box(error.message || 'Sahifa yuklanmadi.', control('Qayta urinish', () => location.reload()), 'error');
    page.replaceChildren(head(titles[view]), failure);
    $('notice').textContent = t('Sahifa yuklanmadi.');
  }
  page.removeAttribute('aria-busy');
}
for (const target of document.querySelectorAll('[data-icon]')) target.append(icon(target.dataset.icon));
if (lang === 'ru') {
  document.querySelector('.skip').textContent = 'К содержанию';
  document.querySelector('#toggle-nav span:last-child').textContent = 'Меню';
  $('navigation').setAttribute('aria-label', 'Основное меню');
  $('mode-label').textContent = 'Набор данных';
  for (const option of $('mode').options) option.textContent = t(option.textContent);
}

const pairLabels = { same: 'Aynan mos', different: 'Turli variant', review: 'Tekshirish kerak' };
function pairReceipt(item, open = false) {
  const details = table('Qwen tekshirgan iboralar', ['Belgi', item.a.store, item.b.store, 'Tekshiruv'], item.evidence.map((entry) => ({
    values: [fields[entry.field] ?? entry.field, '«' + entry.a + '»', '«' + entry.b + '»',
      entry.aValue === entry.bValue ? 'Mos' : 'Farq · ' + entry.aValue + ' / ' + entry.bValue],
  })));
  const raw = el('pre', JSON.stringify({ decision: item.modelDecision, evidence: item.modelEvidence }, null, 2), 'raw-model');
  const summary = item.a.store + ' × ' + item.b.store + ' · ' + item.a.attributes.model.toUpperCase() + ' · ' +
    item.a.attributes.storage + ' / ' + item.b.attributes.storage + ' GB';
  const outcome = tag(pairLabels[item.result], item.result === 'same' ? 'match' : item.result === 'different' ? 'issue' : 'attention');
  const receipt = el('article', [div('spread', el('strong', summary), outcome),
    paragraph([item.model + ' · Qwen tanlovi: ' + pairLabels[item.modelDecision] + ' · ' + Math.round(item.milliseconds) + ' ms · ', time(item.runAt)]),
    item.conflicts.length ? paragraph('Variantlar farqi · ' + item.conflicts.map((field) => fields[field] ?? field).join(', ')) : null,
    detail('Asl e’lon va model dalili',
      div('originals', ...[item.a, item.b].map((offer) => div('original', el('h3', offer.store), el('p', offer.title),
        offer.specs ? paragraph(offer.specs) : null, paragraph([time(offer.observedAt)]), offer.url ? link(offer.url, 'Asl e’lon', 'empty-link', true) : null))),
      item.evidence.length ? details : box('Modeldan tekshirilgan ibora olinmadi.'),
      item.rejected.length ? paragraph('Tekshiruvdan o‘tmagan iboralar · ' + item.rejected.map((field) => fields[field] ?? field).join(', ')) : null,
      paragraph('So‘rov andozasi ' + item.promptVersion + ' · ' + item.provider),
      item.validationVersion ? paragraph('Normallashgan model qiymatlari asl e’londagi iboralar bilan tekshirildi.') : null,
      item.fingerprint ? paragraph('Model SHA-256 · ' + item.fingerprint) : null,
      detail('Qwen qaytargan asl JSON', raw))], 'pilot-receipt');
  receipt.querySelector('details').open = open;
  return receipt;
}
const priceEligible = (offer) => offer.stock === 'in_stock' && offer.price > 0 && offer.price % 100 === 0 &&
  offer.payment === 'cash' && offer.currency === 'UZS' && (!offer.bundle || offer.bundle === 'standard');
const pilotProduct = (id, variant) => route('product', { id, variant, from: 'pilot', date: null, source: null, area: null, q: null });
const byPrice = (sku) => sku.offers.filter(priceEligible).sort((a, b) => a.price - b.price);

function priceTrack(price, min, max) {
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', '0 0 112 16');
  svg.setAttribute('class', 'price-track');
  svg.setAttribute('aria-hidden', 'true');
  const x = max === min ? 8 : 8 + 96 * (price - min) / (max - min);
  for (const [name, attrs] of [
    ['line', { x1: '8', x2: '104', y1: '8', y2: '8', class: 'track-base' }],
    ['line', { x1: '8', x2: x, y1: '8', y2: '8', class: 'track-sale' }],
    ['circle', { cx: x, cy: '8', r: '4.5' }],
  ]) {
    const shape = document.createElementNS(svgNS, name);
    for (const [key, value] of Object.entries(attrs)) shape.setAttribute(key, value);
    svg.append(shape);
  }
  return svg;
}

function priceDesk(sku, picker) {
  const offers = byPrice(sku);
  const min = offers[0]?.price;
  const max = offers.at(-1)?.price;
  const spread = offers.length > 1 ? max - min : null;
  const amount = spread ?? min;
  const latest = sku.offers.map((offer) => offer.observedAt).sort().at(-1);
  const price = amount == null ? el('p', 'Narx tasdiqlanmagan', 'price-metric price-metric-empty') :
    el('p', [num.format(amount / 100).replace(/[\u202f\u00a0]/g, ' '), el('span', ' so‘m')], 'price-metric');
  const summary = div('price-summary', picker, el('div', [
    el('p', spread != null ? 'Eng past va eng yuqori narx farqi' : 'Tasdiqlangan naqd narx', 'price-kicker'), price,
    el('p', [el('strong', offers.length + ' ta'), ' sotuvdagi taklif', ...(!latest ? [] : [' · ', time(latest)])], 'price-context'),
  ]), sku.productId ? link(pilotProduct(sku.productId, sku.id), ['Narx tarixini ochish', icon('arrow')], 'button price-history-link') : null);

  const title = div('offer-board-head', el('h2', 'Sotuvdagi narxlar'), el('span', 'Naqd to‘lov', 'offer-basis'));
  const lines = offers.map((offer) => {
    const source = offer.url ? link(offer.url, [storeMark(offer.store), offer.store, icon('arrow')], 'seller-link', true) : el('strong', [storeMark(offer.store), offer.store]);
    if (offer.url) source.setAttribute('aria-label', offer.store + ' mahsulot sahifasini ochish');
    return el('li', [div('offer-seller', source, offer.price === min && offers.length > 1 ? el('span', 'Eng past', 'lowest-tag') : null),
      priceTrack(offer.price, min, max), moneyCell(offer.price)], 'offer-line');
  });
  const excluded = sku.offers.filter((offer) => !priceEligible(offer));
  const exceptions = excluded.length ? detail(excluded.length + ' ta taklif taqqoslashga kirmadi',
    el('ul', excluded.map((offer) => el('li', offer.store + ' · ' +
      (offer.stock === 'out_of_stock' ? 'Sotuvda yo‘q' : 'Naqd narx tasdiqlanmagan'))), 'excluded-offers')) : null;
  const board = div('offer-board', title, lines.length ? el('ul', lines, 'offer-lines') : box('Sotuvdagi naqd taklif topilmadi.'), exceptions);
  return div('price-desk', summary, board);
}

function pairStage(trace, variants, chooseVariant) {
  if (!trace) return box('Qwen natijasi hali saqlanmagan.');
  const capacityConflict = trace.conflicts.includes('storage');
  const title = capacityConflict ? 'Xotira hajmi boshqa' : pairLabels[trace.result];
  const verified = trace.evidence.find((entry) => entry.field === (capacityConflict ? 'storage' : 'color'));
  const outcomeCopy = capacityConflict ? 'Bu narxlarni bitta variantga qo‘shib bo‘lmaydi.' :
    trace.result === 'same' ? 'Bu takliflarning narxini taqqoslash mumkin.' : 'Tasdiqlash uchun model yoki xotira dalili yetishmaydi.';
  const side = (offer, citation) => div('compare-side',
    el('span', offer.store, 'compare-store'),
    el('strong', offer.attributes.model.toUpperCase() + ' · ' + offer.attributes.storage + ' GB'),
    el('span', citation ? '“' + citation + '”' : offer.title, 'compare-citation'),
    offer.cashAtCapture != null ? el('span', money(offer.cashAtCapture), 'compare-cash numeric') : null);
  const result = div('compare-result', el('span', [icon(trace.result === 'same' ? 'check' : 'alert')], 'compare-symbol'),
    div('', el('h3', title), el('p', outcomeCopy)));
  result.dataset.result = trace.result;
  const proof = div('compare-pair', side(trace.a, verified?.a), el('span', trace.result === 'same' ? '=' : trace.result === 'different' ? '≠' : '?', 'compare-operation'),
    side(trace.b, verified?.b));
  proof.querySelector('.compare-operation').setAttribute('aria-hidden', 'true');
  const choices = capacityConflict ? div('compare-next', ...[trace.a, trace.b]
    .sort((a, b) => Number(a.attributes.storage) - Number(b.attributes.storage))
    .map((offer) => {
      const sku = variants.find((item) => item.offers.some(({ offerId }) => offerId === offer.offerId));
      return sku ? control(sku.storage + ' GB narxlarini ko‘rish', () => chooseVariant(sku.id)) : null;
    })) : null;
  return div('compare-stage', proof, result, choices, detail('Qwen dalillarini ochish', pairReceipt(trace, true)));
}

function runPair(data, onResult) {
  if (!data.model.configured) return null;
  const options = data.variants.flatMap((sku) => sku.offers.map((offer) => [
    offer.offerId, sku.title + ' · ' + offer.store, offer.store,
  ]));
  const first = options[0];
  const second = first && options.find((option) => option[2] !== first[2]);
  if (!second) return null;
  const left = select(options, first[0], () => {});
  const right = select(options, second[0], () => {});
  const status = el('p', null, 'result-status');
  status.setAttribute('role', 'status');
  const run = control('Ikkita e’lonni Qwen bilan tekshirish', async () => {
    run.disabled = true;
    status.textContent = 'Qwen e’lonlarni solishtiryapti…';
    try {
      onResult(await post(api('analyst/judges/compare'), { leftId: left.value, rightId: right.value }));
      status.textContent = 'Natija dalillar bilan saqlandi.';
    } catch (error) { status.textContent = error.message; }
    finally { run.disabled = false; }
  }, 'spark');
  return detail('Boshqa ikkita e’lonni tekshirish', div('pilot-inputs', label('Birinchi e’lon', left), label('Ikkinchi e’lon', right), run), status);
}

function matchLab(data, sku, chooseVariant) {
  const stage = div('match-stage');
  const choices = div('match-choices');
  choices.setAttribute('role', 'group');
  choices.setAttribute('aria-label', 'Qwen taqqoslash namunalari');
  const announced = el('p', null, 'sr-only');
  announced.setAttribute('role', 'status');
  const matching = data.traces.filter((item) => [item.a, item.b].every(({ attributes }) => attributes.model === sku.model &&
    attributes.storage === sku.storage && attributes.color === sku.color));
  const exact = matching.find((item) => item.result === 'same') ?? matching[0];
  const aliases = data.traces.find((item) => item.result === 'same' && item.a.attributes.color === 'navy');
  const mismatch = data.traces.find((item) => item.result === 'different' && item.conflicts.includes('storage'));
  const review = data.traces.find((item) => item.result === 'review' && item.validationVersion) ?? data.traces.find((item) => item.result === 'review');
  const examples = [
    [exact ? 'Tanlangan variant' : 'Bir xil variant', exact ?? data.traces.find((item) => item.result === 'same')],
    ['Navy va Dark Blue', aliases], ['128 GB va 256 GB', mismatch], ['Dalil yetishmaydi', review],
  ].filter(([, item], index, items) => item && items.findIndex(([, first]) => first?.id === item.id) === index);
  const audit = div('pilot-receipts', ...data.traces.map((item) => pairReceipt(item)));
  function show(item, pressed) {
    for (const action of choices.querySelectorAll('button')) action.setAttribute('aria-pressed', String(action === pressed));
    stage.replaceChildren(pairStage(item, data.variants, chooseVariant));
    if (item) announced.textContent = pairLabels[item.result];
  }
  for (const [name, item] of examples) {
    const action = control(name, () => show(item, action));
    choices.append(action);
  }
  show(examples[0]?.[1] ?? data.traces[0], choices.firstElementChild);
  const lab = el('section', [
    div('match-head', el('div', [el('h2', 'Bir xil variantmi?'), el('p', 'Qwen xulosasini asl e’longa tekshirib ko‘ring.')]),
      el('span', [icon('chip'), 'Mahalliy Qwen'], 'lab-label')),
    choices, stage, announced, operator ? runPair(data, (item) => {
      const index = data.traces.findIndex((saved) => saved.a.offerId === item.a.offerId && saved.b.offerId === item.b.offerId);
      if (index !== -1) data.traces.splice(index, 1);
      data.traces.unshift(item);
      audit.replaceChildren(...data.traces.map((item) => pairReceipt(item)));
      show(item);
    }) : null,
    data.traces.length ? detail('Barcha Qwen tekshiruvlari', audit) : null,
  ], 'match-lab');
  lab.id = 'variant-dalili';
  return lab;
}

async function pilot() {
  let data = await read(api('analyst/judges'));
  const main = div('judge-content');
  const status = el('p', null, 'result-status');
  status.setAttribute('role', 'status');
  const stamp = el('p', null, 'pilot-stamp');
  const refresh = control('Do‘kon narxlarini yangilash', async () => {
    refresh.disabled = true;
    status.textContent = 'Do‘kon sahifalari tekshirilyapti…';
    try {
      const capture = await post(api('analyst/judges/refresh'), {});
      data = await read(api('analyst/judges'));
      render();
      const checked = capture.checks.filter((item) => item.offerId).length;
      status.textContent = checked + ' / ' + capture.checks.length + ' sahifa tasdiqlandi.' +
        (capture.cached ? ' So‘nggi tekshiruv ko‘rsatildi.' : '');
    } catch (error) { status.textContent = error.message; }
    finally { refresh.disabled = false; }
  }, 'refresh');
  refresh.classList.add('pilot-refresh');
  refresh.disabled = data.canRefresh === false;
  let selected = data.variants.find((sku) => sku.id === params.get('variant'))?.id ?? data.variants[0]?.id;
  function chooseVariant(value) {
    selected = value;
    history.replaceState(null, '', route('pilot', { variant: selected }));
    render();
    main.querySelector('.price-summary select')?.focus();
  }
  function render() {
    const sku = data.variants.find((item) => item.id === selected);
    stamp.replaceChildren(icon('clock'), data.canRefresh === false || data.captured?.replayed ?
      'Saqlangan kuzatuv' : 'Oxirgi tekshiruv', data.captured ? time(data.captured.finished) : 'Hali tekshirilmagan');
    if (!sku) {
      main.replaceChildren(box('Variantlar topilmadi.'));
      return;
    }
    const picker = select(data.variants.map((item) => [item.id, item.title]), selected, chooseVariant);
    const catalog = table('Aniq smartfon variantlari', ['Variant', 'Sotuvda', 'Eng past naqd narx'], data.variants.map((item) => {
      const offers = byPrice(item);
      return { values: [item.productId ? link(pilotProduct(item.productId, item.id), item.title) : item.title,
        offers.length + ' / ' + item.offers.length, offers.length ? moneyCell(offers[0].price) : '—'] };
    }));
    const failures = data.captured?.checks.filter((item) => item.error) ?? [];
    const failed = failures.length ? detail('Tekshiruvdan o‘tmagan ' + failures.length + ' sahifa', table('Tekshiruv holati', ['Sotuvchi sahifasi', 'Sabab'],
      failures.map((item) => ({ values: [link(item.url, new URL(item.url).hostname, '', true), item.error] })))) : null;
    main.replaceChildren(priceDesk(sku, label('Telefon variantini tanlang', picker)), matchLab(data, sku, chooseVariant),
      div('pilot-archive', detail('Barcha ' + data.variants.length + ' variant', catalog), failed));
  }
  render();
  return [el('header', [div('', el('h1', 'Bir xil telefon. Qancha farq?'),
    el('p', 'Variantni tanlang, narxni solishtiring va moslik dalilini tekshiring.')),
  div('pilot-tools', !operator || refresh.disabled ? null : refresh, stamp)], 'page-head pilot-heading'), status, main];
}
void boot();
