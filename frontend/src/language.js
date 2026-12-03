import { russian } from './analyst-ru.js';
import { shoppingRussian } from './shop-ru.js';

const storageKey = 'bozorai-analyst-language';
const requested = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('lang');
let stored;
try {
  if (['uz', 'ru'].includes(requested)) localStorage.setItem(storageKey, requested);
  stored = localStorage.getItem(storageKey);
} catch {}
export const lang = (requested ?? stored) === 'ru' ? 'ru' : 'uz';
export const locale = lang === 'ru' ? 'ru-UZ' : 'uz-Latn-UZ';
export const t = (value) => lang === 'ru' && typeof value === 'string' ? shoppingRussian.get(value) ?? russian.get(value) ?? value : value;

export function languageControl() {
  const label = document.createElement('label');
  label.className = 'workspace-language';
  const caption = document.createElement('span');
  caption.textContent = t('Interfeys tili');
  const select = document.createElement('select');
  select.id = 'workspace-language';
  for (const [key, text] of [['uz', 'O‘zbekcha'], ['ru', 'Русский']]) {
    const option = new Option(text, key);
    option.lang = key; select.append(option);
  }
  select.value = lang;
  select.addEventListener('change', () => {
    const url = new URL(location.href);
    url.searchParams.set('lang', select.value);
    try { localStorage.setItem(storageKey, select.value); } catch {}
    location.assign(url);
  });
  label.append(caption, select);
  return label;
}

export function translateMarkup(root) {
  if (lang !== 'ru') return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const raw = node.nodeValue, trimmed = raw.trim();
    if (trimmed && t(trimmed) !== trimmed) node.nodeValue = raw.replace(trimmed, t(trimmed));
  }
  for (const node of root.querySelectorAll('[aria-label],[placeholder],[title]')) {
    for (const attr of ['aria-label', 'placeholder', 'title']) {
      if (node.hasAttribute(attr)) node.setAttribute(attr, t(node.getAttribute(attr)));
    }
  }
}
