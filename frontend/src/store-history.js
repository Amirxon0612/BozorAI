import { locale, t } from './language.js';

const svgNS = 'http://www.w3.org/2000/svg';
const date = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', timeZone: 'Asia/Tashkent' });
const clock = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
  hourCycle: 'h23', timeZone: 'Asia/Tashkent' });
const scale = new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 3 });
const millis = 86_400_000;

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text != null) element.textContent = text;
  if (className) element.className = className;
  return element;
}
function mark(svg, name, attrs, text) {
  const item = document.createElementNS(svgNS, name);
  for (const [key, value] of Object.entries(attrs)) item.setAttribute(key, value);
  if (text != null) item.textContent = text;
  svg.append(item);
}
function button(label, listener, className) {
  const control = node('button', label, className);
  control.type = 'button';
  control.addEventListener('click', listener);
  return control;
}

export function storeHistory(series, format, alternateTable, options = {}) {
  const root = node('div', null, 'cross-history');
  const chosen = new Set(series.filter((item) => item.count).map((item) => item.offerId));
  const graph = node('div', null, 'chart-wrap');
  const legend = node('div', null, 'cross-legend');
  const toolbar = node('div', null, 'cross-toolbar');
  const quality = node('p', null, 'bits');
  const summary = node('dl', null, 'history-summary');
  const reading = node('p', null, 'chart-caption');
  const live = node('p', null, 'sr-only');
  live.setAttribute('role', 'status');
  let range = options.days ? '30' : options.initial ?? 'daily';
  let selected = null;
  function draw(focus = false) {
    const daily = range !== 'intraday';
    const oldest = options.days ? Date.parse(options.asOf) - (Number(range) - 1) * millis : -Infinity;
    const active = series.flatMap((item, index) => chosen.has(item.offerId) ? item[daily ? 'daily' : 'intraday'].map((point) => ({ ...point,
      series: index, label: item.store + (item.seller !== item.store ? ' · ' + item.seller : ''),
      tick: daily ? Date.parse(point.day + 'T00:00:00+05:00') : Date.parse(point.observedAt),
    })) : []).filter((point) => point.tick >= oldest).sort((a, b) => a.tick - b.tick);
    for (const option of toolbar.querySelectorAll('button')) option.setAttribute('aria-pressed', String(option.value === range));
    for (const option of legend.querySelectorAll('button')) option.setAttribute('aria-pressed', String(chosen.has(option.value)));
    quality.textContent = options.dailyOnly ? '' : options.days ? new Set(active.map((point) => point.day)).size + t(' kuzatilgan kun · Naqd narx, yetkazib berishsiz') :
      daily ? t('Kun oxiridagi mavjud naqd narx. Kuzatuvsiz kunlar bo‘sh qoladi.') :
      t('Oxirgi kuzatuvdan oldingi 24 soat. Nuqtalar haqiqiy tekshiruv vaqtlarini ko‘rsatadi.');
    graph.replaceChildren();
    reading.textContent = '';
    live.textContent = '';
    if (options.days) {
      const today = series.filter((item) => chosen.has(item.offerId) && item.lastStock === 'in_stock' && item.current != null)
        .map((item) => item.current);
      const prices = active.map(({ price }) => price);
      const latest = today.length ? Math.min(...today) : null;
      const low = prices.length ? Math.min(...prices) : null;
      const high = prices.length ? Math.max(...prices) : null;
      const stats = low === high ? (low == null ? [] : [[t('Kuzatilgan narx'), low]]) :
        [[t('Davrdagi eng past'), low], [t('Davrdagi eng yuqori'), high]];
      if (latest != null && latest !== low) stats.unshift([t('Joriy eng arzon'), latest]);
      summary.hidden = stats.length === 0;
      summary.replaceChildren(...stats
        .map(([label, value]) => {
          const stat = node('div');
          stat.append(node('dt', label), node('dd', format(value)));
          return stat;
        }));
    }
    if (!active.length) {
      graph.append(node('p', t('Tanlangan do‘kon va davr uchun naqd narx kuzatilmagan.'), 'chart-empty'));
      return;
    }
    const width = 660, height = 250, left = 69, right = 632, top = 18, bottom = 209;
    const prices = active.map(({ price }) => price);
    const low = Math.min(...prices), high = Math.max(...prices);
    const pad = Math.max(10_000, high * 0.005, (high - low) * 0.14);
    const min = low - pad, max = high + pad;
    // Align daily data from all sellers to the same Tashkent calendar axis.
    const start = active[0].tick, end = active.at(-1).tick;
    const x = (value) => start === end ? (left + right) / 2 : left + (value - start) / (end - start) * (right - left);
    const y = (price) => bottom - (price - min) / (max - min) * (bottom - top);
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', t('Do‘konlar bo‘yicha naqd narx grafigi'));
    svg.setAttribute('aria-description', t('Chap va o‘ng strelkalar yordamida narxlar orasida o‘ting.'));
    svg.setAttribute('tabindex', '0');
    for (let tick = 0; tick < 5; tick++) {
      const value = min + (max - min) * tick / 4;
      const pos = y(value);
      mark(svg, 'line', { x1: left, x2: right, y1: pos, y2: pos, class: 'axis-line' });
      mark(svg, 'text', { x: left - 8, y: pos + 4, 'text-anchor': 'end', class: 'axis-text' }, scale.format(value / 100));
    }
    const labeler = daily ? date : clock;
    const ticks = start === end ? [start] : daily && end - start <= 4 * millis ?
      Array.from({ length: Math.round((end - start) / millis) + 1 }, (_, index) => start + index * millis) :
      [start, start + (end - start) / 2, end];
    for (const tick of ticks) mark(svg, 'text', { x: x(tick), y: 237, 'text-anchor': 'middle', class: 'axis-text' }, labeler.format(tick));
    for (const [, points] of Map.groupBy(active, (point) => point.series)) {
      let prev;
      for (const point of points) {
        const className = 'cross-color-' + (point.series % 5);
        if (prev && (daily ? point.tick - prev.tick === millis : point.tick - prev.tick <= 7_200_000)) {
          mark(svg, 'line', { x1: x(prev.tick), y1: y(prev.price), x2: x(point.tick), y2: y(point.price),
            class: 'cross-line ' + className });
        }
        const cx = x(point.tick), cy = y(point.price);
        const shape = point.series % 3;
        mark(svg, shape === 0 ? 'circle' : shape === 1 ? 'rect' : 'path', shape === 0 ?
          { cx, cy, r: 3.8, class: 'cross-mark ' + className } : shape === 1 ?
          { x: cx - 3.5, y: cy - 3.5, width: 7, height: 7, class: 'cross-mark ' + className } :
          { d: 'M' + cx + ' ' + (cy - 4) + ' l4 4 -4 4 -4 -4z', class: 'cross-mark ' + className });
        prev = point;
      }
    }
    let cursor = active.findIndex((point) => point.key === selected);
    if (cursor < 0) cursor = active.length - 1;
    function describe(announce = false) {
      const item = active[cursor];
      selected = item.key;
      reading.textContent = item.label + ' · ' + clock.format(new Date(item.observedAt)) + ' · ' + format(item.price);
      if (announce) live.textContent = reading.textContent;
      for (const row of alternateTable?.querySelectorAll('[data-key]') ?? []) row.toggleAttribute('data-selected', row.dataset.key === item.key);
    }
    svg.addEventListener('keydown', (event) => {
      if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
      event.preventDefault();
      cursor = Math.min(active.length - 1, Math.max(0, cursor + (event.key === 'ArrowRight' ? 1 : -1)));
      describe(true);
    });
    svg.addEventListener('pointermove', (event) => {
      const bounds = svg.getBoundingClientRect();
      const px = (event.clientX - bounds.left) * width / bounds.width;
      const py = (event.clientY - bounds.top) * height / bounds.height;
      if (px < left || px > right) return;
      const distance = (point) => (x(point.tick) - px) ** 2 + (y(point.price) - py) ** 2;
      let next = 0;
      for (let i = 1; i < active.length; i++) if (distance(active[i]) < distance(active[next])) next = i;
      if (next !== cursor) { cursor = next; describe(); }
    });
    graph.append(svg);
    describe();
    if (focus) svg.focus();
  }
  const ranges = options.dailyOnly ? [] : options.days ? ['30', '60', '90'].map((days) => [days, days + t(' kun')]) : [['daily', t('Kunlik')], ['intraday', t('24 soat')]];
  for (const [value, text] of ranges) {
    const toggle = button(text, () => { range = value; draw(); }, 'button');
    toggle.value = value;
    toolbar.append(toggle);
  }
  for (const [index, item] of series.entries()) {
    const label = item.store + (item.seller !== item.store ? ' · ' + item.seller : '');
    const toggle = button(label, () => {
      if (chosen.has(item.offerId)) chosen.delete(item.offerId);
      else chosen.add(item.offerId);
      draw();
    }, 'button cross-key cross-color-' + (index % 5));
    toggle.value = item.offerId;
    toggle.prepend(node('span', ['●', '■', '◆'][index % 3], 'cross-symbol'));
    legend.append(toggle);
  }
  toolbar.hidden = options.dailyOnly === true;
  root.append(toolbar, legend, quality, graph, reading, ...(options.days ? [summary] : []), live);
  draw();
  return root;
}
