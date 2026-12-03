import { createApi } from './backend/http.mjs';
import { serveFrontend } from './frontend/http.mjs';
import { listenLocal } from './shared/http.mjs';

const port = Number(process.env.PORT || 4174);
const api = createApi();
const server = listenLocal(port, 'BozorAI', (incoming, outgoing, url) => {
  if (serveFrontend(incoming, outgoing, url)) return;
  return api.handle(incoming, outgoing, url);
}, api.start);

const close = () => server.close(api.close);
process.once('SIGINT', close);
process.once('SIGTERM', close);
