import fs from 'node:fs';
import { createHash } from 'node:crypto';
const root = 'docs/retomada-p0-03';
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const baseline = JSON.parse(fs.readFileSync(`${root}/baseline.json`, 'utf8'));
const allowed = new Set([
  'apps/server/src/main.ts',
  'apps/server/src/manager.ts',
  'apps/web/src/Lobby.tsx',
  'apps/web/src/game/GameController.ts',
  'apps/web/src/game/cabBreak.ts',
  'apps/web/src/main.tsx',
  'packages/game/src/MatchController.ts',
  'packages/game/src/snapshot.ts',
  'packages/game/src/timeline.ts',
  'scripts/cab/profiles.ts',
  'scripts/break-integration/preserve.mjs',
]);
const changed = baseline.files.filter(
  (r) => !fs.existsSync(r.file) || hash(fs.readFileSync(r.file)) !== r.sha256,
);
const unexpected = changed.filter((r) => !allowed.has(r.file));
const indexPreserved = hash(fs.readFileSync('.git/index')) === baseline.indexSha256;
const protectedFiles = baseline.files.filter(
  (r) =>
    r.file.startsWith('packages/core/') ||
    r.file.startsWith('apps/web/src/render/') ||
    r.file.startsWith('apps/web/src/network/') ||
    ['README.md', 'docs/roadmap.md', 'docs/fisica.md'].includes(r.file),
);
const protectedPreserved = protectedFiles.every((r) => hash(fs.readFileSync(r.file)) === r.sha256);
const result = {
  at: new Date().toISOString(),
  indexPreserved,
  protectedPreserved,
  protectedFiles: protectedFiles.length,
  unexpected,
  modifiedExisting: changed.map((r) => r.file),
  baselineFiles: baseline.files.length,
};
fs.writeFileSync(`${root}/preservation.json`, JSON.stringify(result, null, 2));
process.stdout.write(JSON.stringify(result) + '\n');
if (!indexPreserved || !protectedPreserved || unexpected.length)
  throw Error('Preservation failure');
