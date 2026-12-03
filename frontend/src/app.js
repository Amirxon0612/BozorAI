import { chart } from './charts.js';
import { icon } from './icons.js';
import { setupNavigation } from './navigation.js';
import { setupPreferences } from './preferences.js';
import { priceHistory } from './price-history.js';

const $ = (id) => document.getElementById(id);
const modeQuery = new URLSearchParams(location.search).get('mode');
let mode = ['demo', 'observed'].includes(modeQuery) ? modeQuery : null;
let pageRequest = 0;
let period = null;
let reviewAnchor = '';
let runAI = false;
let chosenSearch = '';
let chosenStore = '';
const integer = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const dateTime = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tashkent', month: 'short', day: '2-digit', year: 'numeric',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const origin = { synthetic: 'Synthetic demo', imported: 'User import', collected: 'Direct observation' };
const status = { observed: 'Observed', synthetic: 'Synthetic', restricted: 'Access restricted', stale: 'Stale', closed: 'Closed',
  license_required: 'Licensed feed needed', unconfigured: 'Disconnected', failed: 'Failed', in_stock: 'In stock',
  out_of_stock: 'Out of stock', unknown: 'Stock unverified', ready: 'Ready', not_downloaded: 'Weights not downloaded',
  not_installed: 'Runtime not installed', disabled: 'Disabled', running: 'Running', error: 'Error' };
const attr = { brand: 'Brand', model: 'Model', storage: 'Storage', ram: 'RAM', color: 'Color', size: 'Size',
  condition: 'Condition', gtin: 'GTIN', type: 'Type', pack: 'Pack size' };
const modeParam = '/monitor?mode=';
const segments = { overview: 'Overview', compare: 'Compare products', product: 'Product detail', review: 'Matching review', data: 'Data & models' };

const el = (tag, text, className) => {
  const item = document.createElement(tag);
  if (text != null) item.textContent = text;
  if (className) item.className = className;
  return item;
};
const wrap = (className, ...children) => { const item = el('div', null, className); item.append(...children.filter(Boolean)); return item; };
const link = (href, label, classes = '', external = false) => {
  const a = el('a', label, classes);
  a.href = href;
  if (external) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
  return a;
};
const productLink = (item, offer) => '#product/' + item + (offer ? '/' + offer : '');
const badge = (text, tone = '') => el('span', text, 'pill ' + tone);
const sourceBadge = (key) => badge(status[key] ?? key, ['observed', 'ready'].includes(key) ? '' :
  ['restricted', 'stale', 'failed', 'closed', 'error'].includes(key) ? 'amber' : 'gray');
const date = (value) => value ? dateTime.format(new Date(value)) : '—';
const price = (minor, currency = 'UZS') => minor == null ? '—' : number.format(minor / 100) + ' ' + currency;
const compact = (minor) => new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 2 }).format(minor / 100);
const pct = (value, digits = 1) => value == null ? '—' : (value * 100).toFixed(digits) + '%';
const stateColor = (value) => Date.now() - Date.parse(value) > 3_600_000 ? 'Stale' : 'Recent';
const opts = (value, label) => Object.assign(el('option', label), { value });
const iconBox = (name, tone = '') => wrap('tile-icon ' + tone, icon(name));
const empty = (text) => el('div', text, 'empty');
const note = (text, tone = '') => el('p', text, 'notice ' + tone);

