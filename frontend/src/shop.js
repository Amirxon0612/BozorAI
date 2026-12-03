import { lang, locale, t, translateMarkup } from './language.js';
import { icon } from './icons.js';
import { setupNavigation } from './navigation.js';
import { setupPreferences } from './preferences.js';
import { priceHistory } from './price-history.js';
import { storeHistory } from './store-history.js';
import { storeMark } from './store-mark.js';

const $ = (id) => document.getElementById(id);
document.documentElement.lang = lang === 'ru' ? 'ru' : 'uz-Latn';
translateMarkup(document.body);
const num = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
const compact = new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 });
const time = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Tashkent' });
const money = (value, short = false) => value == null ? '—' : short ? compact.format(value / 100) : num.format(value / 100) + t(' so‘m');
const states = { in_stock: t('Sotuvda bor'), preorder: t('Oldindan buyurtma'), out_of_stock: t('Sotuvda yo‘q'), unknown: t('Mavjudligi noma’lum') };
const stockOrder = Object.keys(states);
const colors = { black: t('Qora'), white: t('Oq'), gray: t('Kulrang'), lightgray: t('Och kulrang'), olive: t('Zaytun'), blue: t('Ko‘k'),
  green: t('Yashil'), graphite: t('Grafit'), pink: t('Pushti'), silver: t('Kumush'), gold: t('Oltin'), purple: t('Binafsha'),
  'dark blue': t('To‘q ko‘k'), orange: t('To‘q sariq') };
const sourceStates = { checked: t('Sahifa tekshirildi'), limited: t('Sahifaga kirish cheklangan'),
  none: t('Mos taklif yo‘q'), recorded: t('Saqlangan kuzatuvlar'), feed: t('Mahalliy narx manbasi ulanmagan') };
const defaultQuery = 'Redmi A7 Pro 4/64 GB Mist Blue';
const params = new URLSearchParams(location.search);
const view = params.get('view');
const watchView = view === 'watchlist';
const directoryView = ['catalog', 'deals'].includes(view);
let result, queryRequest, historyRequest, selected, editing;
let sort = { key: 'price', direction: 1 };
let watchItems = [];
let watchBusy = false;
let watchVersion = 0;

function el(tag, content, className) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (Array.isArray(content)) element.append(...content.filter((value) => value != null));
  else if (content != null) element.textContent = content;
  return element;
}
const div = (className, ...content) => el('div', content, className);
function button(content, handler, className = 'button') {
  const control = el('button', content, className);
  control.type = 'button';
  control.addEventListener('click', handler);
  return control;
}
function link(url, content, className, external = false) {
  const item = el('a', content, className);
  const legacy = /^\/monitor\?mode=(observed|demo)#product\/([a-f0-9]{24})\/([a-f0-9]{24})$/.exec(url);
  if (legacy) url = '/?' + new URLSearchParams({ mode: legacy[1], view: 'product', id: legacy[2], offer: legacy[3] });
  item.href = url;
  if (external) { item.target = '_blank'; item.rel = 'noopener noreferrer'; }
  return item;
}
function date(value) {
  const item = el('time', time.format(new Date(value)));
  item.dateTime = value;
  return item;
}
function skeleton() {
  const box = div('panel loading', div('skeleton'), div('skeleton'), div('skeleton'));
  box.setAttribute('aria-hidden', 'true');
  return box;
}
function empty(title, body, action) {
  return div('panel empty', el('strong', title), el('p', body), action);
}
function photo(...urls) {
  const images = [...new Set(urls.filter(Boolean))].slice(0, 4);
  if (!images.length) return icon('box');
  const slot = el('span', [icon('box')], 'photo-slot');
  const img = el('img');
  img.alt = '';
  img.referrerPolicy = 'no-referrer';
  img.addEventListener('load', () => slot.replaceChildren(img), { once: true });
  let next = 0;
  img.addEventListener('error', () => { if (next < images.length) img.src = images[next++]; });
  img.src = images[next++];
  return slot;
}
async function data(url, options) {
  const response = await fetch(url, options);
  const payload = await response.json();
  if (!response.ok) throw new Error(t(payload.error || 'So‘rovni takrorlang.'));
  return payload;
}
function scrollTo(element) {
  element.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}

