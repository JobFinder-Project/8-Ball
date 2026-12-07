import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
const root = path.resolve(import.meta.dirname, '..');
const walk = (d) =>
  fs
    .readdirSync(d, { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const files = ['packages/core/src', 'packages/game/src', 'packages/protocol/src']
  .flatMap((d) => walk(path.join(root, d)))
  .sort();
const hash = createHash('sha256');
for (const file of files) hash.update(path.relative(root, file)).update(fs.readFileSync(file));
await build({
  absWorkingDir: root,
  entryPoints: { server: 'apps/server/src/main.ts', worker: 'apps/server/src/worker.ts' },
  outdir: 'apps/server/dist',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  external: ['ws'],
  sourcemap: true,
  define: { __ENGINE_HASH__: JSON.stringify(hash.digest('hex')) },
});
