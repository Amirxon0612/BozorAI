import { createServer } from 'node:http';

export const loopback = '127.0.0.1';

export function sendError(response, status, message) {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify({ error: message }));
}

export function listenLocal(port, label, handle, onReady) {
  const server = createServer(async (incoming, outgoing) => {
    try {
      const authority = incoming.headers.host;
      const localPort = incoming.socket.localPort;
      if (authority !== loopback + ':' + localPort && authority !== 'localhost:' + localPort) {
        return sendError(outgoing, 421, 'Open the local app through localhost.');
      }
      const origin = 'http://' + authority;
      if (!incoming.url?.startsWith('/') || incoming.url.startsWith('//')) {
        return sendError(outgoing, 400, 'Invalid path.');
      }
      const url = new URL(incoming.url, origin);
      if (url.origin !== origin) return sendError(outgoing, 400, 'Invalid path.');
      await handle(incoming, outgoing, url);
    } catch (error) {
      console.error(error.message);
      if (outgoing.headersSent) outgoing.destroy();
      else sendError(outgoing, 500, 'Local request failed.');
    }
  });
  server.listen(port, loopback, () => {
    onReady?.();
    console.log(label + ' · http://' + loopback + ':' + server.address().port);
  });
  return server;
}
