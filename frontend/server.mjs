import { request } from 'node:http';
import { listenLocal, loopback, sendError } from '../shared/http.mjs';
import { serveFrontend } from './http.mjs';

const port = Number(process.env.BOZORAI_FRONTEND_PORT ?? 4174);
const apiPort = Number(process.env.BOZORAI_API_PORT ?? 4175);
const apiOrigin = 'http://' + loopback + ':' + apiPort;

const server = listenLocal(port, 'BozorAI frontend', (incoming, outgoing, url) => {
  if (serveFrontend(incoming, outgoing, url)) return;
  if (!url.pathname.startsWith('/api/')) return sendError(outgoing, 404, 'Not found.');

  const origin = incoming.headers.origin;
  const browserSite = incoming.headers['sec-fetch-site'];
  if (incoming.method === 'POST' && (browserSite === 'cross-site' || origin && origin !== url.origin)) {
    return sendError(outgoing, 403, 'Local origin is required.');
  }
  const headers = {};
  for (const name of ['accept', 'content-type', 'content-length', 'cookie', 'sec-fetch-site']) {
    if (incoming.headers[name] !== undefined) headers[name] = incoming.headers[name];
  }
  if (origin) headers.origin = origin === url.origin ? apiOrigin : origin;
  const upstream = request(apiOrigin + url.pathname + url.search, { method: incoming.method, headers }, (response) => {
    const { connection, 'keep-alive': keepAlive, 'transfer-encoding': transferEncoding, ...headers } = response.headers;
    outgoing.writeHead(response.statusCode, headers);
    response.on('error', () => outgoing.destroy());
    response.pipe(outgoing);
  });
  upstream.on('error', () => {
    incoming.resume();
    if (outgoing.headersSent) outgoing.destroy();
    else if (!outgoing.destroyed) sendError(outgoing, 502, 'BozorAI backend is unavailable.');
  });
  incoming.on('error', () => upstream.destroy());
  outgoing.on('close', () => upstream.destroy());
  incoming.pipe(upstream);
});

const close = () => server.close();
process.once('SIGINT', close);
process.once('SIGTERM', close);
