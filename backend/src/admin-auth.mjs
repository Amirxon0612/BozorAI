import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const name = 'bozorai_admin';
const lifetime = 8 * 60 * 60 * 1000;
const attemptWindow = 60_000;
const digest = (value) => createHash('sha256').update(value).digest();
const cookie = (token, age) => name + '=' + token + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' + age;
const response = (body, status = 200, headers = {}) => Response.json(body, { status, headers: { 'cache-control': 'no-store', ...headers } });

export function createAdminAuth(env) {
  const username = env.BOZORAI_ADMIN_USERNAME || 'admin';
  const password = env.BOZORAI_ADMIN_PASSWORD;
  const salt = randomBytes(16);
  const configured = typeof password === 'string' && password.length >= 12 && password.length <= 256;
  const expected = configured ? scryptSync(password, salt, 32) : null;
  const sessions = new Map();
  let failures = [];
  const token = (request) => (request.headers.get('cookie') ?? '').match(/(?:^|;\s*)bozorai_admin=([a-f0-9]{64})(?:;|$)/)?.[1];
  const authenticated = (request) => {
    const id = token(request);
    const expiry = sessions.get(id);
    if (!expiry) return false;
    if (expiry > Date.now()) return true;
    sessions.delete(id);
    return false;
  };
  async function handle(request, path) {
    if (request.headers.get('sec-fetch-site') === 'cross-site') return response({ error: 'Mahalliy sahifadan foydalaning.' }, 403);
    if (request.method === 'GET' && path === 'session') return response({ authenticated: authenticated(request), configured });
    if (request.method === 'POST' && path === 'logout') {
      sessions.delete(token(request));
      return response({ ok: true }, 200, { 'set-cookie': cookie('', 0) });
    }
    if (request.method !== 'POST' || path !== 'login') return response({ error: 'Sahifa topilmadi.' }, 404);
    if (!configured) return response({ error: 'Administrator paroli sozlanmagan.' }, 503);
    if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') return response({ error: 'JSON kutilmoqda.' }, 415);
    const input = await request.json().catch(() => null);
    const now = Date.now();
    failures = failures.filter((time) => now - time < attemptWindow);
    if (failures.length >= 5) return response({ error: 'Keyinroq qayta urinib ko‘ring.' }, 429, { 'retry-after': '60' });
    const validInput = typeof input?.username === 'string' && input.username.length <= 128 &&
      typeof input.password === 'string' && input.password.length <= 256;
    const passwordMatches = timingSafeEqual(scryptSync(validInput ? input.password : '', salt, 32), expected);
    const usernameMatches = timingSafeEqual(digest(validInput ? input.username : ''), digest(username));
    if (!(validInput && usernameMatches && passwordMatches)) {
      failures.push(now);
      return response({ error: 'Login yoki parol xato.' }, 401);
    }
    failures = [];
    sessions.delete(token(request));
    for (const [id, expiry] of sessions) if (expiry <= now) sessions.delete(id);
    if (sessions.size >= 32) sessions.delete(sessions.keys().next().value);
    const id = randomBytes(32).toString('hex');
    sessions.set(id, now + lifetime);
    return response({ authenticated: true }, 200, { 'set-cookie': cookie(id, lifetime / 1000) });
  }
  return { authenticated, handle };
}