function status(offer, mobile = false) {
  const style = offer.stock === 'in_stock' ? ' available' : offer.stock === 'unknown' ? '' : ' unavailable';
  return el('span', states[offer.stock] ?? states.unknown, 'status' + style + (mobile ? ' mobile-stock' : ''));
}
function observation(offer) {
  return el('span', [offer.method === 'recorded' ? t('Saqlangan narx · ') : t('Tekshirildi · '), date(offer.observedAt)]);
}
function matchesFilter(offer) {
  const retailer = $('retailer').value;
  return (retailer === 'all' || offer.source === retailer) && ($('filter').value === 'all' || offer.stock === 'in_stock');
}
function ordered(offers) {
  return offers.slice().sort((a, b) => {
    const difference = sort.key === 'store' ? a.store.localeCompare(b.store, locale, { sensitivity: 'base' }) :
      sort.key === 'stock' ? stockOrder.indexOf(a.stock) - stockOrder.indexOf(b.stock) : a.price - b.price;
    return difference * sort.direction || a.store.localeCompare(b.store, locale);
  });
}
function specs(offers) {
  const fields = [
    [t('Model'), (o) => o.specs?.model?.toUpperCase()],
    [t('Ichki xotira'), (o) => o.specs?.storage && o.specs.storage + ' GB'],
    [t('Tezkor xotira'), (o) => o.specs?.ram && o.specs.ram + ' GB'],
    [t('Rang'), (o) => colors[o.specs?.color] ?? o.specs?.color],
    [t('Bozor versiyasi'), (o) => o.specs?.edition?.toUpperCase()],
    [t('Ekran'), (o) => o.specs?.screen && o.specs.screen + '″'],
    [t('Batareya'), (o) => o.specs?.battery && o.specs.battery + ' mAh'],
    ['SIM', (o) => o.specs?.sim],
    [t('Funksiyalar'), (o) => o.features?.length ? o.features.join(', ') : null],
  ];
  const rows = fields.filter(([, value]) => offers.some(value)).map(([label, value]) => {
    const heading = el('th', label);
    heading.scope = 'row';
    return el('tr', [heading, ...offers.map((offer) => el('td', value(offer) || t('Ko‘rsatilmagan')))]);
  });
  if (!rows.length) return null;
  const columns = [t('Xususiyat'), ...offers.map((offer) => offer.store)].map((label) => {
    const heading = el('th', label); heading.scope = 'col'; return heading;
  });
  const table = el('table', [el('thead', [el('tr', columns)]), el('tbody', rows)]);
  const viewport = div('table-viewport', table);
  viewport.tabIndex = 0;
  viewport.setAttribute('role', 'region');
  viewport.setAttribute('aria-label', t('Xususiyatlarni taqqoslash'));
  const source = offers.find((offer) => offer.specSource)?.specSource;
  return el('details', [el('summary', t('Xususiyatlar va funksiyalar')), viewport,
    source && link(source, t('Ishlab chiqaruvchi xususiyatlari'), 'manufacturer', true)], 'specs');
}
function column(key, title, group) {
  const heading = el('th');
  heading.scope = 'col';
  if (!key) { heading.textContent = title; return heading; }
  const active = sort.key === key;
  if (active) heading.setAttribute('aria-sort', sort.direction === 1 ? 'ascending' : 'descending');
  const control = button([title, icon(active ? (sort.direction === 1 ? 'up' : 'down') : 'sort')], () => {
    sort = { key, direction: active ? -sort.direction : 1 };
    drawResults();
    const list = group === 'recorded' ? $('recordings') : $('result-list');
    [...list.querySelectorAll('.column-sort')].find((item) => item.dataset.group === group && item.dataset.sort === key)?.focus();
  }, 'column-sort');
  control.dataset.group = group;
  control.dataset.sort = key;
  heading.append(control);
  return heading;
}
function offerRow(offer, best) {
  const control = button([storeMark(offer.store, offer.source), el('span', offer.store)], () => selectOffer(offer, true), 'store-button');
  control.firstElementChild.setAttribute('aria-hidden', 'true');
  control.setAttribute('aria-pressed', 'false');
  control.setAttribute('aria-controls', 'detail');
  control.dataset.offer = offer.offerId || offer.url;
  const details = el('small', [observation(offer)], 'offer-checked');
  const seller = offer.seller && offer.seller.toLowerCase() !== offer.store.toLowerCase() ? el('small', offer.seller, 'offer-checked') : null;
  const market = link(offer.url, [t('Do‘konga'), icon('arrow')], 'market-action', true);
  market.setAttribute('aria-label', offer.store + t(' do‘konida ochish'));
  const lowest = best === offer ? el('small', t('Eng arzon'), 'row-best') : null;
  const row = el('tr', [el('td', [control, seller, details]), el('td', [money(offer.price), lowest, status(offer, true)], 'price-cell'),
    el('td', [status(offer)]), el('td', [market])]);
  row.dataset.availability = offer.stock;
  return row;
}
function offerTable(offers, name, group) {
  const headers = [['store', t('Do‘kon')], ['price', t('Narx')], ['stock', t('Mavjudligi')], [null, t('Sahifa')]];
  const available = offers.filter((offer) => offer.stock === 'in_stock').sort((a, b) => a.price - b.price);
  const best = group !== 'recorded' && new Set(available.map((offer) => offer.source)).size > 1 ? available[0] : null;
  const table = el('table', [el('thead', [el('tr', headers.map(([key, label]) => column(key, label, group)))]),
    el('tbody', ordered(offers).map((offer) => offerRow(offer, best)))], 'offer-table');
  table.setAttribute('aria-label', name);
  const viewport = div('table-viewport', table);
  viewport.tabIndex = 0;
  viewport.setAttribute('role', 'region');
  viewport.setAttribute('aria-label', name);
  return viewport;
}
function offerCard(group, offers, index) {
  const missingCondition = group.specs?.model && !group.specs?.condition ? t('Mahsulot holati ko‘rsatilmagan') : null;
  const labels = [group.specs?.storage && group.specs.storage + t(' GB xotira'), group.specs?.ram && group.specs.ram + ' GB RAM',
    colors[group.specs?.color] ?? group.specs?.color, group.specs?.edition?.toUpperCase(), missingCondition].filter(Boolean);
  const available = offers.filter((offer) => offer.stock === 'in_stock');
  const pricesByStore = [...Map.groupBy(available, (offer) => offer.source).values()].map((list) => Math.min(...list.map((offer) => offer.price)));
  const best = available.reduce((lowest, offer) => !lowest || offer.price < lowest.price ? offer : lowest, null);
  const spread = pricesByStore.length > 1 ? Math.max(...pricesByStore) - Math.min(...pricesByStore) : 0;
  return el('article', [div('offer-heading', div('group-identity', div('group-thumb', photo(group.image)), div('', el('h3', group.title),
    labels.length && el('p', labels.join(' · '), 'variant-meta') || null)),
    best ? div('group-summary', el('span', t('Sotuvdagi eng arzon · ') + best.store, 'best-caption'),
      el('strong', money(best.price), 'group-price'), spread > 0 ? el('span', money(spread) + t(' narx farqi'), 'gap') : null) : null),
  offerTable(offers, group.title, String(index)), specs(offers)], 'panel offer-card');
}
function updateSelection() {
  for (const control of document.querySelectorAll('.store-button')) {
    const active = !!selected && control.dataset.offer === (selected.offerId || selected.url);
    control.setAttribute('aria-pressed', String(active));
    control.closest('tr').classList.toggle('selected', active);
  }
}
function showPicks(payload) {
  const node = $('offer-picks');
  const pick = payload.recommendations;
  const group = payload.groups.find((item) => item.id === pick?.groupId);
  const lowest = pick?.cheapest;
  const reliable = pick?.reliable;
  if (!lowest || !group) { node.hidden = true; node.replaceChildren(); return; }
  const same = reliable?.offer.id === lowest.id;
  const card = (offer, labels, days) => el('article', [
    div('pick-photo', photo(offer.image, group.image, ...group.offers.map((item) => item.image))),
    div('pick-body',
      div('pick-labels', ...labels.map((label) => el('span', label, 'pick-label'))),
      el('h2', offer.title),
      el('p', [storeMark(offer.store, offer.source), el('span', offer.seller && offer.seller !== offer.store ? offer.store + ' · ' + offer.seller : offer.store)], 'pick-store'),
      el('strong', money(offer.price), 'pick-price'),
      days ? el('p', days + t(' alohida kunda sotuvda qayd etilgan'), 'pick-evidence') : el('p', [observation(offer)], 'pick-evidence'),
      link(offer.url, [t('Do‘konga o‘tish'), icon('arrow')], 'button primary', true)),
  ], 'panel pick-card');
  const notes = [t('Bir xil variantdagi sotuvda bor takliflar solishtirildi.'),
    t('«Eng ishonchli» — sotuvchisi aniq va narxi eng ko‘p alohida kunda qayd etilgan taklif.'),
    reliable ? null : t('Ishonchlilik uchun kamida ikki kunlik dalil kerak.')].filter(Boolean);
  node.replaceChildren(div('pick-grid', card(lowest, same ? [t('Eng arzon narx'), t('Eng ishonchli')] : [t('Eng arzon narx')], same ? reliable.days : null),
    reliable && !same ? card(reliable.offer, [t('Eng ishonchli')], reliable.days) : null), el('p', notes.join(' '), 'pick-evidence'));
  node.hidden = false;
}
function drawResults(choose = false) {
  if (!result) return;
  const compatible = result.groups.map((group) => group.offers.filter(matchesFilter));
  const cards = result.groups.map((group, index) => compatible[index].length ? offerCard(group, compatible[index], index) : null).filter(Boolean);
  const fallback = result.groups.length ?
    empty(t('Filtrga mos taklif yo‘q'), t('Do‘kon yoki mavjudlik filtrini o‘zgartiring.')) :
    empty(t('Mos taklif topilmadi'), t('Model nomi yoki xotira hajmini qisqaroq yozib ko‘ring.'),
      button(t('Qidiruvga qaytish'), () => $('q').select()));
  $('result-list').replaceChildren(...(cards.length ? cards : [fallback]));
  const recorded = result.recorded.filter(matchesFilter);
  $('recordings').hidden = !recorded.length;
  $('recordings').replaceChildren(...(recorded.length ? [el('h3', t('Avval tekshirilgan takliflar'), 'recorded-title'),
    div('panel offer-card', offerTable(recorded, t('Avval tekshirilgan takliflar'), 'recorded'))] : []));
  if (choose) {
    const onscreen = [...compatible.flat(), ...recorded];
    if (!selected || !onscreen.includes(selected)) {
      const firstGroup = compatible.find((offers) => offers.length);
      const available = firstGroup?.filter((offer) => offer.stock === 'in_stock');
      void selectOffer(onscreen.find((offer) => offer.offerId && offer.offerId === result.pinned) ??
        available?.slice().sort((a, b) => a.price - b.price)[0] ?? firstGroup?.[0] ?? recorded[0]);
    }
  }
  updateSelection();
}

