import { t } from './language.js';
import { monitoredProducts, saveMonitored } from './tracked-list.js';

const reasons = {
  earlier_low: 'Shu sotuvchida aynan shu variant aksiya oldidan reklamadagi eski narxdan arzonroq bo‘lgan.',
  matches_minimum: 'Eski narx aksiya oldidagi 30 kun davomida kuzatilgan eng past narxga mos.',
  reference_differs: 'Reklamadagi eski narx kuzatilgan minimumga teng emas.',
  coverage: '30 kunlik taqqoslash uchun kuzatuv kunlari yetishmaydi.',
  campaign: 'Aksiya boshlangan sana manbada tasdiqlanmagan.',
  terms: 'Sotuvchi, mavjudlik yoki naqd to‘lov shartlari taqqoslash uchun yetarli emas.',
  no_reference: 'Manbada chegirmadan oldingi narx ko‘rsatilmagan.',
  percentage: 'Reklamadagi foiz eski va yangi narxlardan hisoblangan foizga mos kelmaydi.',
  invalid_reference: 'Eski narx joriy narxdan yuqori emas.',
  unavailable: 'Sahifadan taklifni o‘qib bo‘lmadi va bu havola uchun saqlangan narx yo‘q.',
  unknown_source: 'Bu havola bo‘yicha mahsulot taklifi topilmadi. Do‘kondagi asl mahsulot havolasini kiriting.',
};

export function discountPage({ mode, params, el, div, head, panel, label, link, control, detail, chart, money, pct, time, post, route }) {
  const title = 'Chegirmani tekshirish';
  const submit = Object.assign(el('button', 'Tekshirish', 'button primary'), { type: 'submit' });
  const input = Object.assign(el('input'), { type: 'url', required: true, maxLength: 2048,
    value: params.get('q') ?? '', placeholder: 'https://…', autocomplete: 'url' });
  const form = el('form', [label('Mahsulot havolasi', input), submit], 'filters comparison-form');
  const status = el('p', '', 'bits');
  status.setAttribute('role', 'status');
  const output = div('discount-output');
  let generation = 0;
  const stat = (name, value) => div('dashboard-metric', el('span', name), el('strong', value, 'numeric'));
  function show(data) {
    const r = data.receipt;
    const amount = (value) => data.currency === 'UZS' ? money(value) : value == null ? '—' : (value / 100) + ' ' + data.currency;
    const caption = { confirmed: 'Chegirma tasdiqlandi', suspect: 'Shubhali chegirma', insufficient: 'Dalil yetarli emas' }[r.status];
    const picture = data.image ? Object.assign(el('img'), { src: data.image, alt: '', referrerPolicy: 'no-referrer' }) : null;
    picture?.addEventListener('error', () => picture.remove(), { once: true });
    const identity = [data.attributes?.model?.toUpperCase(), data.attributes?.ram && data.attributes.ram + ' GB RAM',
      data.attributes?.storage && data.attributes.storage + ' GB', data.attributes?.color].filter(Boolean).join(' · ');
    const product = div('discount-product', picture, div('', el('small', [data.store, ' · ', data.seller]),
      el('h2', data.title), el('p', identity, 'bits'),
      el('p', [mode === 'demo' ? 'Demo ma’lumotlari' : data.checked ? 'Manba kuzatuvi' : 'Saqlangan kuzatuv', ' · ', time(data.observedAt)], 'bits')));
    const metrics = div('dashboard-tiles discount-metrics',
      stat('E’lon qilingan chegirma', r.displayedPercent != null ? pct(r.displayedPercent / 100) : pct(r.advertised)),
      stat('Kuzatilgan minimumga nisbatan tejash', pct(r.saving)));
    const heading = el('section', [product, div('discount-verdict ' + r.status, el('h3', caption), el('p', reasons[r.reason])), metrics,
      div('discount-amounts', stat('Taklif narxi', amount(data.price)), stat('E’lon qilingan eski narx', amount(data.reference)),
        stat('Kuzatilgan minimum', amount(r.minimum?.price)))], 'panel');
    const evidence = panel('Narx dalillari', el('p', [r.campaign ? 'Aksiyadan oldingi davr' : 'Kuzatuvdan oldingi davr', ' · ',
      r.from, ' – ', r.through, ' · ', String(r.days), '/30 ', t('kun')], 'bits'),
      chart(r.points, [], (value) => amount(value), { label: 'Kuzatilgan narxlar grafigi', empty: 'Narx tarixi hali mavjud emas.',
        keyboard: 'Nuqtalar orasida o‘tish uchun chap va o‘ng strelkalardan foydalaning.', compareReference: true }),
      r.minimum ? el('p', ['Eng past narx qayd etilgan vaqt', ' · ', time(r.minimum.observedAt), ' · ', amount(r.minimum.price)]) : null,
      r.campaign ? el('p', ['Aksiya boshlanishi', ' · ', r.campaign, ' · ', r.campaignSource], 'bits') : null);
    if (data.model) evidence.append(detail('Model tekshirgan dalil', el('p', [data.model, ' · ', data.quotes.join(' / ')])));
    const track = control('Kuzatuvga qo‘shish', () => {
      try { saveMonitored(mode, data.trackId); updateTrack(); } catch { status.textContent = t('Ro‘yxatni saqlab bo‘lmadi.'); }
    });
    const updateTrack = () => {
      track.disabled = monitoredProducts(mode).includes(data.trackId);
      track.textContent = t(track.disabled ? 'Kuzatuvda' : 'Kuzatuvga qo‘shish');
    };
    updateTrack();
    output.replaceChildren(heading, evidence, div('actions', track, link(route('products', { q: null }), 'Kuzatilgan mahsulotlar', 'button'),
      data.url ? link(data.url, 'Manba sahifasi', 'button', true) : null));
  }
  async function run(example = false, offerId) {
    const token = ++generation;
    output.replaceChildren();
    submit.disabled = true;
    status.textContent = t('Takliflar tekshirilmoqda…');
    try {
      const url = input.value.trim();
      const data = await post('/api/shop/discount?mode=' + mode, { url, example, offerId });
      if (token !== generation) return;
      status.textContent = '';
      if (data.state === 'result') show(data);
      else if (data.state === 'choose') output.replaceChildren(panel('Sotuvchi taklifini tanlang',
        ...data.offers.map((o) => control([o.title, o.seller, o.variant, o.city, o.payment, o.observedAt.slice(0,10)].filter(Boolean).join(' · '),
          () => void run(example, o.id)))));
      else output.replaceChildren(panel('Dalil yetarli emas', el('p', reasons[data.reason])));
    } catch (error) { if (token === generation) status.textContent = t(error.message); }
    finally { if (token === generation) submit.disabled = false; }
  }
  form.addEventListener('submit', (event) => { event.preventDefault(); void run(); });
  input.addEventListener('input', () => { generation++; submit.disabled = false; output.replaceChildren(); status.textContent = ''; });
  const sample = mode === 'demo' ? control('Demo misolini tekshirish', () => { input.value = ''; void run(true); }) : null;
  if (input.value) void run();
  return [head(title, 'Bozor Scan yoki do‘kondan mahsulot havolasini kiriting. Eski narxni shu sotuvchining narx tarixi bilan solishtiring.'),
    panel('Mahsulot', form, sample), status, output].filter(Boolean);
}
