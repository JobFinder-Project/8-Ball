import {
  applyCueStrike,
  createPerfectRack,
  createRandom,
  createSimulation,
  createTableGeometry,
  isMoving,
  step,
  TABLE_7FT,
  BreakPhysicsContext,
  BALL_RADIUS,
  BALL_DIAMETER,
  type Ball,
  type ContactTrace,
  type BreakPhysicsConfig,
  createMicroRack,
  ShotRecorder,
  createMatch,
  resolveShot,
} from '../../packages/core/src';
import { createRack } from '../fixtures/rack-v0';
import { spatialMetrics } from '../lib/break-metrics';
import { ballKineticEnergy, kineticEnergy } from '../../packages/core/src/physics/energy';
import { explainCapture } from '../../packages/core/src/physics/pocketAudit';

export const physicalSeed = (seed: number) =>
  Array.from({ length: 8 }, (_, i) =>
    ((seed + i * 0x9e3779b9) >>> 0).toString(16).padStart(8, '0'),
  ).join('');

/** Remove rack rotation before sorting rows. Map keys remain the same moving objects. */
export function geometricSlots(balls: readonly Ball[]) {
  const apex = balls.find((b) => b.id === 1)!,
    eight = balls.find((b) => b.id === 8)!;
  const angle = Math.atan2(eight.y - apex.y, eight.x - apex.x);
  const coordinates = (b: Ball) => {
    const x = b.x - apex.x,
      y = b.y - apex.y;
    return {
      row: Math.round(
        (x * Math.cos(angle) + y * Math.sin(angle)) / ((BALL_DIAMETER * Math.sqrt(3)) / 2),
      ),
      y: -x * Math.sin(angle) + y * Math.cos(angle),
    };
  };
  const ordered = balls
    .filter((b) => b.id !== 0)
    .sort((a, b) => coordinates(a).row - coordinates(b).row || coordinates(a).y - coordinates(b).y);
  return new Map([
    [balls.find((b) => b.id === 0)!, 0],
    ...ordered.map((b, i) => [b, i + 1] as [Ball, number]),
  ]);
}

export function configuration(
  variant: string,
  amplitude = 0.05,
): Partial<BreakPhysicsConfig> | null {
  if (variant === 'V0' || variant === 'V1') return null;
  return {
    restitutionVariation: ['V2', 'V4', 'V5', 'V6', 'V9', 'V10', 'V11'].includes(variant) ? 0.03 : 0,
    ballFriction: ['V3', 'V3n', 'V4', 'V5', 'V6', 'V10', 'V11'].includes(variant) ? 0.05 : 0,
    frictionVariation: variant === 'V3n' ? 0 : 0.15,
    propagatedRestitution: variant === 'V6',
    ...(['V7', 'V8', 'V9', 'V10', 'V11'].includes(variant)
      ? {
          deformable: true,
          stiffnessVariation: variant === 'V7' ? 0 : amplitude,
        }
      : {}),
  };
}