function applyWatch(payload) {
  const changed = JSON.stringify(watchItems) !== JSON.stringify(payload.items);
  watchItems = payload.items;
  $('watch-count').textContent = watchItems.length || '';
  updateWatchControls();
  if (watchView && (changed || !$('watch-content').querySelector('.watch-table, .empty'))) drawWatch();
}
async function changeWatch(action, detail = {}) {
  watchVersion++;
  return data('/api/watchlist', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, ...detail }) });
}
function watchItem(offer) { return watchItems.find((item) => item.offerId === offer?.offerId); }
function updateWatchControls() {
  const save = $('save-offer');
  const target = $('set-target');
  if (!save || !selected) return;
  const item = watchItem(selected);
  save.setAttribute('aria-pressed', String(!!item));
  save.disabled = watchBusy;
  target.disabled = watchBusy;
  target.replaceChildren(icon('bell'), item?.target == null ? t('Maqsad narxi') : t('Maqsadni tahrirlash'));
}
async function toggleOffer(offer) {
  if (watchBusy) return;
  const item = watchItem(offer);
  watchBusy = true;
  updateWatchControls();
  try {
    applyWatch(await changeWatch(item ? 'remove' : 'save', { offerId: offer.offerId }));
    $('detail-status')?.replaceChildren(item ? t('Kuzatuvdan olib tashlandi.') : t('Kuzatuvga qo‘shildi.'));
  } catch (error) {
    $('detail-status')?.replaceChildren(error.message);
  } finally {
    watchBusy = false;
    updateWatchControls();
    if (selected === offer) $('save-offer')?.focus();
  }
}

