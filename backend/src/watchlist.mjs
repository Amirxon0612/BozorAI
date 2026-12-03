const recordKey = 'shop-watchlist-v1';
const validId = (id) => typeof id === 'string' && /^[a-f0-9]{24}$/.test(id);
const freshMs = 60 * 60 * 1000;

export function createWatchlist(db, refreshOffer) {
  const storage = () => db.record(recordKey) ?? [];
  function row(saved, now) {
    const offer = db.history(saved.offerId).at(-1);
    const product = db.productForOffer(saved.offerId);
    if (!offer || !product) return null;
    const fresh = now - Date.parse(offer.observedAt) <= freshMs;
    return {
      ...saved, title: offer.title, store: offer.store, url: offer.url,
      price: offer.price, currency: offer.currency, stock: offer.stock, observedAt: offer.observedAt,
      fresh, reached: fresh && offer.stock === 'in_stock' && offer.price != null &&
        saved.target != null && offer.price <= saved.target,
      history: '/monitor?mode=observed#product/' + product + '/' + saved.offerId,
    };
  }
  const list = (now = Date.now()) => storage().map((saved) => row(saved, now)).filter(Boolean);
  let refreshing;
  let timer;
  let stopped = false;
  function refresh(targetsOnly = false) {
    if (refreshing) return refreshing;
    const entries = storage().filter((entry) => !targetsOnly || entry.target != null);
    refreshing = (async () => {
      let checked = 0;
      let skipped = 0;
      for (let index = 0; index < entries.length && !stopped; index += 2) {
        const result = await Promise.allSettled(entries.slice(index, index + 2)
          .map(({ offerId }) => refreshOffer(db.history(offerId).at(-1), () => !stopped)));
        for (const reading of result) {
          if (reading.status === 'fulfilled' && reading.value) checked++;
          else skipped++;
        }
      }
      return { items: stopped ? [] : list(), checked, skipped };
    })().finally(() => { refreshing = null; });
    return refreshing;
  }
  return {
    list,
    save({ offerId, target }) {
      if (!validId(offerId)) throw new Error('Taklif identifikatori noto‘g‘ri.');
      const offer = db.history(offerId).at(-1);
      if (!offer || offer.currency !== 'UZS' || offer.provenance !== 'collected' || offer.city) {
        throw new Error('Ushbu taklifni saqlab bo‘lmadi.');
      }
      if (target !== undefined && target !== null && (!Number.isSafeInteger(target) || target < 100 || target > 1e14)) {
        throw new Error('Maqsad narxini so‘mda kiriting.');
      }
      const entries = storage();
      const previous = entries.find((entry) => entry.offerId === offerId);
      if (!previous && entries.length >= 20) throw new Error('Kuzatuv ro‘yxatida 20 ta taklif saqlash mumkin.');
      const updated = { offerId, target: target === undefined ? previous?.target ?? null : target,
        savedAt: previous?.savedAt ?? new Date().toISOString() };
      db.setRecord(recordKey, [updated, ...entries.filter((entry) => entry.offerId !== offerId)]);
      return list();
    },
    remove(offerId) {
      if (!validId(offerId)) throw new Error('Taklif identifikatori noto‘g‘ri.');
      db.setRecord(recordKey, storage().filter((item) => item.offerId !== offerId));
      return list();
    },
    refresh: () => refresh(),
    start() {
      timer ??= setInterval(() => void refresh(true).catch((error) => console.error('Watchlist refresh:', error.message)), 15 * 60_000).unref();
    },
    close() { stopped = true; clearInterval(timer); },
  };
}
