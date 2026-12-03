import { languageControl } from './language.js';
import { icon } from './icons.js';

const sections = [
  { title: ['Boshlash', 'Start', 'Главная'], items: [
    ['overview', '/', 'grid', 'Bosh sahifa', 'Dashboard', 'Поиск товаров'],
  ] },
  { title: ['Xarid', 'Shopping', 'Покупки'], items: [
    ['search', '/shop', 'search', 'Narx qidirish', 'Find prices', 'Поиск цен'],
    ['catalog', '/shop?view=catalog', 'box', 'Katalog', 'Catalog', 'Каталог'],
    ['discount', '/?view=discount', 'receipt', 'Chegirmani tekshirish', 'Check a discount', 'Проверка скидки'],
    ['deals', '/shop?view=deals', 'down', 'Narxi tushganlar', 'Price drops', 'Снижение цен'],
    ['watchlist', '/shop?view=watchlist', 'bookmark', 'Saqlangan mahsulotlar', 'Watchlist', 'Избранное'],
  ] },
  { title: ['Bozor monitoringi', 'Market monitoring', 'Мониторинг рынка'], items: [
    ['products', '/?view=products', 'layers', 'Kuzatilgan mahsulotlar', 'Tracked products', 'Отслеживаемые товары'],
    ['trends', '/?view=trends', 'trend', 'Narx indeksi', 'Price index', 'Индекс цен'],
    ['compare', '/?view=compare', 'compare', 'Variantlarni solishtirish', 'Compare variants', 'Сравнение вариантов'],
  ] },
  { title: ['Tekshiruv va ma’lumotlar', 'Investigations & data', 'Проверки и данные'], items: [
    ['cases', '/admin?view=cases', 'receipt', 'Tekshiruvlar', 'Investigations', 'Проверки'],
    ['sources', '/admin?view=sources', 'database', 'Manbalar va import', 'Sources & imports', 'Источники и импорт'],
    ['pilot', '/admin?view=pilot&mode=observed', 'compare', 'Pilot va model nazorati', 'Pilot & model checks', 'Пилот и проверка модели'],
  ] },
];

export function setupNavigation({ active, analystRoute, monitor = false, admin = false } = {}) {
  const navigation = document.getElementById('navigation');
  const toggle = document.getElementById('toggle-nav');
  const language = { en: 1, ru: 2 }[document.documentElement.lang] ?? 0;
  const analystViews = new Set(['overview', 'products', 'trends', 'compare', 'discount', 'pilot', 'cases', 'sources']);
  const groups = (admin ? sections.slice(-1) : sections.slice(0, -1)).map(({ title, items }) => {
    const group = document.createElement('div');
    group.className = 'workspace-nav-group';
    const heading = document.createElement('p');
    heading.textContent = title[language];
    group.append(heading);
    for (const [id, href, glyph, ...names] of items) {
      const link = document.createElement('a');
      link.href = analystRoute && analystViews.has(id) ? analystRoute(id) : href;
      link.append(icon(glyph), names[language]);
      if (id === active) link.setAttribute('aria-current', 'page');
      if (id === 'watchlist') {
        link.id = 'nav-watch';
        const count = document.createElement('span');
        count.id = 'watch-count';
        count.className = 'nav-count';
        link.append(count);
      }
      group.append(link);
    }
    return group;
  });
  if (monitor) {
    const tools = navigation.querySelector('[data-monitor-tools]');
    if (tools) groups.push(tools);
  }
  if (!monitor) groups.push(languageControl());
  navigation.replaceChildren(...groups);

  const setOpen = (open) => {
    navigation.classList.toggle('expanded', open);
    toggle.setAttribute('aria-expanded', String(open));
    const names = [['Menyuni ochish', 'Menyuni yopish'], ['Open menu', 'Close menu'], ['Открыть меню', 'Закрыть меню']];
    toggle.setAttribute('aria-label', names[language][Number(open)]);
  };
  setOpen(false);
  toggle.addEventListener('click', () => setOpen(toggle.getAttribute('aria-expanded') !== 'true'));
  navigation.addEventListener('click', (event) => { if (event.target.closest('a')) setOpen(false); });
  navigation.closest('aside').addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || toggle.getAttribute('aria-expanded') !== 'true') return;
    setOpen(false);
    toggle.focus();
  });
}