async function selectOffer(offer, explicit = false) {
  historyRequest?.abort();
  selected = offer;
  updateSelection();
  $('detail').hidden = !offer;
  if (!offer) { $('detail').replaceChildren(); return; }
  const group = result?.groups.find((item) => item.offers.includes(offer));
  const peers = group?.offers.filter((item) => item.offerId).slice(0, 12) ?? [];
  const cross = peers.length >= 2;
  const open = link(offer.url, [t('Do‘konga'), icon('arrow')], 'button', true);
  const header = el('header', [el('h2', cross ? t('Do‘konlar narx tarixi') : t('Narx tarixi')), open]);
  const graph = div('detail-graph');
  const historyToggle = el('details', [el('summary', t('Narx tarixini ko‘rish')), graph], 'buyer-history');
  historyToggle.open = explicit;
  const note = el('p', null, 'detail-note');
  note.id = 'detail-status';
  note.setAttribute('role', 'status');
  const body = div('detail-body', div('offer-identity', div('offer-thumb', photo(offer.image)),
    div('', el('h3', offer.title), el('p', [storeMark(offer.store, offer.source), ' ', offer.store], 'offer-source'))),
  el('strong', money(offer.price), 'detail-price'), el('p', [observation(offer)], 'detail-note'), historyToggle, note);
  const actions = div('detail-actions');
  if (offer.offerId) {
    const save = button([icon('bookmark'), t('Kuzatish')], () => void toggleOffer(offer));
    save.id = 'save-offer';
    const target = button([icon('bell'), t('Maqsad narxi')], () => openAlert(offer));
    target.id = 'set-target';
    actions.append(save, target);
  }
  if (offer.url) actions.append(link('/?' + new URLSearchParams({ view: 'discount', mode: 'observed', q: offer.url }),
    t('Chegirmani tekshirish'), 'button'));
  if (offer.history) actions.append(link(offer.history, t('Dalillar'), 'button'));
  $('detail').replaceChildren(header, body, ...(actions.childElementCount ? [actions] : []));
  updateWatchControls();
  if (explicit && matchMedia('(max-width: 660px)').matches) scrollTo($('detail'));
  if (!offer.offerId) {
    graph.append(el('p', t('Ushbu taklif uchun narx tarixi hali saqlanmagan.'), 'chart-empty'));
    return;
  }
  graph.append(skeleton());
  const request = new AbortController();
  historyRequest = request;
  try {
    const endpoint = cross ? '/api/shop/history?' + new URLSearchParams(peers.map((item) => ['offer', item.offerId])) :
      '/api/offers/' + offer.offerId + '?mode=observed';
    const payload = await data(endpoint, { signal: request.signal });
    if (selected === offer && !request.signal.aborted) {
      const initial = payload.intraday?.length ? '1D' : '1M';
      const asOf = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tashkent', dateStyle: 'short' }).format(new Date(result?.checkedAt ?? offer.observedAt));
      graph.replaceChildren(cross ? storeHistory(payload.series, money, null, { days: true, asOf: asOf + 'T00:00:00+05:00' }) :
        priceHistory(payload, money, { uz: true, width: 450, initial }));
    }
  } catch (error) {
    if (!request.signal.aborted) graph.replaceChildren(el('p', t('Narx tarixini yuklab bo‘lmadi.'), 'chart-empty'),
      button(t('Takrorlash'), () => void selectOffer(offer)));
  }
}

