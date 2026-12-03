export function monitoredProducts(mode) {
  try {
    const ids = JSON.parse(localStorage.getItem('bozorai:monitored:' + mode));
    return Array.isArray(ids) ? ids : [];
  } catch { return []; }
}

export function saveMonitored(mode, id, remove = false) {
  const ids = new Set(monitoredProducts(mode));
  if (remove) ids.delete(id); else ids.add(id);
  localStorage.setItem('bozorai:monitored:' + mode, JSON.stringify([...ids]));
}