function button(label, handler, classes = '', pictogram) {
  const item = el('button', null, 'button ' + classes);
  item.type = 'button';
  if (pictogram) item.append(icon(pictogram));
  item.append(document.createTextNode(label));
  item.addEventListener('click', handler);
  return item;
}
function titleBlock(title, detail, action) {
  return wrap('page-heading spread', wrap('', el('h1', title), el('p', detail)), action);
}
function panel(title, detail, contents = [], extra = null) {
  const section = el('section', null, 'panel');
  section.append(wrap('panel-head spread', wrap('', el('h2', title), detail && el('p', detail)), extra), ...contents);
  return section;
}
function metric(name, value, description, pictogram, tone) {
  return wrap('metric', wrap('metric-head', iconBox(pictogram, tone), el('span', name)),
    el('b', typeof value === 'number' ? integer.format(value) : value), el('small', description));
}
function fact(label, value) {
  return wrap('evidence-fact', el('span', label), el('strong', value));
}
function table(headings, entries) {
  const value = el('table');
  const header = el('tr');
  for (const heading of headings) header.append(Object.assign(el('th', heading), { scope: 'col' }));
  const thead = el('thead'); thead.append(header);
  const tbody = el('tbody');
  for (const entry of entries) {
    const row = el('tr', null, entry.active ? 'offer-row active' : 'offer-row');
    for (const part of entry.cells) {
      const cell = el('td');
      cell.append(part instanceof Node ? part : document.createTextNode(part));
      row.append(cell);
    }
    tbody.append(row);
  }
  value.append(thead, tbody);
  const viewport = wrap('table-wrap', value);
  viewport.tabIndex = 0;
  viewport.setAttribute('role', 'region');
  viewport.setAttribute('aria-label', headings.slice(0, 2).join(' and '));
  return viewport;
}
function tokenText(attributes) {
  return Object.entries(attributes).filter(([name]) => attr[name]).map(([name, value]) => attr[name] + ' ' + value +
    (name === 'ram' || name === 'storage' ? ' GB' : '')).join(' · ');
}