function watchRow(item) {
  const info = link('/shop?q=' + encodeURIComponent(item.title), item.title, 'watch-title');
  const state = item.reached ? el('span', [icon('check'), t(' Maqsadga yetdi')], 'target-reached') :
    el('span', item.fresh ? states[item.stock] : t('Yangilash kerak'), 'status');
  const columns = [t('Taklif'), t('Joriy narx'), t('Maqsad narxi'), t('Holat'), t('Amallar')];
  const row = el('tr', [el('td', [info, el('small', item.store)]),
    el('td', [el('strong', money(item.price)), el('small', [date(item.observedAt)])]),
    el('td', [el('span', money(item.target), 'price-cell')]), el('td', [state]),
    el('td', [div('watch-actions', link(item.history, t('Tarix'), 'button'),
      button([icon('bell'), t('Maqsad')], () => openAlert(item)),
      button([icon('close')], async (event) => {
        if (watchBusy) return;
        watchBusy = true;
        $('refresh-watch').disabled = true;
        event.currentTarget.disabled = true;
        try { applyWatch(await changeWatch('remove', { offerId: item.offerId })); $('watch-note').textContent = t('Taklif olib tashlandi.'); }
        catch (error) { $('watch-note').textContent = error.message; drawWatch(); }
        finally { watchBusy = false; $('refresh-watch').disabled = false; $('refresh-watch').focus(); }
      }, 'icon-button remove-watch'))])]);
  row.setAttribute('role', 'row');
  for (const [index, cell] of [...row.cells].entries()) {
    cell.setAttribute('role', 'cell');
    if (index > 0 && index < 4) {
      const label = el('span', columns[index], 'mobile-label');
      label.setAttribute('aria-hidden', 'true');
      cell.prepend(label);
    }
  }
  return row;
}
function drawWatch() {
  $('refresh-watch').disabled = watchBusy;
  if (!watchItems.length) {
    $('watch-content').replaceChildren(empty(t('Hali taklif saqlanmagan'), t('Qidiruvda do‘konni tanlang va «Kuzatish» tugmasini bosing.'),
      link('/shop', t('Mahsulot qidirish'), 'button primary')));
    return;
  }
  const headings = [t('Taklif'), t('Joriy narx'), t('Maqsad narxi'), t('Holat'), t('Amallar')].map((label) => {
    const heading = el('th', label); heading.scope = 'col'; return heading;
  });
  const rows = watchItems.map(watchRow);
  rows.forEach((row, index) => row.querySelector('.remove-watch').setAttribute('aria-label', watchItems[index].store + t(' taklifini o‘chirish')));
  const table = el('table', [el('thead', [el('tr', headings)]), el('tbody', rows)]);
  table.setAttribute('role', 'table');
  table.tBodies[0].setAttribute('role', 'rowgroup');
  const viewport = div('panel watch-table', table);
  viewport.tabIndex = 0;
  viewport.setAttribute('role', 'region');
  viewport.setAttribute('aria-label', t('Saqlangan takliflar'));
  $('watch-content').replaceChildren(viewport);
}
function openAlert(offer) {
  if (watchBusy) return;
  const item = watchItem(offer);
  editing = offer;
  $('alert-offer').textContent = offer.store + ' · ' + offer.title;
  $('target-price').value = item?.target == null ? '' : String(item.target / 100);
  $('remove-target').hidden = item?.target == null;
  $('alert-error').textContent = '';
  $('alert-dialog').showModal();
  $('target-price').focus();
}
async function commitTarget(target) {
  if (!editing || watchBusy) return;
  watchBusy = true;
  for (const id of ['save-alert', 'remove-target', 'cancel-alert', 'close-alert']) $(id).disabled = true;
  try {
    applyWatch(await changeWatch('save', { offerId: editing.offerId, target }));
    $('alert-dialog').close();
    const message = target == null ? t('Maqsad narxi o‘chirildi.') : t('Maqsad narxi saqlandi.');
    (watchView ? $('watch-note') : $('detail-status')).textContent = message;
    if (watchView) $('refresh-watch').focus();
  } catch (error) { $('alert-error').textContent = error.message; }
  finally {
    watchBusy = false;
    if (watchView) $('refresh-watch').disabled = false;
    updateWatchControls();
    for (const id of ['save-alert', 'remove-target', 'cancel-alert', 'close-alert']) $(id).disabled = false;
    if (!$('alert-dialog').open && !watchView) $('set-target')?.focus();
  }
}
async function loadWatch() {
  if (watchView) $('watch-content').replaceChildren(skeleton());
  const version = watchVersion;
  try {
    const payload = await data('/api/watchlist');
    if (version === watchVersion) applyWatch(payload);
  }
  catch (error) {
    if (watchView) $('watch-content').replaceChildren(empty(t('Kuzatuv yuklanmadi'), error.message,
      button(t('Takrorlash'), () => void loadWatch())));
  }
}