export interface RunExperiment {
  config?: Partial<BreakPhysicsConfig>;
  rack?: 'legacy' | 'micro';
  physicalGap?: number;
  scenario?: string;
}
export function run(
  variant: string,
  seed: number,
  amplitude = 0.05,
  detailed = true,
  experiment?: RunExperiment,
) {
  const table = createTableGeometry(TABLE_7FT);
  const balls =
    experiment?.rack === 'micro'
      ? createMicroRack(table, createRandom(seed), physicalSeed(seed), experiment.physicalGap ?? 0)
      : (variant === 'V0' || experiment?.rack === 'legacy' ? createRack : createPerfectRack)(
          table,
          createRandom(seed),
        );
  const slots = geometricSlots(balls),
    slotById = Object.fromEntries(balls.map((b) => [b.id, slots.get(b)!]));
  const sim = createSimulation(table, balls),
    config = experiment?.config ?? configuration(variant, amplitude);
  if (config) sim.breakPhysics = new BreakPhysicsContext(balls, physicalSeed(seed), config);
  const materials = balls.flatMap((a, i) =>
    balls.slice(i + 1).map((b) => ({
      a: slots.get(a),
      b: slots.get(b),
      ...(sim.breakPhysics?.contact(a, b) ?? {
        restitution: sim.params.ballRestitution,
        friction: 0,
      }),
    })),
  );
  const cue = balls[0]!,
    recorder = new ShotRecorder(false),
    scenario = experiment?.scenario ?? 'strong';
  if (['offset', 'mirror', 'edge'].includes(scenario))
    cue.y =
      scenario === 'edge'
        ? BALL_RADIUS + 1
        : table.headSpot.y + (scenario === 'mirror' ? -170 : 170);
  const input = {
    angle: Math.atan2(table.footSpot.y - cue.y, table.footSpot.x - cue.x),
    power: scenario === 'moderate' ? 0.5 : scenario === 'weak' ? 0.04 : 1,
    spin: scenario === 'spin' ? { x: 0.6, y: -0.5 } : { x: 0, y: 0 },
  };
  if (scenario === 'miss') input.angle += 0.2;
  applyCueStrike(cue, input);
  const distance = new Map(balls.map((b) => [b, 0])),
    crossed = new Set<number>();
  const snapshot = () =>
    balls.map((b) => ({
      id: b.id,
      slot: slots.get(b)!,
      x: b.x,
      y: b.y,
      vx: b.vx,
      vy: b.vy,
      omega: [-b.uy / BALL_RADIUS, b.ux / BALL_RADIUS, b.side / BALL_RADIUS],
      energy: ballKineticEnergy(b),
      active: b.active,
      distance: distance.get(b)!,
    }));
  const initial = snapshot(),
    initialEnergy = kineticEnergy(balls);
  const contacts: (ContactTrace & { group: number; states?: ReturnType<typeof snapshot> })[] = [];
  const captures: {
    time: number;
    id: number;
    slot: number;
    pocket: number;
    x: number;
    y: number;
    vx: number;
    vy: number;
    speed: number;
    order: number;
    previousContacts: number[];
    audit: ReturnType<typeof explainCapture>;
  }[] = [];
  const frames: {
    time: number;
    states: ReturnType<typeof snapshot>;
    activeContacts: number[][];
  }[] = [];
  const native: {
    time: number;
    kinetic: number;
    elastic: number;
    maxPenetration: number;
    contacts: number;
    step: number;
    states?: ReturnType<typeof snapshot>;
  }[] = [];
  const ledger = { cloth: 0, ball: 0, cushion: 0, pocket: 0, 'cue-effect': 0 };
  let firstTime = Infinity,
    maxGain = 0,
    previous = initialEnergy;
  let episodeEnd: { time: number; states: ReturnType<typeof snapshot> } | null = null;
  let lastNativeTime = 0;
  const temporal: {
    offset: number;
    time: number;
    states: ReturnType<typeof snapshot>;
    spatial: ReturnType<typeof spatialMetrics>;
    beforeCapture: boolean;
  }[] = [];
  const offsets = [0.05, 0.1, 0.25, 0.5, 1];
  const events = {
    onContactTrace: (trace: ContactTrace) => {
      if (!episodeEnd && trace.solver !== 'cushion')
        episodeEnd = {
          time: trace.solver === 'compliant' ? lastNativeTime : trace.time,
          states: snapshot(),
        };
      if (!Number.isFinite(firstTime) && trace.solver !== 'cushion') firstTime = trace.time;
      contacts.push({
        ...trace,
        group: contacts.length,
        ...(detailed && trace.time < firstTime + 0.01 ? { states: snapshot() } : {}),
      });
    },
    onBallContact: (a: Ball, b: Ball) => recorder.onBallContact(a, b),
    onCushionContact: (ball: Ball) => recorder.onCushionContact(ball),
    onPocket: (ball: Ball, pocket: (typeof table.pockets)[number]) =>
      recorder.onPocket(ball, pocket),
    onCaptureTrace: (ball: Ball, pocket: (typeof table.pockets)[number], time: number) => {
      captures.push({
        time,
        id: ball.id,
        slot: slots.get(ball)!,
        pocket: pocket.id,
        x: ball.x,
        y: ball.y,
        vx: ball.vx,
        vy: ball.vy,
        speed: Math.hypot(ball.vx, ball.vy),
        order: captures.length + 1,
        previousContacts: contacts
          .filter((c) => c.contacts.some((p) => p.a === ball.id || p.b === ball.id))
          .slice(-5)
          .map((c) => c.group),
        audit: explainCapture(ball, pocket, table),
      });
    },
    onEnergyChange: (source: keyof typeof ledger, delta: number) => {
      ledger[source] += delta;
    },
    onCompliantSample: (sample: {
      time: number;
      kinetic: number;
      elastic: number;
      maxPenetration: number;
      contacts: number;
      step: number;
    }) => {
      lastNativeTime = sample.time;
      firstTime = Math.min(firstTime, sample.time - sample.step);
      if (detailed)
        native.push({
          ...sample,
          ...(native.length < 32 || native.length % 10 === 0 ? { states: snapshot() } : {}),
        });
    },
  };
  let i = 0;
  while (isMoving(balls) && i < 20000) {
    const before = balls.map((b) => ({ x: b.x, y: b.y }));
    step(sim, 0.001, events);
    for (const b of balls) {
      const p = before[b.id]!;
      distance.set(b, distance.get(b)! + Math.hypot(b.x - p.x, b.y - p.y));
      if (b.id && (p.x - table.spec.length / 2) * (b.x - table.spec.length / 2) < 0)
        crossed.add(slots.get(b)!);
    }
    const e = kineticEnergy(balls);
    maxGain = Math.max(maxGain, e - previous);
    previous = e;
    i++;
    const end = episodeEnd as { time: number; states: ReturnType<typeof snapshot> } | null;
    if (
      experiment &&
      end &&
      temporal.length < offsets.length &&
      sim.time + 1e-9 >= end.time + offsets[temporal.length]!
    )
      temporal.push({
        offset: offsets[temporal.length]!,
        time: sim.time,
        states: snapshot(),
        spatial: spatialMetrics(balls, table),
        beforeCapture: captures.length === 0,
      });
    if (i % 50 === 0 || (sim.time < firstTime + 0.03 && sim.time >= firstTime)) {
      const activeContacts: number[][] = [];
      for (let a = 0; a < balls.length; a++)
        for (let b = a + 1; b < balls.length; b++) {
          const ba = balls[a]!,
            bb = balls[b]!;
          if (
            ba.active &&
            bb.active &&
            Math.hypot(ba.x - bb.x, ba.y - bb.y) <= BALL_DIAMETER + 1e-6
          )
            activeContacts.push([slots.get(ba)!, slots.get(bb)!]);
        }
      frames.push({ time: sim.time, states: snapshot(), activeContacts });
    }
  }
  const final = snapshot(),
    spatial = spatialMetrics(balls, table);
  return {
    variant,
    seed,
    physicalSeed: physicalSeed(seed),
    amplitude,
    slotById,
    input: {
      ...input,
      cuePosition: { x: initial[0]!.x, y: initial[0]!.y },
      speed: Math.hypot(initial[0]!.vx, initial[0]!.vy),
    },
    params: sim.params,
    config,
    materials,
    initial,
    initialEnergy,
    contacts,
    captures,
    frames,
    final,
    spatial,
    crossed: crossed.size,
    ledger,
    maxGain,
    time: sim.time,
    firstTime,
    native,
    episodeEnd,
    temporal,
    outcome: resolveShot(createMatch(), recorder.record).outcome,
    compliant: sim.compliant
      ? {
          elapsed: sim.compliant.elapsed,
          finished: sim.compliant.finished,
          substeps: sim.compliant.substeps,
          maxPenetration: sim.compliant.maxPenetration,
          residualElastic: sim.compliant.residualElastic,
          maxEnergyGain: sim.compliant.maxEnergyGain,
          initialEnergy: sim.compliant.initialEnergy,
          finalEnergy: sim.compliant.finalEnergy,
          maxGeometricPenetration: sim.compliant.maxGeometricPenetration,
          handoverGeometricPenetration: sim.compliant.handoverGeometricPenetration,
          localActivations: sim.compliant.pairs.map((p) => p.activations),
        }
      : null,
    settled: !isMoving(balls),
    finite: final.every((b) => [b.x, b.y, b.vx, b.vy, ...b.omega].every(Number.isFinite)),
  };
}
export type Run = ReturnType<typeof run>;
