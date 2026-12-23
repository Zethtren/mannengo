import { build } from 'esbuild';
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const at = (...p) => join(root, ...p);
const dist = at('extension', 'dist');

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

const common = { bundle: true, target: 'es2022', logLevel: 'warning', sourcemap: false };
const entries = [
  { in: 'src/background/index.ts', out: 'background.js', format: 'iife' },
  { in: 'src/content/main.ts', out: 'content.js', format: 'iife' },
  { in: 'src/content/youtube-main-world.ts', out: 'youtube-main-world.js', format: 'iife' },
  { in: 'src/options/index.ts', out: 'options/index.js', format: 'esm' },
  { in: 'src/popup/index.ts', out: 'popup/index.js', format: 'esm' },
  // optional entries: built only when their source exists
  { in: 'src/media/audio-worklet.ts', out: 'audio-worklet.js', format: 'iife', optional: true },
];
for (const e of entries) {
  if (e.optional && !existsSync(at(e.in))) continue;
  await build({ ...common, entryPoints: [at(e.in)], outfile: join(dist, e.out), format: e.format });
}

const copy = (from, to) => { if (existsSync(from)) { mkdirSync(dirname(to), { recursive: true }); cpSync(from, to, { recursive: true }); } };
copy(at('extension/manifest.json'), join(dist, 'manifest.json'));
copy(at('extension/icons'), join(dist, 'icons'));
copy(at('src/shared/theme.css'), join(dist, 'theme.css'));
copy(at('src/options/index.html'), join(dist, 'options/index.html'));
copy(at('src/popup/index.html'), join(dist, 'popup/index.html'));
copy(at('src/options/options.css'), join(dist, 'options/options.css'));
copy(at('src/popup/popup.css'), join(dist, 'popup/popup.css'));
copy(at('data/dict'), join(dist, 'dict'));
for (const f of ['LICENSE', 'NOTICE.md', 'THIRD_PARTY_LICENSES.txt']) copy(at(f), join(dist, f)); // must travel with the app
if (existsSync(at('src/content'))) {
  for (const f of readdirSync(at('src/content')).filter((f) => f.endsWith('.css'))) copy(at('src/content', f), join(dist, f));
}
console.log('built extension/dist');
