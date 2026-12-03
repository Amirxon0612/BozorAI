import { fileURLToPath } from 'node:url';
import { createApi } from './http.mjs';
import { listenLocal } from '../shared/http.mjs';

// Keep existing .env paths and SQLite files relative to the repository root.
process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const api = createApi();
const port = Number(process.env.BOZORAI_API_PORT ?? 4175);
const server = listenLocal(port, 'BozorAI backend', api.handle, api.start);
const close = () => server.close(api.close);
process.once('SIGINT', close);
process.once('SIGTERM', close);