async function search(raw, jump) {
  const q = raw.trim().slice(0, /^https?:\/\//i.test(raw.trim()) ? 500 : 80);
  if (q.length < 2) return;
  queryRequest?.abort();
  const request = new AbortController();
  queryRequest = request;
  const url = new URL(location.href);
  url.searchParams.set('q', q);
  history.replaceState(null, '', url);
  result = null;
  void selectOffer(null);
  $('offer-picks').hidden = true;
  $('offer-picks').replaceChildren();
  $('search-view').classList.add('search-has-query');
  $('q').value = q;
  $('result-title').textContent = /^https?:\/\//i.test(q) ? t('Mahsulot takliflari') : '«' + q + t('» natijalari');
  $('tools').hidden = true;
  $('variants').hidden = true;
  $('related-catalog').hidden = true;
  $('all-matches').hidden = /^https?:\/\//i.test(q);
  if (!$('all-matches').hidden) $('all-matches').href = browseLink({ view: 'catalog', term: q });
  $('recordings').hidden = true;
  $('result-list').setAttribute('aria-busy', 'true');
  $('result-note').textContent = '«' + q + t('» uchun do‘kon sahifalari tekshirilmoqda…');
  $('result-list').replaceChildren(skeleton());
  $('source-list').replaceChildren();
  try {
    const payload = await data('/api/shop/search?' + new URLSearchParams({ q }), { signal: request.signal });
    if (request.signal.aborted) return;
    result = payload;
    const pinned = result.groups.flatMap((group) => group.offers).find((offer) => offer.offerId === result.pinned);
    if (pinned) $('result-title').textContent = t('Mahsulot takliflari');
    if (result.related?.category) {
      const fields = { view: 'catalog', category: result.related.category };
      if (result.related.brand) fields.brand = result.related.brand;
      $('related-catalog').href = '/shop?' + new URLSearchParams(fields);
      $('related-catalog').hidden = false;
    }
    $('tools').hidden = !(result.groups.length || result.recorded.length);
    const stores = new Map([...result.groups.flatMap((group) => group.offers), ...result.recorded].map((offer) => [offer.source, offer.store]));
    $('retailer').replaceChildren(...[['all', t('Barcha do‘konlar')], ...[...stores].sort((a, b) => a[1].localeCompare(b[1]))].map(([value, label]) => {
      const option = el('option', label);
      option.value = value;
      return option;
    }));
    $('filter').value = 'all';
    const family = (result.family ?? []).filter((title) => title.toLowerCase() !== q.toLowerCase());
    if (family.length) {
      $('variants').hidden = false;
      $('variants').replaceChildren(el('strong', t('Variantlar')), ...family.map((title) => {
        const label = title.match(/(\d+\/\d+\s*GB|\d+\s*GB)(.*)$/i);
        return button(label ? label[1] + (label[2].trim() ? ' · ' + label[2].trim() : '') : title,
          () => void search(title, true), 'button');
      }));
    }
    const checked = result.sources.filter((source) => source.status === 'checked').length;
    $('result-note').textContent = result.groups.length + t(' variant · ') + checked + t(' do‘konda narx tekshirildi');
    $('source-list').replaceChildren(...result.sources.map((source) =>
      el('span', [storeMark(source.name, source.id), source.name + ' · ' + sourceStates[source.status] + (source.found ? ' · ' + source.found : '')], 'source-note')));
    showPicks(result);
    drawResults(true);
    if (jump && matchMedia('(max-width: 660px)').matches) scrollTo($('results'));
  } catch (error) {
    if (request.signal.aborted) return;
    $('result-note').textContent = t('Qidiruvni yakunlab bo‘lmadi.');
    $('result-list').replaceChildren(empty(t('Narxlarni tekshirib bo‘lmadi'), error.message, button(t('Takrorlash'), () => void search(q))));
  } finally {
    if (!request.signal.aborted) $('result-list').removeAttribute('aria-busy');
  }
}

const directoryLabels = {
  catalog: [t('Mahsulot katalogi'), t('Toifa, brend yoki do‘konni tanlang. Taklifni ochib joriy narxni tekshiring.')],
  deals: [t('Narxi tushganlar'), t('Oxirgi 24 soatdagi naqd narx shu taklifning 90 kun ichida kuzatilgan eng past narxidan arzon. Kamida uch kunlik tarix kerak.')],
};
const categoryIcons = { phones: 'phone', audio: 'headphones', computers: 'laptop' };
const directoryFilters = ['term', 'category', 'brand', 'source', 'sort', 'min', 'max'];

function browseLink(fields) { return '/shop?' + new URLSearchParams(fields); }

function directoryGallery(item, href, position) {
  const placeholder = div('catalog-photo-empty', icon(categoryIcons[item.category] ?? 'box'));
  const image = el('img');
  image.loading = position < 4 ? 'eager' : 'lazy';
  image.decoding = 'async';
  image.referrerPolicy = 'no-referrer';
  image.hidden = true;
  const imageLink = link(href, [placeholder, image], 'catalog-photo-link');
  imageLink.tabIndex = -1;
  const gallery = div('catalog-photo', imageLink);
  let galleryUrls = [], selected = 0;
  const count = el('span', null, 'catalog-photo-count');
  count.setAttribute('aria-live', 'polite');
  const previous = button([icon('arrow')], () => show(selected - 1), 'photo-arrow previous');
  previous.setAttribute('aria-label', t('Oldingi mahsulot rasmi'));
  const next = button([icon('arrow')], () => show(selected + 1), 'photo-arrow next');
  next.setAttribute('aria-label', t('Keyingi mahsulot rasmi'));
  const controls = div('catalog-photo-controls', previous, count, next);
  controls.hidden = true;
  gallery.append(controls);
  image.addEventListener('load', () => { delete image.dataset.loading; placeholder.hidden = true; });
  image.addEventListener('error', () => { image.hidden = true; placeholder.hidden = false; });

  function show(index) {
    selected = (index + galleryUrls.length) % galleryUrls.length;
    image.alt = item.title;
    image.hidden = false;
    image.dataset.loading = '';
    placeholder.hidden = false;
    image.src = galleryUrls[selected];
    count.textContent = (selected + 1) + ' / ' + galleryUrls.length;
  }

  return { gallery, update() {
    imageLink.setAttribute('aria-label', item.title);
    image.alt = item.title;
    const images = item.images ?? [];
    if (images.join('\n') === galleryUrls.join('\n')) return;
    galleryUrls = images;
    controls.hidden = images.length <= 1;
    if (images.length) show(0);
    else { image.removeAttribute('src'); image.hidden = true; placeholder.hidden = false; }
  } };
}

function catalogIdentity(item) {
  const title = item.title.replace(/^(?:noutbuk\w*|smartfon\w*|ноутбук|смартфон)\s+/iu, '');
  if (item.category !== 'computers') return [title, ''];
  const boundary = title.search(/\s+(?=(?:intel\b|amd\b|core\s|ryzen\s|i[3579][ -]\d|\d{1,2}\s*gb\b))/iu);
  if (boundary < 0) return [title, ''];
  const model = title.slice(0, boundary).replace(/[\s/·]+$/u, '');
  return [model, title.slice(boundary).trim()];
}

function directoryItem(item, categories, brands, position) {
  const href = browseLink({ q: item.url });
  const { gallery, update: updateGallery } = directoryGallery(item, href, position);
  const title = link(href, item.title, 'catalog-product-title');
  const brand = el('p', null, 'catalog-brand');
  const config = el('p', null, 'catalog-config');
  const quote = div('directory-quote');
  const source = el('p', null, 'catalog-seller');
  const saving = item.drop ? el('p', '−' + money(item.drop.savings) + ' · ' + item.drop.days + t(' kun kuzatilgan'), 'directory-saving') : null;
  const previous = item.drop ? el('p', t('Oldingi eng past narx ') + money(item.drop.previousLow), 'directory-meta') : null;
  const card = el('article', [gallery, div('catalog-card-body', brand, el('h2', [title]), config, quote, saving, previous,
    source, div('directory-actions', link(href, [t('Narxni tekshirish'), icon('arrow')], 'button'),
      link(item.url, t('Do‘konga'), 'directory-external', true)))], 'panel directory-card catalog-card');
  function update(patch) {
    Object.assign(item, patch);
    const [model, specs] = catalogIdentity(item);
    title.textContent = model;
    title.title = item.title;
    config.textContent = specs;
    config.hidden = !specs;
    brand.textContent = brands.get(item.brand) ?? categories.get(item.category) ?? '';
    updateGallery();
    const offer = item.quote;
    quote.replaceChildren(...(offer ? [el('strong', money(offer.price)), status(offer),
      el('small', [t('Tekshirildi · '), date(offer.observedAt)], 'directory-meta')] :
      [el('p', item.unavailable ? t('Narx hozircha mavjud emas') : t('Narx tekshirilmoqda…'), 'catalog-quote-empty')]));
    source.replaceChildren(storeMark(item.store, item.source),
      offer?.seller && offer.seller.toLowerCase() !== item.store.toLowerCase() ? item.store + ' · ' + offer.seller : item.store);
  }
  update({});
  return { card, item, update };
}

function refreshCatalogCards(cards) {
  const queue = [];
  let running = false;
  async function drain() {
    if (running) return;
    running = true;
    while (queue.length) {
      const batch = queue.splice(0, 4);
      try {
        const response = await data('/api/shop/previews?' + new URLSearchParams(batch.map(({ item }) => ['url', item.url])));
        const byUrl = new Map(response.items.map((item) => [item.url, item]));
        for (const { item, update } of batch) update(byUrl.get(item.url) ?? { unavailable: true });
      } catch { for (const { update } of batch) update({ unavailable: true }); }
    }
    running = false;
  }
  const lookup = new Map(cards.map((entry) => [entry.card, entry]));
  const observer = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue;
      observer.unobserve(target);
      queue.push(lookup.get(target));
    }
    void drain();
  }, { rootMargin: '180px' });
  const fresh = Date.now() - 5 * 60_000;
  for (const entry of cards) if (!entry.item.images?.length || !(Date.parse(entry.item.quote?.observedAt) > fresh)) observer.observe(entry.card);
}

