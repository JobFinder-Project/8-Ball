import fs from 'node:fs';
import { gunzipSync } from 'node:zlib';
import {
  BALL_DIAMETER as D,
  type Ball,
  createRandom,
  createTableGeometry,
  TABLE_7FT,
} from '../../packages/core/src';
import { createSupportRack } from '../../packages/core/src/supportRack';
import { matchingDistance } from '../lib/break-metrics';
import { canonical, hash } from '../sbp3/identity';
import type { runCase } from './run';
type Result = ReturnType<typeof runCase>;
const root = 'docs/retomada-p0-03';
const load = (file: string) =>
  JSON.parse(
    file.endsWith('.gz')
      ? gunzipSync(fs.readFileSync(file)).toString()
      : fs.readFileSync(file, 'utf8'),
  );
// Superseded observer batch: legacy x-sort mislabeled physical rows. Keep raw
// evidence; use its explicitly repaired, fully rerun batch instead, not selected seeds.
const excludedBatches = [
  {
    dir: 'measured-standard-a29084b22832',
    reason:
      'Legacy diagnostic slots were sorted by tiny intra-row x changes; corrected full eight-case batch, no outcome-based exclusion',
  },
];
const dirs = fs
  .readdirSync(root)
  .filter((f) => f.startsWith('measured-') && !excludedBatches.some((e) => e.dir === f));
