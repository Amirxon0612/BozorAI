import { cities, loadCatalog, sources } from './catalog.mjs';
import { validateObservation, collectSource } from './market.mjs';
import { cityIndex, productHistory } from './analytics.mjs';
import { matchProducts, modelBenchmark } from './matching.mjs';
import { openStore } from './store.mjs';
import { verifiedCaptures } from './verified-captures.mjs';

const halfHour = 30 * 60_000;
const quoteFreshMs = 2 * halfHour;
const response = (body, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });

export function createApp(assets) {
  let initializing;
  function init(store, targets) {
    initializing ??= store.save(verifiedCaptures.flatMap((row) => {
      const target = targets.find((item) => item.id === row.target);
      const source = sources.find((item) => item.id === row.source);
      const valid = target && validateObservation(row, target, source);
      return valid ? [valid] : [];
    })).catch((error) => {
      initializing = null;
      throw error;
    });
    return initializing;
  }

  async function refresh(env, renderer) {
    const targets = loadCatalog(env);
    const db = openStore(env.DB);
    await init(db, targets);
    if (!(await db.claim(crypto.randomUUID(), Date.now(), halfHour))) return false;
    const inputs = await Promise.all(sources.map((source) => collectSource(source, targets, env, renderer)));
    await db.save(inputs.flatMap((input) => input.rows), inputs.map((input) => input.status));
    return true;
  }

  return {
    refresh,
    async fetch(request, env, renderer) {
      const route = new URL(request.url);
      if (request.method === 'GET' && Object.hasOwn(assets, route.pathname)) {
        const [type, content] = assets[route.pathname];
        return new Response(content, { headers: { 'content-type': type, 'cache-control': 'no-cache',
          'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
          'content-security-policy': "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'" } });
      }
      if (!route.pathname.startsWith('/api/')) return new Response('Not found', { status: 404 });
      try {
        if (request.method === 'POST' && route.pathname === '/api/refresh') {
          if (request.headers.get('origin') && request.headers.get('origin') !== route.origin) return response({ error: 'Origin' }, 403);
          const updated = await refresh(env, renderer);
          return response({ updated, intervalMinutes: 30 });
        }
        if (request.method === 'POST' && route.pathname === '/api/captures') {
          if (!env.CAPTURE_TOKEN || request.headers.get('authorization') !== 'Bearer ' + env.CAPTURE_TOKEN) return response({ error: 'Authorization required' }, 401);
          const body = await request.text();
          if (body.length > 120_000) return response({ error: 'Payload too large' }, 413);
          let observations;
          try { ({ observations } = JSON.parse(body)); } catch { return response({ error: 'Invalid JSON' }, 400); }
          if (!Array.isArray(observations) || !observations.length || observations.length > 100) return response({ error: 'Expected 1–100 observations' }, 400);
          const targets = loadCatalog(env);
          const rows = observations.map((value) => {
            const target = targets.find((item) => item.id === value?.target);
            const source = sources.find((item) => item.id === target?.source);
            return target && validateObservation({ ...value, kind: 'verified_cart' }, target, source);
          });
          if (rows.some((row) => !row?.city || !row.evidence)) return response({ error: 'An exact SKU, city, observed cart total and evidence are required' }, 400);
          await openStore(env.DB).save(rows);
          return response({ accepted: rows.length });
        }
        if (request.method !== 'GET') return response({ error: 'Method' }, 405);
        if (route.pathname === '/api/match') {
          const a = route.searchParams.get('a')?.trim().slice(0, 200);
          const b = route.searchParams.get('b')?.trim().slice(0, 200);
          return a && b ? response(matchProducts(a, b)) : response({ error: 'Two titles are required' }, 400);
        }
        if (route.pathname !== '/api/state') return response({ error: 'Not found' }, 404);
        const city = cities.find((item) => item.id === route.searchParams.get('city')) ?? cities[0];
        const targets = loadCatalog(env);
        const db = openStore(env.DB);
        await init(db, targets);
        const { rows, statuses } = await db.read();
        const validRows = rows.filter((row) => targets.some((item) => row.target === item.id && row.sku === item.sku && row.url === item.url));
        const products = targets.map((target) => productHistory(validRows, target, city.id));
        return response({
          cities, city, products, index: cityIndex(validRows, targets, city.id),
          regions: cities.map((item) => {
            const index = cityIndex(validRows, targets, item.id);
            const point = index.series.filter((day) => day.totalIndex != null).at(-1);
            return { ...item, date: point?.day ?? null, total: point?.total ?? null,
              coverage: index.todayCoverage, comparable: index.todayComparable };
          }),
          sources: sources.map((source) => ({
            ...source,
            status: statuses.find((status) => status.source === source.id) ?? null,
            lastObservation: validRows.filter((row) => row.source === source.id).map((row) => row.observedAt).sort().at(-1) ?? null,
          })),
          benchmark: modelBenchmark,
          freshnessMinutes: quoteFreshMs / 60_000,
          updatedAt: statuses.map((status) => status.checkedAt).sort().at(-1) ?? null,
          timestamp: new Date().toISOString(),
        });
      } catch (error) {
        console.error('BozorAI API error', error.message);
        return response({ error: 'Server ma’lumotlarni yuklay olmadi.' }, 500);
      }
    },
  };
}