function filterOptions(id, first, items) {
  const select = $('directory-' + id);
  select.replaceChildren(...[['', first], ...items.map((item) => [item.id, t(item.label)])].map(([value, label]) => {
    const option = el('option', label);
    option.value = value;
    return option;
  }));
  select.value = params.get(id) ?? '';
  if (select.selectedIndex < 0) select.selectedIndex = 0;
}

async function loadDirectory() {
  const [title, description] = directoryLabels[view];
  $('directory-title').textContent = title;
  $('directory-description').textContent = description;
  $('breadcrumb').textContent = title;
  document.title = 'BozorAI · ' + title;
  document.querySelector('[data-directory="' + view + '"]').setAttribute('aria-current', 'page');
  $('directory-status').textContent = t('Katalog yuklanmoqda…');
  $('directory-results').replaceChildren(skeleton());
  try {
    const payload = await data('/api/shop/catalog?' + params);
    const labelByCategory = new Map(payload.categories.map(({ id, label }) => [id, t(label)]));
    const brandLabels = new Map(payload.brands.map(({ id, label }) => [id, label]));
    const activeCategory = labelByCategory.get(params.get('category'));
    if (params.get('term') || activeCategory) {
      $('directory-kicker').hidden = false;
      $('directory-kicker').textContent = view === 'deals' ? title : activeCategory && params.get('term') ? activeCategory : t('Mahsulot katalogi');
      $('directory-title').textContent = params.get('term') ? '«' + params.get('term') + '»' : activeCategory;
      $('directory-description').textContent = view === 'deals' ? description : '';
    }
    if (view === 'catalog' && !params.get('term')) {
      const currentCategory = params.get('category') ?? '';
      const categories = [{ id: '', label: t('Barchasi') }, ...payload.categories.filter((item) => item.count)];
      $('directory-categories').replaceChildren(...categories.map((item) => {
        const next = new URLSearchParams(params);
        next.delete('page');
        if (item.id) next.set('category', item.id); else next.delete('category');
        const itemLink = link(browseLink(next), t(item.label), 'button');
        if (currentCategory === item.id) itemLink.setAttribute('aria-current', 'page');
        return itemLink;
      }));
      $('directory-categories').hidden = false;
    }
    $('directory-status').textContent = num.format(payload.total) + (view === 'deals' ? t(' ta tasdiqlangan arzonlashuv') : t(' ta taklif')) +
      (params.get('min') || params.get('max') ? t(' · Narxi tekshirilgan') : '');
    $('directory-term').value = params.get('term') ?? '';
    filterOptions('category', t('Barcha toifalar'), payload.categories.filter((item) => item.count));
    filterOptions('brand', t('Barcha brendlar'), payload.brands);
    filterOptions('source', t('Barcha do‘konlar'), payload.stores);
    for (const name of ['min', 'max', 'sort']) $('directory-' + name).value = params.get(name) ?? '';
    $('directory-form').hidden = false;
    const reset = $('reset-directory');
    reset.href = browseLink({ view });
    reset.hidden = !directoryFilters.some((name) => params.get(name));
    const products = payload.items.map((item, index) => directoryItem(item, labelByCategory, brandLabels, index));
    const cards = products.map((item) => item.card);
    const store = payload.stores.find((s) => s.id === params.get('source'));
    const emptyState = store?.count === 0 && view === 'catalog' ? empty(store.label,
      t('Bu do‘kon uchun katalogda hali taklif yo‘q.'), link('/shop?view=catalog', t('Barcha takliflar'), 'button')) : view === 'deals' ? empty(t('Tasdiqlangan arzonlashuv topilmadi'), t('Taklif tarixida yetarli ma’lumot yig‘ilgach, narx tushgan bo‘lsa shu yerda ko‘rinadi.'),
      link('/shop?view=catalog', t('Katalogni ochish'), 'button')) : empty(t('Mos taklif topilmadi'), t('Boshqa nom kiriting yoki filtrlarni tozalang.'),
      link('/shop?view=catalog', t('Barcha takliflar'), 'button'));
    $('directory-results').replaceChildren(cards.length ? div('directory-grid', ...cards) : emptyState);
    if (products.length) refreshCatalogCards(products);
    if (payload.maxPage > 1) {
      const pageLink = (page, label) => {
        const next = new URLSearchParams(params);
        next.set('page', page);
        return link(browseLink(next), label, 'button');
      };
      const first = payload.page > 1 ? pageLink(payload.page - 1, t('Oldingi')) : null;
      const next = payload.page < payload.maxPage ? pageLink(payload.page + 1, t('Keyingi')) : null;
      const text = el('span', num.format(payload.page) + ' / ' + num.format(payload.maxPage));
      $('directory-pages').replaceChildren(...[first, text, next].filter(Boolean));
      $('directory-pages').hidden = false;
    }
  } catch (error) {
    $('directory-status').textContent = t('Katalogni yuklab bo‘lmadi.');
    $('directory-results').replaceChildren(empty(t('Katalog yuklanmadi'), error.message, button(t('Takrorlash'), () => void loadDirectory())));
  }
}

