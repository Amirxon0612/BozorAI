import { build } from 'esbuild';
import { mkdir, copyFile, cp } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const directory = new URL('./', import.meta.url);
const source = new URL('src/', directory);
const dist = new URL('dist/', directory);

await mkdir(dist, { recursive: true });
await Promise.all([
  build({ absWorkingDir: fileURLToPath(directory), bundle: true, entryPoints: ['src/app.js', 'src/shop.js', 'src/analyst.js'],
    outdir: 'dist', platform: 'browser', format: 'esm', target: 'es2022' }),
  ...['app.webmanifest', 'bozorai-192.png', 'bozorai-512.png', 'index.html', 'style.css', 'shop.html', 'shop.css', 'tokens.css', 'monitor-theme.css', 'LICENSE-lucide.txt',
    'analyst.html', 'analyst.css', 'inter.css', 'workspace.css']
    .map((name) => copyFile(new URL(name, source), new URL(name, dist))),
  cp(new URL('fonts/', source), new URL('fonts/', dist), { recursive: true }),
  cp(new URL('stores/', source), new URL('stores/', dist), { recursive: true }),
]);
console.log('Built the local BozorAI frontend.');
