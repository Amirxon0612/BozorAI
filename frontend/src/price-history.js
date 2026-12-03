import { t, locale as appLocale } from './language.js';
import { chart } from './charts.js';
import { icon } from './icons.js';

const ranges = ['1D', '1W', '1M', '1Y'];
const days = { '1W': 7, '1M': 30, '1Y': 365 };

export function historyRange(data, range) {
  if (range === '1D') return data.intraday ?? [];
  const lastDay = data.current?.observedAt ? new Date(Date.parse(data.current.observedAt) + 18_000_000).toISOString().slice(0, 10) : data.series.at(-1)?.day;
  if (!lastDay) return [];
  const cutoff = new Date(Date.parse(lastDay + 'T00:00:00Z') - (days[range] - 1) * 86_400_000).toISOString().slice(0, 10);
  return data.series.filter(({ day }) => day >= cutoff);
}

export function trendLabel(points, locale = 'en') {
  const label = document.createElement('span');
  const uz = locale.startsWith('uz') || locale.startsWith('ru');
  label.className = 'price-trend';
  if (points.length < 2 || points[0].price <= 0) {
    label.append(icon('minus'), uz ? t('Ma’lumot yetarli emas') : 'Insufficient history');
    return label;
  }
  const change = 100 * (points.at(-1).price - points[0].price) / points[0].price;
  label.classList.add(change > 0 ? 'up' : change < 0 ? 'down' : 'flat');
  const value = new Intl.NumberFormat(locale, { maximumFractionDigits: 2, signDisplay: 'always' }).format(change);
  const direction = change > 0 ? (uz ? t('Narx oshdi') : 'Price rose') :
    change < 0 ? (uz ? t('Narx tushdi') : 'Price fell') : (uz ? t('Narx o‘zgarmadi') : 'Price unchanged');
  label.append(icon(change > 0 ? 'up' : change < 0 ? 'down' : 'minus'), value + '%');
  label.setAttribute('aria-label', direction + ' ' + value + '%');
  label.title = direction;
  return label;
}

export function priceHistory(data, format, { uz = false, width = 740, initial = '1D' } = {}) {
  const root = document.createElement('div');
  root.className = 'history-widget';
  const toolbar = document.createElement('div');
  toolbar.className = 'history-toolbar';
  const rangesGroup = document.createElement('div');
  rangesGroup.className = 'range-switcher';
  rangesGroup.setAttribute('role', 'group');
  rangesGroup.setAttribute('aria-label', uz ? t('Narx tarixi davri') : 'Price history range');
  const graph = document.createElement('div');
  let range = initial;
  function draw() {
    for (const button of rangesGroup.querySelectorAll('button')) button.setAttribute('aria-pressed', String(button.value === range));
    const points = historyRange(data, range);
    toolbar.replaceChildren(trendLabel(points, uz ? appLocale : 'en'), rangesGroup);
    graph.replaceChildren(chart(points, [], format, { width, intraday: range === '1D', locale: uz ? appLocale : 'en',
      label: uz ? t('Narx tarixi grafigi') : 'Offer price history',
      empty: uz ? t('Bu davrda narx kuzatilmagan.') : 'No price records in this range.',
      keyboard: uz ? t('Nuqtalar orasida o‘tish uchun chap va o‘ng strelkalardan foydalaning.') : undefined }));
  }
  for (const value of ranges) {
    const button = document.createElement('button');
    button.type = 'button';
    button.value = button.textContent = value;
    button.addEventListener('click', () => { range = value; draw(); button.focus(); });
    rangesGroup.append(button);
  }
  root.append(toolbar, graph);
  draw();
  return root;
}
