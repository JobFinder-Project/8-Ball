import fs from 'node:fs';
import {
  createRandom,
  createTableGeometry,
  TABLE_7FT,
  BALL_DIAMETER as D,
  BALL_RADIUS as R,
  BreakPhysicsContext,
} from '../../packages/core/src';
import { createSupportRack } from '../../packages/core/src/supportRack';
import {
  advanceCompliant,
  createCompliantEpisode,
} from '../../packages/core/src/physics/compliant';
import { kineticEnergy } from '../../packages/core/src/physics/energy';
import { breakProfile } from '../../packages/game/src/breakProfiles';
import { physicalSeed } from '../sbp2/run';
const table = createTableGeometry(TABLE_7FT);
const run = (seed: number, h: number, labels = 101, reflect = false, reverse = false) => {
  const { balls } = createSupportRack(table, createRandom(labels), physicalSeed(seed));
  balls[0]!.x = table.footSpot.x - D;
  balls[0]!.vx = 8793.99;
  balls[0]!.ux = 515.025;
  if (reflect)
    for (const b of balls) {
      b.y = table.spec.width - b.y;
      b.vy *= -1;
      b.uy *= -1;
      b.side *= -1;
    }
  const config = breakProfile('LAB-LN-SUPPORT').config;
  if (!config) throw Error('Missing config');
  const context = new BreakPhysicsContext(balls, physicalSeed(seed), config);
  const p = () => balls.reduce((s, b) => [s[0]! + b.vx, s[1]! + b.vy], [0, 0]);
  const l = () => balls.reduce((s, b) => s + b.x * b.vy - b.y * b.vx + 0.4 * R * b.side, 0);
  const before = { p: p(), l: l(), e: kineticEnergy(balls) };
  const episode = createCompliantEpisode(
    reverse ? [...balls].reverse() : balls,
    context,
    0,
    8793.99,
    {},
    h,
  );
  while (!episode.finished) advanceCompliant(episode, 0.001);
  const result = {
    seed,
    h,
    labels,
    reflect,
    reverse,
    elapsed: episode.elapsed,
    substeps: episode.substeps,
    momentum: Math.hypot(p()[0]! - before.p[0]!, p()[1]! - before.p[1]!) / 8793.99,
    angular: Math.abs(l() - before.l) / (8793.99 * table.spec.length),
    gain: episode.maxEnergyGain / before.e,
    closure:
      Math.abs(
        kineticEnergy(balls) - before.e + episode.normalDissipation + episode.tangentialDissipation,
      ) / before.e,
    handover: episode.handoverGeometricPenetration,
    elastic: episode.residualElastic,
    velocity: balls
      .sort((a, b) => a.physicalSlot! - b.physicalSlot!)
      .flatMap((b) => [b.vx, reflect ? -b.vy : b.vy]),
  };
  return result;
};
const rows = [];
for (const seed of [51001, 51002, 51003, 51004]) {
  const coarse = run(seed, 2e-6),
    nominal = run(seed, 1e-6),
    fine = run(seed, 0.5e-6);
  const controls = [run(seed, 1e-6), run(seed, 1e-6, 202), run(seed, 1e-6, 101, true, true)];
  const error = (a: number[], b: number[]) =>
    Math.max(...a.map((v, i) => Math.abs(v - b[i]!) / 8793.99));
  const row = {
    seed,
    coarse,
    nominal,
    fine,
    controls,
    convergence: error(nominal.velocity, fine.velocity),
    coarseDifference: error(coarse.velocity, nominal.velocity),
    maxControlError: Math.max(...controls.map((c) => error(nominal.velocity, c.velocity))),
  };
  rows.push(row);
  if (
    row.convergence >= 0.001 ||
    row.maxControlError >= 1e-8 ||
    [coarse, nominal, fine, ...controls].some(
      (r) =>
        r.momentum >= 1e-8 ||
        r.angular >= 1e-6 ||
        r.gain >= 1e-6 ||
        r.closure >= 1e-6 ||
        r.handover >= 1e-8 ||
        r.elapsed > 0.01,
    )
  )
    throw Error('Physical gate failed');
}
const report = {
  conditions: rows.length * 6,
  rows,
  maximumConvergence: Math.max(...rows.map((r) => r.convergence)),
  maxControlError: Math.max(...rows.map((r) => r.maxControlError)),
  note: 'Identical admitted geometry, actual all-ball compliant episode, h/h2/h4, deterministic replay, relabeling and reflection/order; no cloth/wall external forces in this isolated fixture',
};
fs.writeFileSync('docs/retomada-p0-03/physical-gates.json', JSON.stringify(report, null, 2));
process.stdout.write(
  JSON.stringify({
    conditions: report.conditions,
    convergence: report.maximumConvergence,
    controls: report.maxControlError,
  }) + '\n',
);