async function request(path, options = {}) {
  const url = new URL(path, location.origin);
  if (mode) url.searchParams.set('mode', mode);
  const result = await fetch(url, options);
  const value = await result.json();
  if (!result.ok) throw new Error(value.error || 'Request failed.');
  return value;
}
const post = (path, body = {}) => request(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

function banner() {
  const banner = $('dataset-banner');
  banner.classList.toggle('observed', mode === 'observed');
  banner.replaceChildren(icon(mode === 'demo' ? 'info' : 'database'),
    el('strong', mode === 'demo' ? 'Synthetic demo data' : 'Observed dataset'),
    el('span', mode === 'demo' ? 'Fictional stores and prices. Kept separate from real observations.' :
      'Direct source observations and clearly labeled user imports. Times shown in Tashkent.'));
  banner.hidden = false;
  for (const value of ['demo', 'observed']) $(value + '-mode').setAttribute('aria-pressed', value === mode);
}

function overviewSources(items, detailed = false) {
  return wrap('source-grid', ...items.map((item) => wrap('source-card',
    el('span', item.initials ?? item.name.slice(0, 1), 'source-mark'), el('h3', item.name), sourceBadge(item.status),
    el('p', item.lastSuccess ? 'Last observation · ' + date(item.lastSuccess) : 'No verified observation'),
    detailed && item.lastAttempt ? el('p', 'Last attempt · ' + date(item.lastAttempt)) : null,
    detailed && item.reason ? el('p', item.reason) : null,
    item.documentation && link(item.documentation, 'Source documentation', 'small', true))));
}

function evidenceCards(alerts) {
  if (!alerts.length) return [empty('No evidence flags in this dataset. Open an offer to check its history coverage.')];
  return alerts.slice(0, 4).map((alert) => {
    const a = link(productLink(alert.productId, alert.offerId), null, 'alert-card');
    const reference = alert.kind === 'discount';
    a.append(iconBox(reference ? 'receipt' : 'trend', reference ? 'tone-amber' : 'tone-blue'), wrap('', el('h3', alert.title),
      el('p', reference ? 'Reference price gap · ' + pct(alert.gap, 0) : 'Unusual daily movement · ' + pct(alert.change)),
      el('p', alert.store)));
    return a;
  });
}

function showOverview(data) {
  const { featured, focus, counts } = data;
  const featuredChart = el('div');
  const range = wrap('periods');
  const options = mode === 'observed' ? [0, 7, 30, 90] : [7, 30, 90];
  if (!options.includes(period)) period = mode === 'observed' ? 0 : 90;
  const draw = () => {
    const first = new Date(Date.parse(data.asOf + 'T00:00:00Z') - (period - 1) * 86_400_000).toISOString().slice(0, 10);
    const series = period === 0 ? data.intraday ?? [] : data.chart.filter((point) => point.day >= first);
    featuredChart.replaceChildren(chart(series, [], (value, short) => short ? compact(value) : price(value, focus?.currency),
      { intraday: period === 0 }));
    for (const option of range.children) option.setAttribute('aria-pressed', Number(option.dataset.period) === period);
  };
  for (const days of options) {
    const choice = button(days === 0 ? 'Intraday' : days + 'D', () => { period = days; draw(); });
    choice.className = '';
    choice.dataset.period = days;
    range.append(choice);
  }
  draw();
  const pricePanel = panel('Offer price history', featured ? featured.title + ' · ' + focus.store + ' · ' + focus.currency : 'Verified observations',
    [focus ? wrap('value-line', el('div', price(focus.price, focus.currency), 'focus-price'),
      badge(origin[focus.provenance], focus.provenance === 'synthetic' ? 'gray' : 'blue'),
      link(productLink(featured.id, focus.offerId), 'Inspect offer', 'button button-quiet')) : null,
    featuredChart,
    mode === 'observed' && data.chart.length === 1 ? wrap('panel-body small',
      el('p', 'One calendar day of data. Intraday shows the individual recorded prices.')) : null].filter(Boolean), range);
  const alerts = panel('Evidence alerts', 'Reference-price checks and unusual changes', [wrap('alerts', ...evidenceCards(data.alerts))], badge(counts.alerts + ' flags', 'amber'));
  const stats = wrap('metrics',
    metric('Catalog products', counts.products, counts.matched + ' across multiple stores', 'box'),
    metric('Price observations', counts.observations, counts.offers + ' seller offer series', 'database', 'tone-blue'),
    metric('Daily price changes', counts.changes, 'Comparable consecutive days', 'trend', 'tone-gray'),
    metric('Evidence alerts', counts.alerts, 'Cases surfaced for review', 'alert', 'tone-amber'));
  const rows = data.products.slice(0, 6).map((product) => {
    const offer = product.offers.find((item) => item.offerId === product.best) ?? product.offers.find((item) => !item.city) ?? product.offers[0];
    return { cells: [wrap('', link(productLink(product.id, offer.offerId), product.title, 'cell-product'),
      el('small', tokenText(offer.attributes), 'cell-note')), offer.store,
    el('span', price(offer.price, offer.currency), 'table-value'), badge(origin[offer.provenance], 'blue'), date(offer.observedAt)] };
  });
  const end = wrap('block stack',
    panel('Catalog watchlist', 'Latest recorded comparable offers', rows.length ?
      [table(['Product / variant', 'Store', 'Listed price', 'Provenance', 'Observed'], rows)] : [wrap('panel-body', empty('No observed products yet.'))],
      link('#compare', 'Compare products', 'button button-quiet')),
    panel('Marketplace coverage', mode === 'demo' ? 'Fictional stores in the fixture' : 'Last successful direct observations by marketplace',
      [wrap('panel-body', overviewSources(data.sources))], link('#data', 'Source settings', 'button button-quiet')));
  const fixed = data.index;
  const indexPanel = wrap('market-index', wrap('', el('strong', 'Fixed-basket price index'),
    el('p', fixed.days ? fixed.size + ' fixed offers · ' + fixed.days + ' complete days · baseline ' + fixed.base :
      'Waiting for a complete set of comparable offers')), el('b', fixed.latest == null ? '—' : number.format(fixed.latest)));
  const regionalQuotes = (featured?.offers ?? []).filter((item) => item.city && item.provenance === 'collected');
  const cities = regionalQuotes.length ? wrap('block', panel('Regional cart evidence', featured.title, [wrap('panel-body source-grid',
    ...regionalQuotes.map((offer) => wrap('source-card', el('h3', offer.city === 'tashkent' ? 'Toshkent' : 'Samarqand'),
      el('b', offer.shipping != null && offer.price != null ? price(offer.price + offer.shipping, offer.currency) : price(offer.price, offer.currency)),
      el('p', (offer.shipping != null ? 'Price with observed delivery' : 'Listed price · delivery unknown') + ' · ' + date(offer.observedAt)),
      link(productLink(featured.id, offer.offerId), 'Inspect cart quote', 'small'))))])) : null;
  return [titleBlock('Market overview', 'Track comparable prices and inspect the evidence behind each change.',
    wrap('heading-meta', icon('clock'), el('span', data.asOf + ' · Tashkent'),
      link('#data', data.models.filter((model) => model.status === 'ready').length + '/2 models ready', 'pill'))),
  stats, wrap('upper', pricePanel, alerts), cities, end, indexPanel].filter(Boolean);
}

function productsView(data, token) {
  const search = el('input', null, 'field');
  search.type = 'search'; search.placeholder = 'Search a product, model or SKU'; search.value = chosenSearch; search.setAttribute('aria-label', 'Search products');
  const stores = el('select', null, 'field');
  stores.setAttribute('aria-label', 'Marketplace');
  stores.append(opts('', 'All marketplaces'), ...data.stores.map((value) => opts(value, value)));
  stores.value = chosenStore;
  const results = wrap('compare-list');
  const count = el('p', '', 'small');
  const draw = (items) => {
    count.textContent = items.length + ' products';
    results.replaceChildren(...items.map((product) => {
      const offer = product.offers.find((item) => item.offerId === product.best) ?? product.offers[0];
      const card = link(productLink(product.id, offer.offerId), null, 'compare-item');
      card.append(wrap('compare-main', iconBox('box'), wrap('', el('h3', product.title),
        el('p', product.storeCount + ' marketplaces · ' + product.offers.length + ' seller offers · ' + tokenText(offer.attributes), 'small'))),
      wrap('compare-price', el('b', price(offer.price, offer.currency)),
        el('small', product.best ? 'Lowest listed cash offer' : (offer.city || offer.stock !== 'in_stock' ? 'Last observed quote' : 'Recorded offer'))));
      return card;
    }));
    if (!items.length) results.append(empty('No products match these filters.'));
  };
  draw(data.products);
  let serial = 0;
  let timer;
  const update = async () => {
    const task = ++serial;
    chosenSearch = search.value.trim();
    chosenStore = stores.value;
    const q = new URLSearchParams({ q: chosenSearch, store: chosenStore });
    try {
      const answer = await request('/api/products?' + q);
      if (task === serial && token === pageRequest) draw(answer.products);
    } catch (error) { if (task === serial && token === pageRequest) results.replaceChildren(note(error.message, 'error')); }
  };
  search.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(update, 160); });
  stores.addEventListener('change', update);
  return [titleBlock('Compare products', 'Open a canonical product to compare its exact seller offers.'),
    panel('Product search', 'Search in English, Uzbek or Russian', [wrap('filter-row', wrap('search-group', icon('search'), search), stores, count)]),
    results];
}

