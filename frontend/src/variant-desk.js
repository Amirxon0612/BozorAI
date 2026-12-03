import { monitoredProducts, saveMonitored } from './tracked-list.js';
import { icon } from './icons.js';
import { storeMark } from './store-mark.js';
import { storeHistory } from './store-history.js';
import { t } from './language.js';

export function variantDesk({ compare, mode, el, div, head, panel, table, control, money, time, read, post }) {
  const root = div('variant-desk');
  const notice = el('p', '', 'bits'); notice.setAttribute('role', 'status');
  const chooser = el('section', [], 'panel variant-picker');
  const input = Object.assign(el('input'), { type: 'search', required: true, minLength: 2, maxLength: 500,
    placeholder: t('Model yoki havola'), id: 'variant-query' });
  const submit = Object.assign(el('button', [icon('search'), 'Qidirish'], 'button primary'), { type: 'submit' });
  const form = el('form', [Object.assign(el('label', 'Mahsulot nomi yoki do‘kon havolasi'), { htmlFor: input.id }),
    div('variant-search', input, submit)], 'variant-search-form');
  form.setAttribute('role', 'search');
  const choices = div('variant-choices');
  const results = div('variant-results');
  const actions = div('variant-actions');
  chooser.append(form, notice, choices, actions);
  const storageKey = 'bozorai:monitored:' + mode;
  let lastSnapshot;
  const saved = () => monitoredProducts(mode);
  const picked = new Set();
  let matches = [], searchVersion = 0, detailVersion = 0;
  function photo(item) {
    const fallback = () => icon('box');
    const slot = div('variant-photo', fallback());
    if (item.image) {
      const image = Object.assign(el('img'), { src: item.image, alt: '', loading: 'lazy', referrerPolicy: 'no-referrer' });
      image.addEventListener('error', () => slot.replaceChildren(fallback()), { once: true });
      slot.replaceChildren(image);
    }
    return slot;
  }
  const featureLabels = { brand: 'Brend', model: 'Model', storage: 'Ichki xotira', ram: 'Tezkor xotira', color: 'Rang',
    network: 'Tarmoq', sim: 'SIM', screen: 'Ekran', battery: 'Batareya', size: 'O‘lcham', pack: 'Miqdor', condition: 'Holat',
    itemCode: 'Model kodi', gtin: 'GTIN', edition: 'Bozor versiyasi', type: 'Turi', bundle: 'To‘plam' };
  const attributeValues = { black: 'Qora', white: 'Oq', gray: 'Kulrang', lightgray: 'Och kulrang', blue: 'Ko‘k',
    navy: 'To‘q ko‘k', 'dark blue': 'To‘q ko‘k', violet: 'Binafsha', green: 'Yashil', olive: 'Zaytun', pink: 'Pushti',
    silver: 'Kumush', new: 'Yangi', used: 'Ishlatilgan', device: 'Qurilma', accessory: 'Aksessuar' };
  function feature(item, key) {
    const value = item.attrs[key];
    if (!value) return t('Tasdiqlanmagan');
    if (['storage', 'ram'].includes(key)) return value + ' GB';
    return t(attributeValues[value] ?? String(value));
  }
  const shortSpecs = (item) => ['ram', 'storage', 'color', 'network', 'sim', 'size'].filter((k) => item.attrs[k])
    .map((k) => feature(item, k) + (k === 'ram' ? ' RAM' : '')).join(' · ');
  const openSearch = () => { chooser.hidden = false; input.focus(); };
  const add = () => control('Mahsulot qo‘shish', openSearch, 'search');
  function updateSaved(id, remove) {
    try { saveMonitored(mode, id, remove); }
    catch { chooser.hidden = false; notice.textContent = t('Ro‘yxatni saqlab bo‘lmadi.'); return; }
    chooser.hidden = true;
    void showTracked();
  }
  const count = el('span', '', 'bits'); count.setAttribute('role', 'status');
  const start = control('Solishtirish', () => void showComparison(), 'compare');
  start.classList.add('primary');
  if (compare) actions.append(count, start);
  function selection() {
    start.disabled = picked.size < 2;
    count.textContent = t('Tanlangan variantlar') + ' · ' + picked.size + ' / 4';
    for (const box of choices.querySelectorAll('input')) {
      box.checked = picked.has(box.value);
      box.disabled = !box.checked && picked.size >= 4;
    }
  }
  function renderChoices() {
    choices.replaceChildren(...matches.map((item) => {
      const body = div('variant-identity', el('strong', item.title), el('small', shortSpecs(item)),
        item.price != null ? el('span', money(item.price)) : null, el('small', item.storeNames.join(' · ')));
      if (!compare) {
        const button = control(saved().includes(item.id) ? 'Kuzatuvda' : 'Kuzatuvga qo‘shish', () => updateSaved(item.id, false));
        button.disabled = saved().includes(item.id);
        return el('article', [photo(item), body, button], 'variant-option');
      }
      const box = Object.assign(el('input'), { type: 'checkbox', value: item.id });
      box.addEventListener('change', () => {
        if (box.checked) picked.add(item.id); else picked.delete(item.id);
        detailVersion++; results.replaceChildren(); selection();
      });
      return el('label', [photo(item), body, box], 'variant-option');
    }));
    selection();
  }
  async function search() {
    const version = ++searchVersion;
    detailVersion++;
    picked.clear(); matches = []; renderChoices();
    if (compare) results.replaceChildren();
    notice.textContent = t('Qidirilmoqda…');
    const q = input.value.trim();
    try {
      const response = await read('/api/variants?' + new URLSearchParams({ mode, q, family: compare ? '1' : '0' }));
      if (version !== searchVersion) return;
      matches = response.items; renderChoices();
      notice.textContent = t(!matches.length ? 'Mos taklif topilmadi.' :
        compare && matches.length < 2 ? 'Faqat bitta variant topildi. Boshqa modelni qidiring.' :
        compare ? 'Solishtirish uchun 2–4 ta variant tanlang.' : 'Kuzatiladigan variantni tanlang.');
    } catch (error) { if (version === searchVersion) notice.textContent = t(error.message); }
  }
  form.addEventListener('submit', (event) => { event.preventDefault(); void search(); });
  async function fetchDetails(ids) {
    const args = new URLSearchParams({ mode });
    ids.forEach((id) => args.append('id', id));
    return read('/api/variants/details?' + args);
  }
  function sellerTable(item) {
    return table('Sotuvchilardagi narxlar', ['Do‘kon', 'Sotuvchi', 'Naqd narx', 'Oxirgi tekshiruv'], item.offers.map((offer) => {
      const name = offer.url ? Object.assign(el('a', offer.store), { href: offer.url, target: '_blank', rel: 'noopener noreferrer' }) : offer.store;
      const note = offer.failed ? 'Yangilanmadi' : offer.stale ? 'Eskirgan' : '';
      return { values: [div('comparison-store', storeMark(offer.store), name), offer.seller, div('', money(offer.price),
        offer.price === null ? el('small', 'Naqd narx tasdiqlanmagan', 'bits') : null),
        div('', time(offer.lastCheck), note && el('small', [note, ' · ', time(offer.observedAt)], 'bits'),
          mode === 'observed' && !offer.supported ? el('small', 'Avtomatik manba ulanmagan', 'bits') : null)] };
    }));
  }
  function trackCard(item) {
    const total = item.series.reduce((n, s) => n + s.count, 0);
    const last = item.series.flatMap((s) => s.intraday).sort((a, b) => b.observedAt.localeCompare(a.observedAt))[0];
    const summary = div('tracked-heading', photo(item), div('', el('h2', item.title), el('p', shortSpecs(item), 'bits')),
      control('Olib tashlash', () => updateSaved(item.id, true), 'close'));
    const graph = total > 1 ? storeHistory(item.series, money, null, { initial: new Set(item.series.flatMap((s) => s.daily.map((p) => p.day))).size <= 1 ? 'intraday' : 'daily' }) :
      el('p', last ? [t('Bitta kuzatuv'), ' · ', money(last.price), ' · ', time(last.observedAt)] : 'Narx tarixi hali mavjud emas.', 'bits');
    return el('article', [summary, sellerTable(item), el('h3', 'Narx tarixi'), graph], 'panel tracked-card');
  }
  const cadence = el('p', '', 'monitor-cadence');
  const schedule = el('p', '', 'bits');
  async function showTracked(background = false) {
    const version = ++detailVersion;
    const ids = saved();
    try {
      const items = [];
      let info;
      for (let i = 0; i < Math.max(1, ids.length); i += 32) {
        const group = await fetchDetails(ids.slice(i, i + 32));
        info = group.schedule; items.push(...group.items);
      }
      if (version !== detailVersion) return;
      cadence.textContent = t(info.enabled ? 'Narxlar har soatda avtomatik tekshiriladi va yangilanadi.' :
        mode === 'demo' ? 'Demo ma’lumotlari' : 'Avtomatik tekshiruv o‘chirilgan.');
      schedule.replaceChildren(...(info.nextAt ? [t('Keyingi tekshiruv'), ' · ', time(info.nextAt)] : []));
      if (info.running) schedule.prepend(t('Tekshiruv davom etmoqda.'), ' ');
      const snapshot = JSON.stringify(items);
      if (background && snapshot === lastSnapshot) return;
      lastSnapshot = snapshot;
      results.replaceChildren(...(items.length ? [div('track-actions', add()), ...items.map(trackCard)] :
        [div('panel monitoring-empty', icon('trend'), el('h2', 'Kuzatuv ro‘yxati bo‘sh'),
          el('p', 'Mahsulot qo‘shing va uning narxi vaqt o‘tishi bilan qanday o‘zgarishini grafikda ko‘ring.'), add())]));
      if (!background) renderChoices();
    } catch (error) { if (version === detailVersion && !background) results.replaceChildren(el('p', t(error.message)), control('Qayta urinish', () => void showTracked())); }
  }
  function dayMin(item) {
    const minima = new Map();
    for (const point of item.series.flatMap((s) => s.daily)) {
      if (!minima.has(point.day) || minima.get(point.day).price > point.price) minima.set(point.day, point);
    }
    return { offerId: item.id, store: item.title, seller: item.title, daily: [...minima.values()].sort((a,b) => a.day.localeCompare(b.day)),
      intraday: [], count: minima.size };
  }
  async function showComparison() {
    if (picked.size < 2 || picked.size > 4) return;
    const version = ++detailVersion;
    start.disabled = true;
    results.replaceChildren(el('p', 'Takliflar tekshirilmoqda…', 'bits'));
    try {
      const { items } = await fetchDetails([...picked]);
      if (version !== detailVersion) return;
      if (items.length !== picked.size) throw Error(t('Variant topilmadi. Qidiruvni takrorlang.'));
      const max = Math.max(0, ...items.map((item) => item.price ?? 0));
      const cards = div('variant-grid', ...items.map((item) => el('article', [photo(item), el('h3', item.title),
        el('p', shortSpecs(item), 'bits'), el('strong', money(item.price), 'comparison-price'),
        item.price != null ? el('p', [item.offers[0].stale ? 'Eskirgan' : 'Oxirgi kuzatuv', ' · ', time(item.offers[0].observedAt)], 'bits') : null,
        el('details', [el('summary', 'Sotuvchilardagi narxlar'), sellerTable(item)])], 'panel variant-summary')));
      const bars = items.map((item) => {
        const bar = Object.assign(el('meter'), { min: 0, max: max || 1, value: item.price ?? 0 });
        bar.setAttribute('aria-label', item.title); bar.setAttribute('aria-valuetext', money(item.price));
        return div('price-bar', el('span', item.title), item.price == null ? el('span', 'Tasdiqlanmagan') : bar, el('strong', money(item.price)));
      });
      const specRows = Object.keys(featureLabels).filter((key) => items.some((item) => item.attrs[key])).map((key) => {
        const values = items.map((item) => feature(item, key));
        const differ = new Set(items.map((i) => i.attrs[key]).filter(Boolean)).size > 1;
        return { values: [el('strong', featureLabels[key], differ ? 'spec-difference' : ''), ...values] };
      });
      const ai = panel('Moslik dalillari', el('p', 'Takliflar tekshirilmoqda…', 'bits'));
      results.replaceChildren(cards, panel('Eng past naqd narxlar', ...bars), panel('Narx tarixi',
        el('p', 'Har bir variant uchun kun oxiridagi eng past kuzatilgan naqd narx.', 'bits'),
        storeHistory(items.map(dayMin), money, null, { dailyOnly: true })),
        panel('Xususiyatlar', table('Xususiyatlar', ['Xususiyat', ...items.map((item) => item.title)], specRows)), ai);
      results.scrollIntoView({ block: 'start' });
      try {
        const evidence = await post('/api/shop/compare?mode=' + mode, { offers: items.map((item) => item.offers[0].id) });
        if (version !== detailVersion) return;
        ai.replaceChildren(el('h2', 'Moslik dalillari'),
          ...evidence.pairs.map((p) => el('p', [el('strong', p.offer.title), ' · ', t(({ different: 'Turli variant', same: 'Aynan mos', review: 'Dalil yetishmaydi' })[p.result]),
            p.ai ? ' · ' + evidence.model + ' · «' + p.ai.left + '» / «' + p.ai.right + '»' : ' · ' + t('Manba xususiyatlari')])));
      } catch { ai.replaceChildren(el('p', 'Model tekshiruvi mavjud emas.', 'bits')); }
    } catch (error) { if (version === detailVersion) results.replaceChildren(el('p', t(error.message))); }
    finally { if (version === detailVersion) selection(); }
  }
  if (compare) {
    root.append(head('Variantlarni solishtirish'), chooser, results);
    selection();
    const q = new URLSearchParams(location.search).get('q');
    if (q) { input.value = q; void search(); }
  } else {
    root.append(head('Kuzatilgan mahsulotlar'), cadence, schedule, chooser, results);
    chooser.hidden = true;
    void showTracked();
    const timer = setInterval(() => {
      if (!document.hidden && chooser.hidden && !results.contains(document.activeElement)) void showTracked(true);
    }, 60_000);
    window.addEventListener('pagehide', () => clearInterval(timer), { once: true });
    window.addEventListener('storage', (e) => { if (e.key === storageKey) void showTracked(); });
  }
  return [root];
}