const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
const dist = (xs: number[]) => {
  const a = xs.filter(Number.isFinite).sort((a, b) => a - b);
  return {
    n: a.length,
    min: a[0],
    median: a[Math.floor((a.length - 1) / 2)],
    mean: mean(a),
    p95: a[Math.floor((a.length - 1) * 0.95)],
    max: a.at(-1),
  };
};
const point = (a: number[][]) => a.map((p) => ({ x: p[0]!, y: p[1]! }));
function perceptual(rows: { snapshots: { time: number; positions: number[][] }[] }[], width = 991) {
  const values: number[] = [],
    reflected: number[] = [];
  const at: Record<string, number[]> = { '.5': [], '1': [], '1.5': [] };
  for (let i = 0; i < rows.length; i++)
    for (let j = 0; j < i; j++) {
      const costs: number[] = [],
        mirrors: number[] = [];
      for (const t of [0.5, 1, 1.5]) {
        const a = point(rows[i]!.snapshots.find((f) => f.time === t)!.positions);
        const b = point(rows[j]!.snapshots.find((f) => f.time === t)!.positions);
        const cost = matchingDistance(a, b, true) / D;
        costs.push(cost);
        at[t === 0.5 ? '.5' : String(t)]!.push(cost);
        mirrors.push(
          matchingDistance(
            a,
            b.map((p) => ({ x: p.x, y: width - p.y })),
            true,
          ) / D,
        );
      }
      values.push(mean(costs));
      reflected.push(Math.min(mean(costs), mean(mirrors)));
    }
  return {
    anonymousD: dist(values),
    reflectedD: dist(reflected),
    byTimeD: Object.fromEntries(Object.entries(at).map(([k, a]) => [k, dist(a)])),
    fractionAboveD: values.filter((v) => v > 1).length / values.length,
    belowHalfD: values.filter((v) => v <= 0.5).length,
    passed:
      values.length > 0 &&
      Math.min(...values) > 0.5 &&
      dist(values).median! > 2 &&
      values.filter((v) => v > 1).length / values.length > 0.95,
    definition:
      'Arithmetic mean of RMS-Hungarian at .5/1/1.5 seconds, 15 object centers including captured endpoints; identities ignored; pair samples correlated',
  };
}
const table = createTableGeometry(TABLE_7FT);
const datasets: {
  dir: string;
  profile: string;
  n: number;
  results: Result[];
  [key: string]: unknown;
}[] = [];
for (const dir of dirs) {
  const files = fs
    .readdirSync(`${root}/${dir}`)
    .filter((f) => /^\d+\.json.gz$/.test(f))
    .sort();
  if (!files.length) continue;
  const records = files.map((f) => load(`${root}/${dir}/${f}`));
  const results: Result[] = records.map((r) => r.result);
  const currentGeometryIdentical = records.every(
    (r) =>
      r.profile.geometry !== 'support' ||
      canonical(
        createSupportRack(table, createRandom(101), r.seed, r.profile.spread).geometry.slots.map(
          ({ slot, x, y }) => ({ slot, x, y }),
        ),
      ) ===
        canonical((r.result as Result).geometry.slots.map(({ slot, x, y }) => ({ slot, x, y }))),
  );
  const overlap = (balls: Ball[]) => {
    const active = balls.filter((b) => b.active);
    return Math.max(
      0,
      ...active.flatMap((a, i) =>
        active.slice(i + 1).map((b) => D - Math.hypot(a.x - b.x, a.y - b.y)),
      ),
    );
  };
  const perSeed = results.map((r) => ({
    seed: r.physicalSeed,
    passed: r.passed,
    H: r.spatial.entropy,
    B: r.spatial.concentration,
    clustering: r.spatial.clustered,
    active: r.spatial.n,
    captures: r.captures,
    recoil: r.episode?.ratio,
    maxRecoilMm: r.maxRecoilX,
    rear: r.rear,
    returned: r.returned,
    second: r.second,
    sequence: r.sequence,
    finalCue: r.final,
    finalOverlapMm: overlap(r.finalAll),
    firstRailTime: r.firstRailTime,
    endpointVelocityRms: r.episode
      ? Math.sqrt(mean(r.episode.endAll.map((b) => b.vx * b.vx + b.vy * b.vy)))
      : null,
  }));
  const commonPreRail = Math.max(
    0,
    Math.min(0.17, ...results.map((r) => (r.firstRailTime ?? Infinity) - 0.01)),
  );
  const preRailCosts: number[] = [],
    endVelocityCosts: number[] = [];
  for (let i = 0; i < results.length; i++)
    for (let j = 0; j < i; j++) {
      const points = (r: Result) =>
        [...r.trajectory]
          .reverse()
          .find((f) => f.time <= commonPreRail)!
          .positions.filter((p) => p[0] !== 0)
          .map((p) => ({ x: p[1]!, y: p[2]! }));
      preRailCosts.push(matchingDistance(points(results[i]!), points(results[j]!), true) / D);
      const a = results[i]!.episode?.endAll.filter((b) => b.id !== 0).sort(
        (a, b) => a.physicalSlot! - b.physicalSlot!,
      );
      const b = results[j]!.episode?.endAll.filter((b) => b.id !== 0).sort(
        (a, b) => a.physicalSlot! - b.physicalSlot!,
      );
      if (a && b)
        endVelocityCosts.push(
          Math.sqrt(mean(a.map((p, k) => (p.vx - b[k]!.vx) ** 2 + (p.vy - b[k]!.vy) ** 2))),
        );
    }
  const scenario = results[0]!.scenario;
  datasets.push({
    dir,
    profile: records[0].profile.id,
    n: results.length,
    scenario,
    results,
    perSeed,
    currentGeometryIdentical,
    perceptual: scenario === 'strong' ? perceptual(results) : null,
    meanH: mean(perSeed.map((r) => r.H)),
    meanB: mean(perSeed.map((r) => r.B)),
    clusteringByN: Object.fromEntries(
      [...new Set(perSeed.map((r) => r.active))]
        .sort()
        .map((n) => [n, dist(perSeed.filter((r) => r.active === n).map((r) => r.clustering))]),
    ),
    captureHistogram: [0, 1, 2, 3].map(
      (k) =>
        results.filter((r) =>
          k < 3
            ? r.captures.filter((c) => c.id !== 0).length === k
            : r.captures.filter((c) => c.id !== 0).length >= 3,
        ).length,
    ),
    recoil: dist(perSeed.map((r) => r.recoil!)),
    rearCount: perSeed.filter((r) => r.rear).length,
    sequenceCount: perSeed.filter((r) => r.sequence).length,
    energyGain: dist(results.map((r) => r.maxGain)),
    ledgerResidual: dist(results.map((r) => r.maxResidual)),
    momentumError: dist(results.map((r) => r.episode?.momentumError ?? 0)),
    angularError: dist(results.map((r) => r.episode?.angularError ?? 0)),
    finalOverlap: dist(perSeed.map((r) => r.finalOverlapMm)),
    maxCenterDisplacementMm: Math.max(
      ...results.flatMap((r) => r.geometry.slots.map((p) => Math.hypot(p.dx, p.dy))),
    ),
    uniqueGeometries: new Set(
      results.map((r) => hash(canonical(r.geometry.slots.map(({ x, y }) => [x, y])))),
    ).size,
    uniqueContactGraphs: new Set(results.map((r) => canonical(r.geometry.exactEdges))).size,
    commonPreRailSeconds: commonPreRail,
    preRailD: dist(preRailCosts),
    episodeVelocityDifferenceMmS: dist(endVelocityCosts),
    episodeMs: dist(results.map((r) => (r.compliant?.elapsed ?? 0) * 1000)),
  });
}
const online = fs
  .readdirSync(root)
  .filter((d) => d.startsWith('online-') && fs.existsSync(`${root}/${d}/summary.json`))
  .map((dir) => {
    const summary = load(`${root}/${dir}/summary.json`);
    const jobs = fs
      .readdirSync(`${root}/${dir}`)
      .filter((f) => /^shot-\d+\.json.gz$/.test(f))
      .map((f) => load(`${root}/${dir}/${f}`));
    const snapshots = jobs.map((r) => ({
      snapshots: [0.5, 1, 1.5].map((time) => {
        const world = r.result.frames.find((f: { time: number }) => f.time === time).world;
        return {
          time,
          positions: world.balls.filter((b: Ball) => b.id !== 0).map((b: Ball) => [b.x, b.y]),
        };
      }),
    }));
    const numeric = datasets.find((d) => d.profile === summary.profile && d.n === 32);
    const comparison = numeric
      ? jobs
          .map((job) => {
            const ref = numeric.results.find((r) => r.physicalSeed === job.initial.seed);
            if (!ref) return null;
            const maxPositionDifferenceMm = Math.max(
              ...[0.5, 1, 1.5].flatMap((time) => {
                const frame = job.result.frames.find(
                  (f: { time: number }) => f.time === time,
                ).world;
                const positions = ref.snapshots.find((f) => f.time === time)!.positions;
                return frame.balls
                  .filter((b: Ball) => b.id !== 0)
                  .sort((a: Ball, b: Ball) => a.physicalSlot! - b.physicalSlot!)
                  .map((b: Ball, i: number) =>
                    Math.hypot(b.x - positions[i]![0]!, b.y - positions[i]![1]!),
                  );
              }),
            );
            return { seed: job.initial.seed, maxPositionDifferenceMm };
          })
          .filter(Boolean)
      : [];
    const tableId = jobs[0]?.initial.tableId;
    return {
      ...summary,
      tableId,
      perceptual: perceptual(snapshots, tableId === '9ft' ? 1270 : 991),
      comparison,
      maximumWorkerCoreDifferenceMm: comparison.length
        ? Math.max(...comparison.map((r) => r!.maxPositionDifferenceMm))
        : null,
    };
  });
const output = {
  generated: new Date().toISOString(),
  datasets: datasets.map(({ results: _results, ...rest }) => rest),
  online,
  excludedBatches,
  thresholds: { minimumD: 0.5, medianD: 2, fractionAboveD: 0.95 },
  caveats: [
    'Exploratory samples, not approval or a measured distribution of real breaks',
    'Pilot seed choices and variants were explored before evaluation; pair distances are correlated',
    'Seven-foot geometry before/after wedge-roundoff repair is compared exactly; no relabeling counted as new physics',
    'Observer runs replay the same authoritative seeds and are not additional independent matches',
  ],
};
fs.writeFileSync(`${root}/comparison.json`, JSON.stringify(output, null, 2));
process.stdout.write(
  JSON.stringify({
    datasets: output.datasets.map((d) => ({
      profile: d.profile,
      n: d.n,
      perceptual: d.perceptual,
      sameGeometry: d.currentGeometryIdentical,
    })),
    online: online.map((o) => ({
      dir: o.dir,
      error: o.maximumWorkerCoreDifferenceMm,
      perceptual: o.perceptual,
    })),
  }),
);
