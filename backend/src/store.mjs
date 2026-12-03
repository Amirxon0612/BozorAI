const INSERT = 'INSERT INTO observations (target, city, observed, day, payload) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING';
const SET_STATUS = 'INSERT INTO source_status (source, checked, payload) VALUES (?, ?, ?) ON CONFLICT(source) DO UPDATE SET checked = excluded.checked, payload = excluded.payload WHERE source_status.checked <= excluded.checked';
const CLAIM = 'INSERT INTO refresh_lease (id, until_ms, token) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET until_ms = excluded.until_ms, token = excluded.token WHERE refresh_lease.until_ms <= ?';
const dayFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tashkent', year: 'numeric', month: '2-digit', day: '2-digit' });

export function dayOf(date) {
  return dayFormatter.format(new Date(date));
}

export function openStore(db) {
  return {
    async claim(token, now, interval) {
      const result = await db.prepare(CLAIM).bind(now + interval, token, now).run();
      return Boolean(result.meta?.changes);
    },
    async save(rows, statuses = []) {
      const writes = [
        ...rows.map((row) => db.prepare(INSERT).bind(row.target, row.city ?? '', row.observedAt, dayOf(row.observedAt), JSON.stringify(row))),
        ...statuses.map((status) => db.prepare(SET_STATUS).bind(status.source, status.checkedAt, JSON.stringify(status))),
      ];
      if (writes.length) await db.batch(writes);
    },
    async read(days = 90) {
      const since = dayOf(Date.now() - days * 86_400_000);
      const recent = db.prepare(`SELECT payload FROM (
        SELECT payload, ROW_NUMBER() OVER (PARTITION BY target, city, day ORDER BY observed DESC) AS n
        FROM observations WHERE day >= ?
      ) WHERE n = 1`).bind(since);
      const baseline = db.prepare(`SELECT payload FROM (
        SELECT payload, ROW_NUMBER() OVER (PARTITION BY target, city ORDER BY observed ASC) AS n
        FROM observations
      ) WHERE n = 1`);
      const statuses = db.prepare('SELECT payload FROM source_status');
      const [a, b, c] = await db.batch([recent, baseline, statuses]);
      const readRows = (query) => (query.results ?? []).map((row) => JSON.parse(row.payload));
      const unique = new Map();
      for (const row of [...readRows(a), ...readRows(b)]) {
        unique.set(JSON.stringify([row.target, row.city, row.observedAt]), row);
      }
      return { rows: [...unique.values()], statuses: readRows(c) };
    },
  };
}