function offerRows(product, active) {
  return product.offers.map((offer) => {
    const shipping = offer.shipping == null ? 'Unknown' : price(offer.shipping, offer.currency);
    return { active: active === offer.offerId, cells: [
      wrap('', link(productLink(product.id, offer.offerId), offer.store, 'cell-product'),
        el('small', offer.seller + (offer.city ? ' · ' + (offer.city === 'tashkent' ? 'Toshkent cart' : 'Samarqand cart') : ''), 'cell-note')),
      wrap('', el('span', price(offer.price, offer.currency), 'table-value'),
        offer.offerId === product.best ? el('small', 'Lowest listed cash price', 'cell-note') : null),
      wrap('', el('span', shipping), offer.offerId === product.bestTotal ? el('small', 'Lowest known delivered total', 'cell-note') : null),
      offer.payment === 'cash' ? 'Cash' : 'Installment', sourceBadge(offer.stock),
      wrap('', badge(origin[offer.provenance], 'blue'), el('small', date(offer.observedAt) + (offer.provenance !== 'synthetic' ? ' · ' + stateColor(offer.observedAt) : ''), 'cell-note')),
    ] };
  });
}

function evidencePanel(data) {
  const d = data.discount;
  const a = data.anomaly;
  const guard = d.status === 'reference_price_discrepancy';
  const discount = wrap('panel-body',
    badge(guard ? 'Reference-price discrepancy' : d.status === 'insufficient_history' ? 'Insufficient history' : 'No rule triggered', guard ? 'amber' : 'gray'),
    wrap('evidence-facts', fact('Current price', price(d.price, data.current.currency)),
      fact('Advertised reference', price(d.reference, data.current.currency)), fact('Observed median', price(d.baseline, data.current.currency)),
      fact('Advertised discount', pct(d.ad)), fact('Historical saving', pct(d.saving)), fact('Reference gap', pct(d.gap))),
    note(d.message, guard ? 'amber' : ''),
    el('p', d.from + ' to ' + d.through + ' · ' + d.count + ' observed days · ' + d.minDays + ' required', 'details-footer'),
    el('p', 'Review thresholds · reference gap ≥ ' + pct(d.referenceGapThreshold, 0) + ' and historical saving ≤ ' +
      pct(d.savingThreshold, 0) + ' · ' + origin[d.provenance], 'details-footer'));
  const anomaly = wrap('panel-body',
    badge(a.status === 'unusual_price_change' ? 'Unusual daily movement' : a.status === 'insufficient_history' ? 'Insufficient history' : 'No rule triggered',
      a.status === 'unusual_price_change' ? 'amber' : 'gray'),
    wrap('evidence-facts', fact('Latest daily movement', pct(a.change)), fact('Prior daily changes', String(a.count)),
      fact('Minimum movement', pct(a.minMovement, 0)), fact('Robust score', a.score == null ? '—' : number.format(a.score))),
    el('p', 'Median absolute deviation · separate from the reference-price rule.', 'small'));
  return wrap('stack', panel('Discount evidence', 'Observed daily medians', [discount]),
    panel('Price anomaly', 'Prior consecutive daily changes', [anomaly]));
}