for (const item of document.querySelectorAll('[data-icon]')) item.append(icon(item.dataset.icon));
setupPreferences();
if (lang === 'ru') document.title = 'BozorAI · Поиск цен';
$('search-view').hidden = watchView || directoryView;
$('watch-view').hidden = !watchView;
$('directory-view').hidden = !directoryView;
setupNavigation({ active: watchView || directoryView ? view : 'search' });
if (watchView) {
  $('breadcrumb').textContent = t('Kuzatuv');
  document.title = t('BozorAI · Kuzatuv');
}
$('search-form').addEventListener('submit', (event) => { event.preventDefault(); void search($('q').value, true); });
for (const control of document.querySelectorAll('[data-example]')) {
  control.addEventListener('click', () => void search(control.dataset.example, true));
}
$('filter').addEventListener('change', () => drawResults(true));
$('retailer').addEventListener('change', () => drawResults(true));
$('directory-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const min = $('directory-min'), max = $('directory-max');
  if (min.value && max.value && Number(min.value) > Number(max.value)) {
    max.setCustomValidity(t('Eng yuqori narx eng past narxdan kam bo‘lmasligi kerak.'));
    max.reportValidity();
    return;
  }
  const next = new URLSearchParams({ view });
  for (const [key, value] of new FormData(event.target)) { if (value.trim()) next.set(key, value.trim()); }
  location.assign(browseLink(next));
});
for (const id of ['directory-min', 'directory-max']) $(id).addEventListener('input', () => $('directory-max').setCustomValidity(''));
$('alert-form').addEventListener('submit', (event) => {
  event.preventDefault();
  void commitTarget($('target-price').valueAsNumber * 100);
});
$('remove-target').addEventListener('click', () => void commitTarget(null));
$('alert-dialog').addEventListener('cancel', (event) => { if (watchBusy) event.preventDefault(); });
for (const id of ['cancel-alert', 'close-alert']) $(id).addEventListener('click', () => $('alert-dialog').close());
$('refresh-watch').addEventListener('click', async () => {
  if (watchBusy) return;
  watchBusy = true;
  $('refresh-watch').disabled = true;
  $('watch-note').textContent = t('Narxlar tekshirilmoqda…');
  try {
    const payload = await changeWatch('refresh');
    applyWatch(payload);
    $('watch-note').textContent = payload.checked + t(' ta taklif tekshirildi.') +
      (payload.skipped ? ' ' + payload.skipped + t(' ta taklifni yangilab bo‘lmadi.') : '');
  } catch (error) { $('watch-note').textContent = error.message; }
  finally { watchBusy = false; $('refresh-watch').disabled = false; }
});
void loadWatch();
if (directoryView) void loadDirectory();
else if (!watchView) void search(params.get('q') || defaultQuery);
if (watchView) setInterval(async () => {
  if (document.hidden || watchBusy || $('alert-dialog').open || $('watch-content').contains(document.activeElement)) return;
  const version = watchVersion;
  try {
    const payload = await data('/api/watchlist');
    if (version === watchVersion && !$('watch-content').contains(document.activeElement) && !$('alert-dialog').open) applyWatch(payload);
  } catch { /* The current observation remains visible with its timestamp. */ }
}, 60_000);
