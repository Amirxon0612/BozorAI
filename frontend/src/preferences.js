import { icon } from './icons.js';

const prefix = 'bozorai:';
function read(key) {
  try { return localStorage.getItem(prefix + key); } catch { return null; }
}
function write(key, value) {
  try { localStorage.setItem(prefix + key, value); } catch {}
}
export function setupPreferences() {
  const root = document.documentElement;
  const density = document.querySelector('[data-density-toggle]');
  function update() {
    root.dataset.theme = 'light';
    root.dataset.density = read('density') ?? 'comfortable';
    const compact = root.dataset.density === 'compact';
    if (density) {
      density.setAttribute('aria-pressed', String(compact));
      density.replaceChildren(icon('density'));
    }
  }
  density?.addEventListener('click', () => { write('density', root.dataset.density === 'compact' ? 'comfortable' : 'compact'); update(); });
  window.addEventListener('storage', update);
  update();
}