function download(value) {
  const blob = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }));
  const anchor = link(blob, null);
  anchor.download = 'bozorai-evidence-' + value.current.variant + '.json';
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(blob), 1500);
}

function productView(product, data, token) {
  const current = data.current;
  const forecast = wrap('panel-body');
  const forecastVisual = wrap('');
  const forecastRun = button('Generate forecast', async () => {
    forecastRun.disabled = true;
    forecastVisual.replaceChildren(note('Running the local forecast provider…'));
    try {
      const result = await post('/api/offers/' + current.offerId + '/forecast');
      if (token !== pageRequest) return;
      const predictions = result.points ?? [];
      const caption = result.status === 'ready' ? 'Predicted p10–p90 quantile range' : 'Last observed price baseline';
      forecastVisual.replaceChildren(...[
        note(result.engine ? result.engine + (result.status === 'ready' ? ' · ' + caption : ' · ' + (result.reason ?? result.status)) :
          'Insufficient history for this offer.', result.status === 'ready' ? '' : 'amber'),
        result.cutoff ? el('p', 'Last price input · ' + date(result.cutoff) + ' · ' + origin[result.provenance], 'details-footer') : null,
        predictions.length ? chart(data.series.slice(-30), predictions, (value, short) => short ? compact(value) : price(value, current.currency),
          { label: 'Offer price history and forecast', forecastLabel: caption }) : null,
        result.backtest ? el('p', (mode === 'demo' ? 'Fixture backtest' : 'Holdout backtest') + ' · ' + result.backtest.count +
          ' days · MAE ' + price(result.backtest.model.mae, current.currency) + ' versus baseline ' +
          price(result.backtest.naive.mae, current.currency) + ' · WAPE ' + pct(result.backtest.model.wape) +
          ' versus ' + pct(result.backtest.naive.wape), 'details-footer') : null,
      ].filter(Boolean));
      if (result.cutoff && mode === 'observed' && Date.now() - Date.parse(result.cutoff) > 2 * 86_400_000) {
        forecastVisual.append(note('The forecast is anchored to old observations.', 'amber'));
      }
    } catch (error) { forecastVisual.replaceChildren(note(error.message, 'error')); }
    finally { forecastRun.disabled = false; }
  }, '', 'spark');
  const coverage = data.forecastCoverage;
  forecastRun.disabled = !coverage.enough;
  forecast.append(note(coverage.enough ? coverage.count + ' consecutive observed days available.' :
    'Insufficient history. ' + coverage.count + ' consecutive observed days available. At least ' + coverage.minimum + ' required.',
  coverage.enough ? '' : 'amber'), wrap('actions', forecastRun), forecastVisual);
  const offerContext = current.city ? (current.city === 'tashkent' ? 'Toshkent guest cart' : 'Samarqand guest cart') : 'Product listing';
  const alertLinks = current.url ? [link(current.url, 'Open marketplace listing', 'button', true)] : [];
  const raw = data.rawObservations.map((item) => ({ cells: [date(item.observedAt), date(item.receivedAt),
    item.rawPrice ?? '—', price(item.price, current.currency), item.shipping == null ? 'Unknown' : price(item.shipping, current.currency),
    badge(origin[item.provenance], 'blue'), item.evidence || '—'] }));
  const mainChart = panel('Observed price history', current.store + ' · ' + current.seller + ' · ' + current.currency + ' · ' + offerContext,
    [wrap('value-line', el('div', price(current.price, current.currency), 'focus-price'), badge(origin[current.provenance], 'blue')),
      wrap('panel-body', priceHistory(data, (value, short) => short ? compact(value) : price(value, current.currency),
        { initial: data.intraday?.length ? '1D' : '1M' })),
      wrap('panel-body small', el('p', 'Last observed · ' + date(current.observedAt) + ' · Tashkent'),
        wrap('actions', ...alertLinks, button('Export evidence', () => download(data))))]);
  return [titleBlock(product.title, tokenText(current.attributes) || current.variant, link('#compare', 'Back to comparison', 'button')),
    panel('Comparable seller offers', 'Prices retain their original currency, purchase basis, and delivery terms.',
      [table(['Marketplace / seller', 'Listed price', 'Delivery', 'Payment', 'Stock', 'Observation'], offerRows(product, current.offerId))]),
    wrap('block detail-grid', wrap('stack', mainChart, panel('Price forecast', 'Daily forecast for the selected seller and variant', [forecast])),
      evidencePanel(data)),
    wrap('block', panel('Source observations', 'Up to 12 most recent readings for this offer',
      [table(['Observed', 'Recorded', 'Raw price', 'Parsed price', 'Delivery', 'Provenance', 'Evidence'], raw)]))];
}

