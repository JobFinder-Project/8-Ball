import type { Run } from '../sbp2/run';
import { matchingDistance } from '../lib/break-metrics';
import { spatialMetrics } from '../lib/break-metrics';
import { createTableGeometry, TABLE_7FT, type Ball } from '../../packages/core/src';
const table = createTableGeometry(TABLE_7FT);
const mean = (x: number[]) => x.reduce((s, v) => s + v, 0) / (x.length || 1);
// The historical recorder assigns through a callback, outside TS flow analysis.
const episodeStates = (r: Run) =>
  (r.episodeEnd as { states: Run['initial'] } | null | undefined)?.states;
/** Temporal bins avoid mistaking public pair iteration order for impact order. */
export function contactSignature(r: Run) {
  const groups = new Map<number, Set<string>>();
  for (const trace of r.contacts) {
    if (trace.time > r.firstTime + 0.02) continue;
    const tick = Math.round((trace.time - r.firstTime) * 1e6);
    const group = groups.get(tick) ?? new Set<string>();
    for (const p of trace.contacts) {
      const a = r.slotById[p.a]!,
        b = p.b === null ? null : r.slotById[p.b]!;
      group.add(b === null ? `${a}:wall` : `${Math.min(a, b)}:${Math.max(a, b)}`);
    }
    groups.set(tick, group);
  }
  return (
    [...groups]
      .sort(([a], [b]) => a - b)
      .map(([, pairs]) => [...pairs].sort().join('+'))
      .join('>') || 'none'
  );
}
export function interval(x: number[]) {
  if (x.length < 2)
    return {
      n: x.length,
      mean: x.length ? x[0]! : null,
      lo: null,
      hi: null,
      sd: null,
      method: 'insufficient sample for mean CI',
    };
  const m = mean(x),
    n = x.length,
    variance = x.reduce((s, v) => s + (v - m) ** 2, 0) / Math.max(1, n - 1);
  const critical = n >= 16 ? 2.131 : n >= 8 ? 2.447 : n >= 4 ? 3.182 : 12.706;
  const margin = critical * Math.sqrt(variance / Math.max(1, n));
  return {
    n,
    mean: m,
    lo: m - margin,
    hi: m + margin,
    sd: Math.sqrt(variance),
    method: 'conservative Student-t 95%',
  };
}
export function wilson(k: number, n: number) {
  if (!n) return { n, k, p: null, lo: null, hi: null };
  const z = 1.959964,
    p = k / n,
    denominator = 1 + (z * z) / n,
    center = (p + (z * z) / (2 * n)) / denominator;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / denominator;
  return { n, k, p, lo: center - half, hi: center + half };
}
export function additional(runs: Run[], baseline: Run[]) {
  const bySeed = new Map(baseline.map((r) => [r.seed, r]));
  const metrics = (r: Run) => ({
    B: Math.abs(2 * r.spatial.rackHalf - 1),
    H: r.spatial.entropy,
    cluster: r.spatial.clustered,
    crossed: r.crossed,
  });
  const pairs = runs.filter((r) => {
    const b = bySeed.get(r.seed);
    return (
      b &&
      r.input.angle === b.input.angle &&
      r.input.power === b.input.power &&
      r.input.spin.x === b.input.spin.x &&
      r.input.spin.y === b.input.spin.y &&
      r.input.cuePosition.x === b.input.cuePosition.x &&
      r.input.cuePosition.y === b.input.cuePosition.y
    );
  });
  const paired = Object.fromEntries(
    ['B', 'H', 'cluster', 'crossed'].map((key) => [
      key,
      interval(
        pairs.map(
          (r) =>
            metrics(r)[key as keyof ReturnType<typeof metrics>] -
            metrics(bySeed.get(r.seed)!)[key as keyof ReturnType<typeof metrics>],
        ),
      ),
    ]),
  );
  const bins = (rs: Run[]) =>
    Array.from({ length: 16 }, (_, n) => {
      const group = rs.filter((r) => r.final.filter((b) => b.slot > 0 && b.active).length === n);
      return { active: n, ...interval(group.map((r) => r.spatial.clustered)) };
    }).filter((g) => g.n);
  const pots = runs.map((r) => r.captures.filter((p) => p.id !== 0).length);
  const outcomes = runs.map((r) => r.outcome);
  const conditionedCurrent = bins(runs),
    conditionedBaseline = bins(baseline);
  const common = conditionedCurrent.flatMap((c) => {
    const b = conditionedBaseline.find((b) => b.active === c.active);
    return b && c.n >= 2 && b.n >= 2
      ? [{ active: c.active, current: c, baseline: b, difference: c.mean! - b.mean! }]
      : [];
  });
  const trajectories = [0.5, 1, 1.5].map((time) => {
    const same: number[] = [],
      reflected: number[] = [],
      anonymous: number[] = [];
    const stride = Math.max(1, Math.ceil((runs.length * (runs.length - 1)) / 2 / 10000));
    let pair = 0;
    for (let i = 0; i < runs.length; i++)
      for (let j = 0; j < i; j++) {
        if (pair++ % stride) continue;
        const points = (r: Run) =>
          (r.frames.find((f) => f.time + 1e-8 >= time)?.states ?? r.final)
            .filter((b) => b.slot > 0)
            .sort((a, b) => a.slot - b.slot);
        const a = points(runs[i]!),
          b = points(runs[j]!);
        same.push(mean(a.map((p, k) => Math.hypot(p.x - b[k]!.x, p.y - b[k]!.y))));
        reflected.push(mean(a.map((p, k) => Math.hypot(p.x - b[k]!.x, p.y - (991 - b[k]!.y)))));
        anonymous.push(matchingDistance(a, b));
      }
    const descriptive = (x: number[]) => ({
      ...interval(x),
      lo: null,
      hi: null,
      method: 'descriptive correlated pairs; no inferential CI',
    });
    return {
      time,
      pairs: same.length,
      sameSlot: descriptive(same),
      reflected: descriptive(reflected),
      anonymous: descriptive(anonymous),
      fractionBelow1D: mean(same.map((v) => Number(v < 57.15))),
      fractionBelow2D: mean(same.map((v) => Number(v < 114.3))),
    };
  });
  const exit = Array.from({ length: 15 }, (_, i) => {
    const values = runs.flatMap((r) => episodeStates(r)?.filter((b) => b.slot === i + 1) ?? []);
    const directions = values
      .filter((b) => Math.hypot(b.vx, b.vy) > 1)
      .map((b) => Math.atan2(b.vy, b.vx));
    const resultant = Math.hypot(mean(directions.map(Math.cos)), mean(directions.map(Math.sin)));
    return {
      slot: i + 1,
      speed: interval(values.map((b) => Math.hypot(b.vx, b.vy))),
      directionCount: directions.length,
      circularSD: directions.length
        ? Math.sqrt(Math.max(0, -2 * Math.log(Math.max(1e-12, resultant))))
        : null,
    };
  });
  const immediate = runs.flatMap((r) => {
    const states = episodeStates(r);
    return states ? [spatialMetrics(states as unknown as Ball[], table)] : [];
  });
  const contactCounts = new Map<string, number>();
  for (const r of runs) {
    const signature = contactSignature(r);
    contactCounts.set(signature, (contactCounts.get(signature) ?? 0) + 1);
  }
  return {
    contactSequences: {
      windowSeconds: 0.02,
      simultaneousBinSeconds: 1e-6,
      unique: contactCounts.size,
      mostCommon: [...contactCounts]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10)
        .map(([signature, count]) => ({ signature, count })),
      limitation: 'Exact binned contact order; not a perceptual diversity criterion.',
    },
    immediate: {
      B: interval(immediate.map((m) => Math.abs(2 * m.rackHalf - 1))),
      H: interval(immediate.map((m) => m.entropy)),
      cluster: interval(immediate.map((m) => m.clustered)),
    },
    individualB: interval(runs.map((r) => metrics(r).B)),
    paired,
    conditionalClustering: {
      current: conditionedCurrent,
      baseline: conditionedBaseline,
      comparableStrata: common,
    },
    trajectories,
    exit,
    K0: wilson(pots.filter((k) => k === 0).length, runs.length),
    K1: wilson(pots.filter((k) => k === 1).length, runs.length),
    K2plus: wilson(pots.filter((k) => k >= 2).length, runs.length),
    scratch: wilson(runs.filter((r) => r.captures.some((p) => p.id === 0)).length, runs.length),
    weak: wilson(
      outcomes.filter((o) => o?.foul === 'weak-break' || o?.foul === 'no-contact').length,
      runs.length,
    ),
    continues: wilson(outcomes.filter((o) => o?.continuesTurn).length, runs.length),
    temporal: [0.05, 0.1, 0.25, 0.5, 1].map((offset) => ({
      offset,
      preCaptureB: interval(
        runs.flatMap(
          (r) =>
            r.temporal
              ?.filter((f) => f.offset === offset && f.beforeCapture)
              .map((f) => Math.abs(2 * f.spatial.rackHalf - 1)) ?? [],
        ),
      ),
      postCaptureB: interval(
        runs.flatMap(
          (r) =>
            r.temporal
              ?.filter((f) => f.offset === offset && !f.beforeCapture)
              .map((f) => Math.abs(2 * f.spatial.rackHalf - 1)) ?? [],
        ),
      ),
      B: interval(
        runs.flatMap(
          (r) =>
            r.temporal
              ?.filter((f) => f.offset === offset)
              .map((f) => Math.abs(2 * f.spatial.rackHalf - 1)) ?? [],
        ),
      ),
      H: interval(
        runs.flatMap(
          (r) => r.temporal?.filter((f) => f.offset === offset).map((f) => f.spatial.entropy) ?? [],
        ),
      ),
      beforeCapture: runs.filter((r) =>
        r.temporal?.some((f) => f.offset === offset && f.beforeCapture),
      ).length,
    })),
  };
}
