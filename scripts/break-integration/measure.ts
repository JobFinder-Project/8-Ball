import fs from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import {
  createRandom,
  createTableGeometry,
  TABLE_7FT,
  createTopologyRack,
} from '../../packages/core/src';
import { createSupportRack } from '../../packages/core/src/supportRack';
import { assembleBreak, breakProfile, isBreakProfile } from '../../packages/game/src/breakProfiles';
import { runCase } from './run';
import { canonical, hash } from '../sbp3/identity';

const [profileId = 'LAB-LN-SUPPORT', sourceDir, count = '32', scenario = 'strong'] =
  process.argv.slice(2);
if (
  !isBreakProfile(profileId) ||
  !sourceDir ||
  !Number.isInteger(Number(count)) ||
  Number(count) < 1 ||
  Number(count) > 32
)
  throw Error('Explicit profile, source assembly directory and bounded count required');
const rows: { seed: string }[] = JSON.parse(
  gunzipSync(fs.readFileSync(`${sourceDir}/assemblies.json.gz`)).toString(),
);
const walk = (dir: string): string[] =>
  fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((e) =>
      e.isDirectory()
        ? walk(`${dir}/${e.name}`)
        : e.name.endsWith('.ts')
          ? [`${dir}/${e.name}`]
          : [],
    );
const sources = ['packages/core/src', 'packages/game/src']
  .flatMap(walk)
  .concat([
    'scripts/break-integration/measure.ts',
    'scripts/break-integration/run.ts',
    'scripts/lib/break-metrics.ts',
    'scripts/cue-recoil/state.ts',
    'scripts/sbp2/run.ts',
  ])
  .sort()
  .map((file) => ({ file, sha256: hash(fs.readFileSync(file)) }));
const profile = breakProfile(profileId);
const identity = {
  schema: 1,
  sources,
  profile,
  scenario,
  seeds: rows.map((r) => r.seed),
  sourceDir,
};
const fingerprint = hash(canonical(identity));
const dir = `docs/retomada-p0-03/measured-${profileId}-${fingerprint.slice(0, 12)}`;
fs.mkdirSync(dir, { recursive: true });
if (!fs.existsSync(`${dir}/manifest.json`)) {
  fs.writeFileSync(`${dir}/manifest.json`, JSON.stringify(identity, null, 2));
  // Exact source archive allows replay even after formatting or future edits.
  fs.writeFileSync(
    `${dir}/sources.json.gz`,
    gzipSync(JSON.stringify(sources.map((s) => ({ ...s, text: fs.readFileSync(s.file, 'utf8') })))),
  );
}
const table = createTableGeometry(TABLE_7FT);
for (let index = 0; index < Number(count); index++) {
  const seed = rows[index]!.seed;
  const file = `${dir}/${String(index + 1).padStart(3, '0')}.json.gz`;
  if (fs.existsSync(file)) continue;
  const rack =
    profile.geometry === 'support'
      ? createSupportRack(table, createRandom(101), seed, profile.spread)
      : createTopologyRack(
          table,
          createRandom(101),
          seed,
          profile.geometry === 'B2' ? { opening: 0.025, jitter: 0.025 } : { opening: 0, jitter: 0 },
        );
  if (profile.geometry === 'legacy') {
    rack.balls = assembleBreak(table, 'standard', seed).balls;
    const objects = rack.balls
      .filter((b) => b.id !== 0)
      .sort((a, b) => a.physicalSlot! - b.physicalSlot!);
    rack.geometry.slots = objects.map((b, i) => ({
      slot: b.physicalSlot!,
      id: b.id,
      x: b.x,
      y: b.y,
      dx: b.x - rack.geometry.slots[i]!.x,
      dy: b.y - rack.geometry.slots[i]!.y,
    }));
    rack.geometry.gaps = objects.flatMap((a, i) =>
      objects.slice(i + 1).map((b, j) => ({
        a: i + 1,
        b: i + j + 2,
        gap: Math.hypot(a.x - b.x, a.y - b.y) - 57.15,
        nominalNeighbor:
          Math.abs(rack.geometry.gaps.find((p) => p.a === i + 1 && p.b === i + j + 2)!.gap) < 1e-8,
      })),
    );
    rack.geometry.exactEdges = rack.geometry.gaps
      .filter((p) => Math.abs(p.gap) <= 1e-9)
      .map(({ a, b }) => [a, b]);
  }
  const result = runCase(profileId, index + 1, scenario, true, {
    ...rack,
    physicalSeed: seed,
    config: profile.config,
  });
  const record = { fingerprint, seed, sourceDir, index, profile, result };
  fs.writeFileSync(`${file}.pending`, gzipSync(JSON.stringify(record)));
  fs.renameSync(`${file}.pending`, file);
  process.stdout.write(
    JSON.stringify({
      dir,
      index: index + 1,
      passed: result.passed,
      failure: result.failure,
      gates: result.gates,
      ratio: result.episode?.ratio,
    }) + '\n',
  );
  if (!result.passed) throw Error('Physical gate failure, no reroll or expansion');
}
process.stdout.write(JSON.stringify({ dir, completed: Number(count), fingerprint }) + '\n');