function reviewView(data, token) {
  const select = el('select', null, 'field');
  select.setAttribute('aria-label', 'Anchor listing');
  select.append(...data.listings.map((item) => opts(item.id, item.store + ' · ' + item.title)));
  select.value = data.anchor?.id ?? '';
  select.addEventListener('change', () => { reviewAnchor = select.value; void render(); });
  const ai = button('Run BGE-M3 retrieval', () => { runAI = true; void render(); }, 'button-primary', 'spark');
  ai.disabled = !data.listings.length;
  const reviewStatus = el('p', '', 'small status-text');
  const cards = data.pairs.map((pair) => {
    const side = (listing) => wrap('review-side', el('p', listing.store), el('h3', listing.title),
      el('p', tokenText(listing.attributes) || 'Variant attributes unavailable'));
    const respond = (decision) => async () => {
      reviewStatus.textContent = 'Saving review decision…';
      try {
        await post('/api/matches/decision', { left: pair.left.id, right: pair.right.id, decision });
        if (token === pageRequest) void render();
      } catch (error) { if (token === pageRequest) reviewStatus.textContent = error.message; }
    };
    const approve = button('Approve exact match', respond('approve'), 'button-primary');
    approve.disabled = pair.conflicts.length > 0;
    if (approve.disabled) approve.title = 'Critical variant conflicts must be resolved first.';
    return wrap('review-item', wrap('spread', badge(pair.conflicts.length ? 'Critical conflict' : 'Review suggested', pair.conflicts.length ? 'amber' : ''),
      el('span', (data.provider === 'Lexical baseline' ? 'Lexical score ' : 'Cosine similarity ') + pair.score.toFixed(3), 'small')),
    wrap('review-pair', side(pair.left), side(pair.right)), el('p', pair.reason, 'small'),
    el('p', pair.conflicts.length ? 'Conflicts · ' + pair.conflicts.map((field) => attr[field] ?? field).join(', ') :
      'Unknown on one or both sides · ' + pair.missing.map((field) => attr[field] ?? field).join(', '), 'small'),
    wrap('actions', approve, button('Reject match', respond('reject'), 'button-danger')));
  });
  const decisions = data.decisions.map((item) => ({ cells: [item.decision === 'approve' ? 'Approved' : 'Rejected',
    data.listings.find((listing) => listing.id === item.left)?.title ?? item.left,
    data.listings.find((listing) => listing.id === item.right)?.title ?? item.right, date(item.decidedAt)] }));
  const evaluation = data.evaluation;
  return [titleBlock('Matching review', 'Approve exact variants and keep conflicts out of the same price comparison.'),
    panel('Candidate retrieval', data.provider + (data.reason ? ' · ' + data.reason : ''), [wrap('panel-body',
      wrap('review-tools', select, ai), reviewStatus, evaluation ? el('p',
        'Lexical fixture evaluation · ' + evaluation.count + ' labeled pairs · precision ' + pct(evaluation.precision) +
        ' · recall ' + pct(evaluation.recall), 'details-footer') : null)]),
    wrap('block', ...(cards.length ? cards : [empty('No unresolved candidates for this listing.')])),
    panel('Review history', 'Decisions persist in this dataset.', decisions.length ?
      [table(['Decision', 'Listing A', 'Listing B', 'Decided'], decisions)] : [wrap('panel-body', empty('No saved decisions yet.'))])];
}

