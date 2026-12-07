import type { Run } from './run';
import { matchingDistance } from '../lib/break-metrics';
const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / (xs.length || 1);
const sd = (xs: number[]) => Math.sqrt(mean(xs.map((x) => (x - mean(xs)) ** 2)));
const distribution = (xs: number[]) => ({
  count: xs.length,
  mean: mean(xs),
  sd: sd(xs),
  min: xs.length ? Math.min(...xs) : null,
  max: xs.length ? Math.max(...xs) : null,
});

export function analyze(runs: Run[]) {
  const matrix = Array.from({ length: 15 }, () => Array<number>(6).fill(0));
  const joint = Array.from({ length: 15 }, () => Array<number>(15).fill(0));
  const histogram = [0, 0, 0, 0],
    commonHistogram = [0, 0, 0, 0];
  const sequences: Record<string, number> = {};
  for (const r of runs) {
    const pots = r.captures.filter((p) => p.id !== 0);
    histogram[Math.min(3, pots.length)]!++;
    commonHistogram[Math.min(3, pots.filter((p) => p.id !== 8).length)]!++;
    for (const p of pots) matrix[p.slot - 1]![p.pocket]!++;
    for (const a of pots) for (const b of pots) joint[a.slot - 1]![b.slot - 1]!++;
    // Capture ordering within the same 1 ms step is public ID iteration, NOT dynamics.
    const groups = new Map<number, string[]>();
    for (const p of pots) {
      const tick = Math.round(p.time * 1000);
      groups.set(tick, [...(groups.get(tick) ?? []), `${p.slot}:${p.pocket}`]);
    }
    const key = [...groups.values()].map((g) => g.sort().join('+')).join('>') || 'none';
    sequences[key] = (sequences[key] ?? 0) + 1;
  }
  for (const row of [...matrix, ...joint])
    row.forEach((x, i) => {
      row[i] = x / runs.length;
    });
  const slots = Array.from({ length: 15 }, (_, s) => {
    const captures = runs.flatMap((r) => r.captures.filter((p) => p.slot === s + 1));
    const exits = runs
      .map((r) =>
        r.frames.find((f) => f.time >= r.firstTime + 0.01)?.states.find((b) => b.slot === s + 1),
      )
      .filter((b) => !!b);
    const angles = exits.map((b) => Math.atan2(b.vy, b.vx));
    const angleMean = Math.atan2(mean(angles.map(Math.sin)), mean(angles.map(Math.cos)));
    return {
      slot: s + 1,
      probability: captures.length / runs.length,
      times: distribution(captures.map((p) => p.time)),
      speeds: distribution(captures.map((p) => p.speed)),
      entryAngles: captures.map((p) => p.audit.entryAngle),
      exitSpeed: distribution(exits.map((b) => Math.hypot(b.vx, b.vy))),
      exitAngleMean: angleMean,
      exitAngleSD: Math.sqrt(
        mean(angles.map((a) => Math.atan2(Math.sin(a - angleMean), Math.cos(a - angleMean)) ** 2)),
      ),
    };
  });
  const firstContacts = runs.map((r) => {
    const c = r.contacts.find((c) => c.solver !== 'cushion')!;
    // The recorder assigns this from a callback; TS infers null at its return.
    // Historical logs can also lack the field, so keep this adapter nullable.
    const episodeEnd = r.episodeEnd as { states: Run['initial'] } | null | undefined;
    // Soft traces are emitted once per pair at handover. Their timestamps mark
    // activation, not separate rigid solver groups. Aggregate that one episode.
    const soft = c.solver === 'compliant';
    const contacts = soft
      ? r.contacts.filter((p) => p.solver === 'compliant').flatMap((p) => p.contacts)
      : c.contacts;
    return {
      seed: r.seed,
      time: c.time,
      solver: c.solver,
      approachMeaning: soft ? 'local contact activation' : 'rigid group pre-solve',
      pairs: contacts.length,
      initiallyResting: soft ? null : contacts.filter((p) => Math.abs(p.approach) < 1e-7).length,
      restingZeroTarget: soft
        ? null
        : contacts.filter((p) => Math.abs(p.approach) < 1e-7 && p.target === 0).length,
      iterations: c.iterations,
      attempts: c.attempts,
      residual: c.residual,
      energyBefore: c.energyBefore,
      energyAfter: c.energyAfter,
      impulses: contacts.map((p) => ({
        a: r.slotById[p.a],
        b: p.b === null ? null : r.slotById[p.b],
        j: p.normalImpulse,
        jt: p.tangentImpulse,
        approach: p.approach,
        e: p.restitution,
        target: p.target,
      })),
      rowTransfer: Array.from({ length: 5 }, (_, row) => {
        const states =
          c.states ??
          episodeEnd?.states ??
          r.frames.find((f) => f.time >= r.firstTime)?.states ??
          [];
        const members = states.filter(
          (b) => b.slot >= 1 + (row * (row + 1)) / 2 && b.slot <= ((row + 1) * (row + 2)) / 2,
        );
        return {
          row,
          energy: members.reduce((s, b) => s + b.energy, 0),
          px: members.reduce((s, b) => s + b.vx, 0),
          py: members.reduce((s, b) => s + b.vy, 0),
        };
      }),
    };
  });
  const similarity = [0.25, 0.5, 1, 1.5, 3].map((time) => {
    const same: number[] = [],
      anonymous: number[] = [];
    for (let a = 0; a < runs.length; a++)
      for (let b = 0; b < a; b++) {
        const frame = (r: Run) =>
          (r.frames.find((f) => f.time + 1e-8 >= time)?.states ?? r.final)
            .filter((p) => p.slot > 0)
            .sort((p, q) => p.slot - q.slot);
        const aa = frame(runs[a]!),
          bb = frame(runs[b]!);
        same.push(mean(aa.map((p, i) => Math.hypot(p.x - bb[i]!.x, p.y - bb[i]!.y))));
        anonymous.push(matchingDistance(aa, bb));
      }
    return {
      time,
      sameSlot: distribution(same),
      anonymous: distribution(anonymous),
      sameSlotBelow2D: mean(same.map((x) => Number(x < 114.3))),
    };
  });
  return {
    variant: runs[0]!.variant,
    count: runs.length,
    seeds: [runs[0]!.seed, runs.at(-1)!.seed],
    histogram,
    commonHistogram,
    probabilityAtLeast2: (histogram[2]! + histogram[3]!) / runs.length,
    eight: runs.filter((r) => r.captures.some((p) => p.id === 8)).length,
    scratch: runs.filter((r) => r.captures.some((p) => p.id === 0)).length,
    matrix,
    joint,
    slots,
    sequences: Object.entries(sequences).sort((a, b) => b[1] - a[1]),
    firstContacts,
    similarity,
    spatial: Object.fromEntries(
      ['entropy', 'concentration', 'rackHalf', 'clustered', 'occupied', 'meanDistance'].map((k) => [
        k,
        mean(runs.map((r) => (r.spatial as unknown as Record<string, number>)[k]!)),
      ]),
    ),
    crossed: mean(runs.map((r) => r.crossed)),
    meanPots: mean(runs.map((r) => r.captures.filter((p) => p.id !== 0).length)),
    escapeCaptures: runs.flatMap((r) =>
      r.captures.filter((p) => p.audit.escape).map((p) => ({ seed: r.seed, ...p })),
    ),
    maxGain: Math.max(...runs.map((r) => r.maxGain)),
    allSettled: runs.every((r) => r.settled),
    allFinite: runs.every((r) => r.finite),
    compliant: runs.some((r) => r.compliant)
      ? {
          duration: distribution(runs.map((r) => r.compliant!.elapsed)),
          maxPenetration: Math.max(...runs.map((r) => r.compliant!.maxPenetration)),
          maxRelativeEnergyGain: Math.max(
            ...runs.map((r) => r.compliant!.maxEnergyGain / r.compliant!.initialEnergy),
          ),
          maxRelativeResidualElastic: Math.max(
            ...runs.map((r) => r.compliant!.residualElastic / r.compliant!.initialEnergy),
          ),
        }
      : null,
  };
}
