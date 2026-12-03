import { createWorkbench } from './src/workbench.mjs';
import { sendError } from '../shared/http.mjs';

const maxBody = 1_048_576;

export function createApi(env = process.env) {
  const app = createWorkbench(env);
  return {
    start: app.startWatchlist,
    close: app.close,
    async handle(incoming, outgoing, url) {
      if (!url.pathname.startsWith('/api/')) return sendError(outgoing, 404, 'Not found.');
      const options = { method: incoming.method, headers: incoming.headers };
      if (incoming.method === 'POST') {
        if (Number(incoming.headers['content-length']) > maxBody) {
          return sendError(outgoing, 413, 'File exceeds 1 MB.');
        }
        const chunks = [];
        let size = 0;
        for await (const chunk of incoming.iterator({ destroyOnReturn: false })) {
          size += chunk.length;
          if (size > maxBody) {
            outgoing.setHeader('connection', 'close');
            return sendError(outgoing, 413, 'File exceeds 1 MB.');
          }
          chunks.push(chunk);
        }
        options.body = Buffer.concat(chunks);
      }
      const result = await app.handle(new Request(url, options));
      outgoing.writeHead(result.status, Object.fromEntries(result.headers));
      outgoing.end(Buffer.from(await result.arrayBuffer()));
    },
  };
}
