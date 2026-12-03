const svgNS = 'http://www.w3.org/2000/svg';

function add(parent, type, attrs, text) {
  const node = document.createElementNS(svgNS, type);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  if (text != null) node.textContent = text;
  parent.append(node);
  return node;
}

const time = (day) => Date.parse(day + 'T00:00:00Z');

export function chart(history, future, format, {
  label = 'Offer price history', interactive = true, forecastLabel = 'Forecast', intraday = false, width: plotWidth = 740,
  locale = 'en', empty = 'No valid price observations to plot.', keyboard = 'Use the left and right arrow keys to explore observations.',
  compareReference = false, campaignDay = null, onPoint = null, onActivate = null, compactPrecision = true, minPad = 100, periodDays = 1,
} = {}) {
  const root = document.createElement('div');
  root.className = 'chart-wrap';
  if (!history.length && !future.length) {
    root.classList.add('chart-empty');
    root.textContent = empty;
    return root;
  }
  const single = history.length === 1 && !future.length;
  const plotHeight = single ? 165 : 245;
  const plot = add(root, 'svg', { viewBox: '0 0 ' + plotWidth + ' ' + plotHeight, role: 'img', 'aria-label': label });
  const references = compareReference ? history.filter((point) => point.reference > 0) : [];
  const prices = [...history.map((point) => point.price), ...references.map((point) => point.reference),
    ...future.flatMap((point) => [point.p10, point.p50, point.p90].filter(Number.isFinite))];
  const min = Math.min(...prices), max = Math.max(...prices);
  const padding = Math.max(max * .007, (max - min) * .13, minPad);
  const top = max + padding, bottom = Math.max(0, min - padding);
  const first = history[0] || future[0], last = future.at(-1) || history.at(-1);
  const timeOf = (point) => intraday ? Date.parse(point.observedAt) : time(point.day);
  const formatter = new Intl.DateTimeFormat(locale, intraday ?
    { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Tashkent' } :
    { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const timeLabel = (value) => formatter.format(new Date(value));
  const left = plotWidth < 600 ? 64 : 79, right = plotWidth - 30, startY = 17, endY = plotHeight - 40;
  const duration = timeOf(last) - timeOf(first);
  const x = (point) => duration ? left + (timeOf(point) - timeOf(first)) * (right - left) / duration : (left + right) / 2;
  const y = (price) => endY - (price - bottom) * (endY - startY) / (top - bottom);
  const amounts = single ? [history[0].price] :
    Array.from({ length: 5 }, (_, index) => bottom + (top - bottom) * index / 4);
  const labels = amounts.map((amount) => format(amount, true));
  const needsPrecision = amounts.length === 1 || new Set(labels).size !== amounts.length;
  const precise = new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 3 });
  for (const [index, amount] of amounts.entries()) {
    const height = y(amount);
    add(plot, 'line', { x1: left, x2: right, y1: height, y2: height, class: 'axis-line' });
    const text = needsPrecision && compactPrecision ? precise.format(amount / 100) : labels[index];
    add(plot, 'text', { x: left - 9, y: height + 4, 'text-anchor': 'end', class: 'axis-text' }, text);
  }
  const ticks = [...new Map((duration ? [0, 1 / 3, 2 / 3, 1] : [0])
    .map((fraction) => [timeLabel(timeOf(first) + duration * fraction), fraction])).entries()];
  for (const [label, fraction] of ticks) {
    add(plot, 'text', { x: duration ? left + (right - left) * fraction : x(first), y: plotHeight - 16, 'text-anchor': 'middle', class: 'axis-text' }, label);
  }
  const segments = [];
  for (const point of history) {
    const segment = segments.at(-1);
    if (segment && (intraday || point.segment === segment.at(-1).segment && time(point.day) - time(segment.at(-1).day) === periodDays * 86_400_000)) segment.push(point);
    else segments.push([point]);
  }
  for (const segment of segments) {
    if (segment.length > 1) {
      const coords = segment.map((p) => x(p) + ',' + y(p.price)).join(' ');
      add(plot, 'polygon', { points: x(segment[0]) + ',' + endY + ' ' + coords + ' ' + x(segment.at(-1)) + ',' + endY, class: 'chart-area' });
      add(plot, 'polyline', { points: coords, class: 'chart-line' });
    }
    if (intraday || compareReference || segment.length === 1) for (const point of segment) {
      add(plot, 'circle', { cx: x(point), cy: y(point.price), r: 4, class: 'chart-dot' });
    }
  }
  for (const [index, point] of references.entries()) {
    const before = references[index - 1];
    if (before && time(point.day) - time(before.day) === 86_400_000) add(plot, 'line', { x1: x(before), y1: y(before.reference),
      x2: x(point), y2: y(point.reference), class: 'chart-reference' });
    add(plot, 'rect', { x: x(point) - 3.5, y: y(point.reference) - 3.5, width: 7, height: 7, class: 'chart-reference-point' });
  }
  if (campaignDay && time(campaignDay) >= timeOf(first) && time(campaignDay) <= timeOf(last)) {
    const position = x({ day: campaignDay });
    add(plot, 'line', { x1: position, x2: position, y1: startY, y2: endY, class: 'chart-campaign' });
    add(plot, 'path', { d: 'M' + (position - 5) + ',' + startY + ' h10 l-5,8 z', class: 'chart-campaign-marker' });
  }
  if (future.length) {
    const sequence = [...history.slice(-1).map((point) => ({ day: point.day, p50: point.price })), ...future];
    if (future.every(({ p10, p90 }) => Number.isFinite(p10) && Number.isFinite(p90))) {
      const coords = [...future.map((p) => x(p) + ',' + y(p.p90)), ...[...future].reverse().map((p) => x(p) + ',' + y(p.p10))];
      add(plot, 'polygon', { points: coords.join(' '), class: 'forecast-band' });
    }
    add(plot, 'polyline', { points: sequence.map((p) => x(p) + ',' + y(p.p50)).join(' '), class: 'forecast-line' });
    add(plot, 'title', {}, forecastLabel);
  }
  if (!history.length || !interactive) return root;
  const status = document.createElement('p');
  status.className = 'chart-caption';
  const live = document.createElement('span');
  live.className = 'sr-only';
  live.setAttribute('role', 'status');
  root.append(status, live);
  const summary = (point) => timeLabel(timeOf(point)) + ' · ' + format(point.price, false);
  status.textContent = summary(history.at(-1));
  const tooltip = add(plot, 'g', { class: 'chart-tooltip', hidden: '' });
  const crosshair = add(tooltip, 'line', { y1: startY, y2: endY, class: 'chart-crosshair' });
  const dot = add(tooltip, 'circle', { r: 5, class: 'chart-dot' });
  const box = add(tooltip, 'g', {});
  const boxWidth = 185;
  add(box, 'rect', { width: boxWidth, height: 28, rx: 5 });
  const detail = add(box, 'text', { x: 8, y: 18 });
  let active = history.length - 1;
  function select(index) {
    active = index;
    const point = history[active], center = x(point), height = y(point.price);
    crosshair.setAttribute('x1', center);
    crosshair.setAttribute('x2', center);
    dot.setAttribute('cx', center);
    dot.setAttribute('cy', height);
    const bx = Math.max(left, Math.min(right - boxWidth, center + 8));
    const by = Math.max(startY, Math.min(endY - 28, height - 36));
    box.setAttribute('transform', 'translate(' + bx + ' ' + by + ')');
    status.textContent = detail.textContent = summary(point);
    if (onPoint) onPoint(point);
    tooltip.removeAttribute('hidden');
  }
  plot.setAttribute('tabindex', '0');
  plot.setAttribute('aria-description', keyboard);
  plot.addEventListener('keydown', (event) => {
    if (onActivate && ['Enter', ' '].includes(event.key)) { event.preventDefault(); onActivate(history[active]); return; }
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    select(Math.max(0, Math.min(history.length - 1, active + (event.key === 'ArrowRight' ? 1 : -1))));
    live.textContent = summary(history[active]);
  });
  function nearest(event) {
    const bounds = plot.getBoundingClientRect();
    const cursor = (event.clientX - bounds.left) * plotWidth / bounds.width;
    if (cursor < left || cursor > right) return;
    let index = 0;
    for (let i = 1; i < history.length; i++) if (Math.abs(x(history[i]) - cursor) < Math.abs(x(history[index]) - cursor)) index = i;
    select(index);
  }
  plot.addEventListener('pointermove', nearest);
  plot.addEventListener('pointerdown', (event) => { nearest(event); if (onActivate) onActivate(history[active]); });
  plot.addEventListener('pointerleave', () => tooltip.setAttribute('hidden', ''));
  return root;
}
