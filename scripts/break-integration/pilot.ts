import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';
import {
  createRandom,
  createTableGeometry,
  TABLE_7FT,
  createTopologyRack,
} from '../../packages/core/src';
import { createSupportRack } from '../../packages/core/src/supportRack';
import { breakProfile } from '../../packages/game/src/breakProfiles';
import { physicalSeed } from '../sbp2/run';
import { matchingDistance } from '../lib/break-metrics';
import { runCase } from './run';

const [name = 'LN-support-015', count = '8', first = '50001', scenario = 'strong'] =
  process.argv.slice(2);
const n = Number(count),
  start = Number(first);
if (
  !Number.isInteger(n) ||
  n < 1 ||
  n > 128 ||
  !Number.isInteger(start) ||
  start < 1 ||
  (start <= 41000 && start + n > 40001)
)
  throw Error('Bounded, non-reserved seed range required');
const config = structuredClone(
  breakProfile(name.startsWith('HC') ? 'CAB-HC-B2' : 'CAB-LN-B2').config,
);
if (name.includes('material') && config)
  Object.assign(config, {
    restitutionVariation: 0.03,
    stiffnessVariation: 0.025,
    ballFriction: 0.05,
    frictionVariation: 0.15,
  });
const spread = Number(name.match(/support-(\d+)/)?.[1] ?? '15') / 100;
const files = [
  'scripts/break-integration/run.ts',
  'scripts/break-integration/pilot.ts',
  'packages/core/src/supportRack.ts',
  'packages/game/src/breakProfiles.ts',
];
const hash = (s: string | Uint8Array) => createHash('sha256').update(s).digest('hex');
const sources = files.map((file) => ({ file, sha: hash(fs.readFileSync(file)) }));
const identity = { name, config, spread, scenario, sources };
const fingerprint = hash(JSON.stringify(identity));
const dir = `docs/retomada-p0-03/pilot-${fingerprint.slice(0, 12)}`;
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(`${dir}/manifest.json`, JSON.stringify(identity, null, 2));
const table = createTableGeometry(TABLE_7FT);
const results: ReturnType<typeof runCase>[] = [];
for (let i = start; i < start + n; i++) {
  const file = `${dir}/${i}.json.gz`;
  if (fs.existsSync(file)) {
    results.push(JSON.parse(gunzipSync(fs.readFileSync(file)).toString()));
    continue;
  }
  const rack =
    name === 'LN-B2'
      ? createTopologyRack(table, createRandom(101), physicalSeed(i))
      : createSupportRack(table, createRandom(101), physicalSeed(i), spread);
  const result = runCase(name, i, scenario, true, { ...rack, config });
  fs.writeFileSync(`${file}.pending`, gzipSync(JSON.stringify(result)));
  fs.renameSync(`${file}.pending`, file);
  results.push(result);
  console.log(
    JSON.stringify({
      name,
      seed: i,
      passed: result.passed,
      gates: result.gates,
      failure: result.failure,
      seconds: result.elapsedSeconds,
      ratio: result.episode?.ratio,
      H: result.spatial.entropy,
      B: result.spatial.concentration,
      captures: result.captures.length,
    }),
  );
  if (!result.passed) throw Error('Physical failure; stop expansion, preserve seed');
}
const distances: number[] = [];
for (let i = 0; i < results.length; i++)
  for (let j = 0; j < i; j++) {
    const values = [0.5, 1, 1.5].map((t) => {
      const points = (r: ReturnType<typeof runCase>) =>
        r.snapshots.find((f) => f.time === t)!.positions.map((p) => ({ x: p[0]!, y: p[1]! }));
      return matchingDistance(points(results[i]!), points(results[j]!), true) / 57.15;
    });
    distances.push(values.reduce((s, v) => s + v, 0) / 3);
  }
distances.sort((a, b) => a - b);
const summary = {
  identity,
  fingerprint,
  dir,
  n,
  start,
  perceptual: {
    pairs: distances.length,
    minD: distances[0],
    medianD: distances[Math.floor(distances.length / 2)],
    fractionAboveD: distances.filter((d) => d > 1).length / distances.length,
    thresholds: { minimumD: 0.5, medianD: 2, fractionAboveD: 0.95 },
    passed:
      distances.length > 0 &&
      distances[0]! > 0.5 &&
      distances[Math.floor(distances.length / 2)]! > 2 &&
      distances.filter((d) => d > 1).length / distances.length > 0.95,
  },
  meanH: results.reduce((s, r) => s + r.spatial.entropy, 0) / n,
  meanB: results.reduce((s, r) => s + r.spatial.concentration, 0) / n,
  maxCenterDisplacementMm: Math.max(
    ...results.flatMap((r) => r.geometry.slots.map((p) => Math.hypot(p.dx, p.dy))),
  ),
};
fs.writeFileSync(`${dir}/summary-${start}-${n}.json`, JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary));
