import assets from './backend/src/assets.mjs';
import { createApp } from './backend/src/server.mjs';

const app = createApp(assets);

export default {
  fetch(request, env) { return app.fetch(request, env); },
  scheduled(_event, env, context) { context.waitUntil(app.refresh(env)); },
};
