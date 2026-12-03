const ids = new Map(Object.entries({
  asaxiy: 'asaxiy', olcha: 'olcha', mediapark: 'mediapark', idea: 'idea', 'uzum market': 'uzum', uzum: 'uzum',
  texnomart: 'texnomart', openshop: 'openshop', 'alif shop': 'alifshop', alifshop: 'alifshop', mionline: 'mionline',
  wildberries: 'wildberries', wb: 'wildberries', ozon: 'ozon', amazon: 'amazon', yandex: 'yandex', 'market yandex go': 'yandex',
}));

export function storeMark(name, source = name) {
  const mark = document.createElement('span');
  mark.className = 'store-mark';
  mark.setAttribute('aria-hidden', 'true');
  const id = ids.get(String(source).toLowerCase()) ?? ids.get(String(name).toLowerCase());
  const fallback = () => { mark.textContent = String(name || '·').slice(0, 2).toUpperCase(); };
  if (!id) fallback();
  else {
    const image = document.createElement('img');
    image.alt = '';
    image.src = '/stores/' + id + '.png';
    image.addEventListener('error', fallback, { once: true });
    mark.append(image);
  }
  return mark;
}
