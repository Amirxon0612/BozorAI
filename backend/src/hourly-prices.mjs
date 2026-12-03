const hour = 3_600_000;
const cycleKey = 'hourly-price-cycle-v1';

export function hourlyPrices(db, shop, offline = false) {
  let timer, running, stopped = false, nextAt = null;
  const iso = (time) => new Date(time).toISOString();
  const stateKey = (id) => 'hourly-offer-' + id;
  function status(offer, now = Date.now()) {
    const supported = shop.canRefresh(offer);
    const attempt = db.record(stateKey(offer.offerId));
    const failed = attempt?.ok === false && attempt.at >= offer.observedAt;
    return { supported, stale: Boolean(failed || now - Date.parse(offer.observedAt) >= hour),
      lastCheck: [attempt?.at, offer.observedAt].filter(Boolean).sort().at(-1), failed: Boolean(failed) };
  }
  async function cycle() {
    const offers = db.catalog().flatMap((p) => p.offers).filter(shop.canRefresh);
    for (let i = 0; i < offers.length && !stopped; i += 3) {
      await Promise.all(offers.slice(i, i + 3).map(async (offer) => {
        const at = iso(Date.now());
        let ok = false;
        try { ok = Boolean(await shop.refresh(offer, () => !stopped)); } catch { /* Keep the previous reading. */ }
        if (!stopped) db.setRecord(stateKey(offer.offerId), { at, ok });
      }));
    }
  }
  function run() {
    if (offline || stopped) return;
    if (running) return running;
    const start = Date.now();
    nextAt = iso(start + hour);
    running = cycle().then(() => { if (!stopped) db.setRecord(cycleKey, { started: iso(start) }); })
      .finally(() => { running = null; });
    return running;
  }
  function schedule(delay) {
    nextAt = iso(Date.now() + delay);
    timer = setTimeout(async () => {
      try { await run(); } catch (error) { console.error('Hourly collection:', error.message); }
      if (!stopped) schedule(Math.max(1000, Date.parse(nextAt) - Date.now()));
    }, delay).unref();
  }
  return {
    status, scheduleInfo: () => ({ enabled: !offline && !stopped, nextAt, running: Boolean(running) }),
    start() {
      if (timer || offline || stopped) return;
      const last = Date.parse(db.record(cycleKey)?.started);
      schedule(Number.isFinite(last) ? Math.min(hour, Math.max(0, last + hour - Date.now())) : 0);
    },
    run,
    close() { stopped = true; clearTimeout(timer); nextAt = null; },
  };
}