function datasetView(data, token) {
  const upload = el('input', null, 'file-field');
  upload.type = 'file'; upload.accept = '.csv,.json'; upload.setAttribute('aria-label', 'Upload CSV or JSON');
  const uploadForm = el('form');
  const result = wrap('results');
  const send = el('button', 'Import observations', 'button button-primary'); send.type = 'submit';
  send.disabled = mode === 'demo';
  upload.disabled = mode === 'demo';
  uploadForm.append(upload, send);
  uploadForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const file = upload.files[0];
    if (!file) { result.replaceChildren(note('Choose a CSV or JSON file.', 'amber')); return; }
    const type = file.name.toLowerCase().endsWith('.csv') ? 'csv' : file.name.toLowerCase().endsWith('.json') ? 'json' : null;
    if (!type || file.size > 1_048_576) { result.replaceChildren(note('Choose a CSV or JSON file below 1 MB.', 'error')); return; }
    send.disabled = true;
    result.replaceChildren(note('Validating observations…'));
    try {
      const report = await request('/api/imports?format=' + type, {
        method: 'POST', headers: { 'content-type': type === 'csv' ? 'text/csv' : 'application/json' }, body: await file.text(),
      });
      if (token !== pageRequest) return;
      result.replaceChildren(note(report.inserted + ' imported · ' + report.duplicates + ' duplicates · ' + report.errors.length + ' rejected.',
        report.errors.length ? 'amber' : ''));
      if (report.errors.length) {
        const items = el('ul');
        for (const error of report.errors) items.append(el('li', 'Row ' + error.row + ' · ' + error.message));
        result.append(items);
      }
    } catch (error) { result.replaceChildren(note(error.message, 'error')); }
    finally { send.disabled = false; }
  });
  const importer = panel('Import observations', 'CSV and JSON stay labeled as user imports.', [wrap('panel-body',
    link('/api/import-template.csv', 'Download CSV template', 'button'),
    mode === 'demo' ? note('Switch to Observed to import. The synthetic database is isolated.', 'amber') : null, uploadForm, result)]);

  const collectionNote = el('p', data.collection.lastAttempt ? 'Last attempt · ' + date(data.collection.lastAttempt) :
    'No collection run in this workspace yet.', 'small status-text');
  const collect = button('Collect once', async () => {
    collect.disabled = true;
    collectionNote.textContent = 'Checking configured marketplace feeds…';
    try {
      const response = await post('/api/collection/run');
      if (token !== pageRequest) return;
      collectionNote.textContent = response.started ? response.sources.filter((item) => item.configured)
        .map((item) => item.name + ' · ' + (status[item.status] ?? item.status) + (item.reason ? ' · ' + item.reason : '')).join(' | ') : response.reason;
      if (response.started) {
        const latest = await request('/api/system/status');
        $('coverage-sources')?.replaceChildren(overviewSources(latest.sources, true));
      }
    } catch (error) { collectionNote.textContent = error.message; }
    finally { collect.disabled = false; }
  }, 'button-primary', 'refresh');
  collect.disabled = mode !== 'observed' || !data.collection.configured || data.collection.running;
  const toggle = button(data.collection.enabled ? 'Stop periodic collection' : 'Enable periodic collection', async () => {
    toggle.disabled = true;
    try {
      await post('/api/collection/periodic', { enabled: !data.collection.enabled });
      if (token === pageRequest) void render();
    } catch (error) { collectionNote.textContent = error.message; toggle.disabled = false; }
  });
  toggle.disabled = mode !== 'observed' || !data.collection.configured;
  const collectPanel = panel('Collection', 'Browser or authorized feed collection uses a fixed watchlist.', [wrap('panel-body',
    el('p', mode !== 'observed' ? 'Switch to Observed for live collection.' : data.collection.configured ?
      'Minimum interval · ' + data.collection.interval + ' minutes. Periodic collection runs only while enabled in this app.' :
      'No authorized collector is configured. See the source settings in the setup guide.', 'small'),
    wrap('actions', collect, toggle), collectionNote)]);
  const modelRows = data.models.map((item) => wrap('model-row',
    wrap('spread', el('h3', item.checkpoint), sourceBadge(item.status)),
    el('p', item.device.toUpperCase() + ' · ' + (item.loaded ? 'Loaded in this session' : item.version ? 'Library ' + item.version : 'Optional local runtime'), 'small'),
    item.error ? note(item.error, 'error') : null));
  const market = wrap('panel-body', overviewSources(data.sources, true));
  market.id = 'coverage-sources';
  return [titleBlock('Data & models', 'Import observations, inspect collection coverage and check model readiness.'),
    wrap('settings-grid', importer, collectPanel),
    wrap('block', panel('Marketplace connections', 'Freshness follows the last successful observation, including after a failed run.', [market])),
    wrap('block', panel('Pretrained models', 'Pinned, local inference with explicit downloads.',
      [wrap('panel-body', ...modelRows)]))];
}

const adminCheck = fetch('/api/admin/session').then((response) => response.json()).then(({ authenticated }) => {
  if (authenticated) for (const tool of document.querySelectorAll('[data-admin-tool]')) tool.hidden = false;
  return authenticated;
}).catch(() => false);

async function render() {
  const token = ++pageRequest;
  if (!mode) {
    try { mode = (await request('/api/health')).initial; } catch { mode = 'observed'; }
  }
  const pieces = location.hash.slice(1).split('/');
  const route = Object.hasOwn(segments, pieces[0]) ? pieces[0] : 'overview';
  if (['review', 'data'].includes(route) && !await adminCheck) {
    location.replace('/?view=trends');
    return;
  }
  $('breadcrumb').textContent = segments[route];
  for (const item of document.querySelectorAll('[data-page]')) {
    if (item.dataset.page === (route === 'product' ? 'compare' : route)) item.setAttribute('aria-current', 'page');
    else item.removeAttribute('aria-current');
  }
  banner();
  const root = $('page');
  root.replaceChildren(wrap('panel loading', el('p', route === 'review' && runAI ? 'Retrieving candidates with BGE-M3…' : 'Loading ' + segments[route].toLowerCase() + '…')));
  try {
    let content;
    if (route === 'overview') content = showOverview(await request('/api/overview'));
    else if (route === 'compare') {
      content = productsView(await request('/api/products?' + new URLSearchParams({ q: chosenSearch, store: chosenStore })), token);
    } else if (route === 'product') {
      const product = await request('/api/products/' + encodeURIComponent(pieces[1]));
      const offerId = product.offers.find((offer) => offer.offerId === pieces[2])?.offerId ?? product.best ?? product.offers[0]?.offerId;
      content = productView(product, await request('/api/offers/' + offerId), token);
    } else if (route === 'review') {
      content = reviewView(await request('/api/matches/review?' + new URLSearchParams({ anchor: reviewAnchor, provider: runAI ? 'ai' : 'baseline' })), token);
    } else content = datasetView(await request('/api/system/status'), token);
    if (token === pageRequest) root.replaceChildren(...content);
  } catch (error) {
    if (token === pageRequest) root.replaceChildren(titleBlock(segments[route], ''), note(error.message, 'error'));
  }
}

for (const item of document.querySelectorAll('[data-icon]')) item.append(icon(item.dataset.icon));
setupNavigation({ monitor: true });
setupPreferences();
for (const next of ['demo', 'observed']) $(next + '-mode').addEventListener('click', () => {
  if (mode === next) return;
  mode = next;
  reviewAnchor = chosenSearch = chosenStore = '';
  period = null;
  runAI = false;
  history.replaceState(null, '', modeParam + mode + '#overview');
  void render();
});
window.addEventListener('hashchange', () => { window.scrollTo(0, 0); void render(); });
void render();
