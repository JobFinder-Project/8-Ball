import {
  createTopologyRack,
  createRandom,
  createTableGeometry,
  TABLE_7FT,
  createSimulation,
  BreakPhysicsContext,
  applyCueStrike,
  step,
  isMoving,
  DEFAULT_PHYSICS,
  BALL_RADIUS as R,
  type Ball,
  type ContactTrace,
  type SimulationEvents,
} from '../../packages/core/src';
import { applyClothFriction } from '../../packages/core/src/physics/friction';
import { kineticEnergy, type EnergyLedgerSample } from '../../packages/core/src/physics/energy';
import { physicalSeed } from '../sbp2/run';
import { spatialMetrics } from '../lib/break-metrics';
import { beforeRigid, state } from '../cue-recoil/state';
import { cabProfile, CAB_SCENARIOS } from '../cab/profiles';

export function runCase(
  variant: string,
  seed: number,
  scenario = 'strong',
  observed = true,
  fixture?: {
    balls: Ball[];
    geometry: ReturnType<typeof createTopologyRack>['geometry'];
    physicalSeed?: string;
    config:
      | false
      | import('../../packages/core/src').BreakPhysicsContext['config']
      | Partial<import('../../packages/core/src').BreakPhysicsConfig>;
  },
) {
  if (!CAB_SCENARIOS.includes(scenario as (typeof CAB_SCENARIOS)[number]))
    throw Error('Unknown scenario');
  const caseSeed = fixture?.physicalSeed ?? physicalSeed(seed);
  const started = Date.now(),
    profile = fixture
      ? { name: variant, config: fixture.config, rack: { opening: 0, jitter: 0 } }
      : cabProfile(variant),
    table = createTableGeometry(TABLE_7FT);
  // Fixed identity/texture seed isolates geometry and constitutive response.
  const { balls, geometry } =
    fixture ?? createTopologyRack(table, createRandom(101), caseSeed, profile.rack);
  const cue = balls[0]!,
    initialPositions = balls.map((b) => ({ slot: b.physicalSlot!, id: b.id, x: b.x, y: b.y }));
  if (scenario === 'offset-plus' || scenario === 'offset-minus')
    cue.y += scenario === 'offset-plus' ? 170 : -170;
  initialPositions[0]!.y = cue.y;
  const input = {
    angle: Math.atan2(table.footSpot.y - cue.y, table.footSpot.x - cue.x),
    power: scenario === 'moderate' ? 0.5 : scenario === 'weak' ? 0.04 : 1,
    spin: {
      x: scenario === 'mixed' ? 0.6 : 0,
      y: scenario === 'follow' ? 1 : scenario === 'draw' ? -1 : scenario === 'mixed' ? -0.5 : 0,
    },
  };
  if (scenario === 'angle-plus' || scenario === 'angle-minus')
    input.angle += ((scenario === 'angle-plus' ? 1 : -1) * 0.15 * Math.PI) / 180;
  const sim = createSimulation(table, balls);
  if (profile.config) sim.breakPhysics = new BreakPhysicsContext(balls, caseSeed, profile.config);
  applyCueStrike(cue, input);
  const initial = state(cue, 0),
    initialEnergy = kineticEnergy(balls),
    dir = { x: Math.cos(input.angle), y: Math.sin(input.angle) };
  type CueState = ReturnType<typeof state>;
  type Episode = {
    start: number;
    end: number;
    before: CueState;
    natural: CueState;
    after: CueState;
    definition: string;
    impulseNs: number[];
    ratio: number;
    endAll: Ball[];
    momentumError: number;
    angularError: number;
  };
  let episode: Episode | null = null,
    startBoundary: { time: number; balls: Ball[]; beforeEffect?: Ball[] } | null = null;
  let rear: { time: number; before: CueState; after: CueState } | null = null,
    returned: { time: number; x: number; y: number; resolutionSeconds: number } | null = null;
  type CueContact = { time: number; slot: number; cue: CueState };
  let second: CueContact | null = null,
    afterRear: CueContact | null = null,
    afterReturn: CueContact | null = null;
  let lastCue = initial,
    minLegX = initial.x,
    minLegAxial = 0,
    receding = false,
    legFinished = false,
    firstRailTime: number | null = null;
  let lastCushion: ContactTrace | null = null,
    natural = initial;
  let plus60: CueState | null = null,
    post1ms: CueState | null = null;
  const afterImpactWindows: {
    targetSeconds: number;
    timingError: number;
    cue: CueState;
    positions: number[][];
  }[] = [];
  const captures: {
    id: number;
    slot: number;
    pocket: number;
    time: number;
    x: number;
    y: number;
    vx: number;
    vy: number;
  }[] = [];
  const trajectory: { time: number; positions: number[][] }[] = [],
    snapshots: { time: number; positions: number[][] }[] = [];
  const contacts: ContactTrace[] = [],
    dense: unknown[] = [],
    phases: { time: number; phase: string; slip: number[] }[] = [];
  let lastPhase = initial.phase,
    nextFrame = 0,
    maxGain = 0,
    maxResidual = 0,
    absoluteResidual = 0;
  const ledger: Record<string, number> = {
    cueEffectWork: 0,
    externalWork: 0,
    normalDissipation: 0,
    tangentialDissipation: 0,
    clothDissipation: 0,
    cushionDissipation: 0,
    rigidDissipation: 0,
    capturedEnergy: 0,
    correctionWork: 0,
    numericalResidual: 0,
  };
  const crossing = new Set<number>(),
    initialHalf = new Map(balls.map((b) => [b.id, b.x >= table.spec.length / 2]));
  const externalImpulse = [0, 0],
    externalAngular = [0, 0, 0];
  const momentum = (bs: Ball[]) => bs.reduce((p, b) => [p[0]! + b.vx, p[1]! + b.vy], [0, 0]);
  const angular = (bs: Ball[]) =>
    bs.reduce(
      (s, b) => [
        s[0]! - R * b.vy - 0.4 * R * b.uy,
        s[1]! + R * b.vx + 0.4 * R * b.ux,
        s[2]! + b.x * b.vy - b.y * b.vx + 0.4 * R * b.side,
      ],
      [0, 0, 0],
    );
  function recordExternal(before: Ball[], after: Ball[]) {
    const p0 = momentum(before),
      p1 = momentum(after),
      l0 = angular(before),
      l1 = angular(after);
    for (let k = 0; k < 2; k++) externalImpulse[k]! += p1[k]! - p0[k]!;
    for (let k = 0; k < 3; k++) externalAngular[k]! += l1[k]! - l0[k]!;
  }
  function observe(s: CueState) {
    if (episode) {
      if (!legFinished) {
        minLegX = Math.min(minLegX, s.x);
        minLegAxial = Math.min(
          minLegAxial,
          (s.x - episode.before.x) * dir.x + (s.y - episode.before.y) * dir.y,
        );
        const axial = s.vx * dir.x + s.vy * dir.y;
        if (axial < -1e-7) receding = true;
        if (receding && axial >= 0) legFinished = true;
      }
      if (
        rear &&
        !returned &&
        s.time >= rear.time &&
        lastCue.x < table.spec.length / 2 &&
        s.x >= table.spec.length / 2
      ) {
        const fraction = (table.spec.length / 2 - lastCue.x) / (s.x - lastCue.x);
        returned = {
          time: lastCue.time + fraction * (s.time - lastCue.time),
          x: table.spec.length / 2,
          y: lastCue.y + fraction * (s.y - lastCue.y),
          resolutionSeconds: 0.001,
        };
      }
    }
    lastCue = s;
  }
  const events: SimulationEvents = {
    compliantStateSamples: scenario === 'strong' && [1, 2, 17, 32].includes(seed),
    onCompliantBoundary(sample) {
      if (sample.phase === 'start') {
        startBoundary = sample;
        const b = sample.balls.find((b) => b.id === 0)!;
        natural = state(sample.beforeEffect?.find((b) => b.id === 0) ?? b, sample.time);
      } else if (startBoundary && !episode) {
        const before = startBoundary.balls.find((b) => b.id === 0)!,
          after = sample.balls.find((b) => b.id === 0)!;
        const ep = sim.compliant!,
          cueIndex = ep.balls.findIndex((b) => b.id === 0);
        let ix = 0,
          iy = 0;
        for (const p of ep.pairs) {
          const sign = p.a === cueIndex ? -1 : p.b === cueIndex ? 1 : 0;
          ix += sign * p.impulseX;
          iy += sign * p.impulseY;
        }
        const p0 = momentum(startBoundary.balls),
          p1 = momentum(sample.balls);
        const l0 = angular(startBoundary.balls),
          l1 = angular(sample.balls);
        episode = {
          start: startBoundary.time,
          end: sample.time,
          before: state(before, startBoundary.time),
          natural,
          after: state(after, sample.time),
          definition: 'complete-compliant-window; all active balls',
          impulseNs: [ix * 0.00017, iy * 0.00017],
          ratio: -(after.vx * dir.x + after.vy * dir.y) / (before.vx * dir.x + before.vy * dir.y),
          endAll: sample.balls,
          momentumError:
            Math.hypot(
              p1[0]! - p0[0]! - externalImpulse[0]!,
              p1[1]! - p0[1]! - externalImpulse[1]!,
            ) / Math.max(1, Math.hypot(before.vx, before.vy)),
          angularError:
            Math.hypot(...l1.map((v, k) => v - l0[k]! - externalAngular[k]!)) /
            Math.max(1, Math.hypot(before.vx, before.vy) * table.spec.length),
        };
        minLegX = before.x;
        observe(episode.after);
      }
    },
    onCompliantSample(sample) {
      if (sample.balls) dense.push(sample);
    },
    onContactTrace(trace) {
      if (contacts.length < 20000) contacts.push(trace);
      if (trace.solver === 'cushion') {
        lastCushion = trace;
        firstRailTime ??= trace.time;
        return;
      }
      if (trace.solver === 'compliant') return;
      const pair = trace.contacts.find((p) => p.a === 0 || p.b === 0);
      if (!pair) return;
      const after = state(cue, trace.time),
        before = state(beforeRigid(cue, trace), trace.time);
      if (!episode) {
        const ix = after.vx - before.vx,
          iy = after.vy - before.vy;
        const beforeAll = balls.map((b) => beforeRigid(b, trace)),
          p0 = momentum(beforeAll),
          p1 = momentum(balls),
          l0 = angular(beforeAll),
          l1 = angular(balls);
        episode = {
          start: trace.time,
          end: trace.time,
          before,
          natural: { ...natural, x: before.x, y: before.y, time: trace.time },
          after,
          definition: 'first-instantaneous-solve; later contacts remain separate',
          impulseNs: [ix * 0.00017, iy * 0.00017],
          ratio: -(after.vx * dir.x + after.vy * dir.y) / (before.vx * dir.x + before.vy * dir.y),
          endAll: structuredClone(balls),
          momentumError: Math.hypot(p1[0]! - p0[0]!, p1[1]! - p0[1]!) / Math.max(1, before.speed),
          angularError:
            Math.hypot(...l1.map((v, k) => v - l0[k]!)) /
            Math.max(1, before.speed * table.spec.length),
        };
        minLegX = before.x;
        observe(after);
        return;
      }
      if (trace.time > episode.end + 1e-8) {
        observe(after);
        const object = pair.a === 0 ? pair.b! : pair.a,
          slot = balls.find((b) => b.id === object)!.physicalSlot!;
        const event = { time: trace.time, slot, cue: after };
        second ??= event;
        if (rear && trace.time > rear.time) {
          afterRear ??= event;
          if (returned) afterReturn ??= event;
        }
      }
    },
    onCushionContact(ball) {
      if (!lastCushion) return;
      const trace = lastCushion,
        after = state(ball, trace.time),
        before = state(beforeRigid(ball, trace), trace.time),
        surface = trace.contacts[0]?.surface;
      if (startBoundary && !episode) recordExternal([beforeRigid(ball, trace)], [ball]);
      if (ball.id !== 0) return;
      if (
        episode &&
        !rear &&
        surface &&
        Math.abs(surface[0]!) < 1e-6 &&
        Math.abs(surface[2]!) < 1e-6 &&
        before.vx < 0
      ) {
        rear = { time: trace.time, before, after };
        legFinished = true;
      }
      observe(before);
      observe(after);
    },
    onCaptureTrace(ball, pocket, time) {
      captures.push({
        id: ball.id,
        slot: ball.physicalSlot!,
        pocket: pocket.id,
        time,
        x: ball.x,
        y: ball.y,
        vx: ball.vx,
        vy: ball.vy,
      });
      if (startBoundary && !episode) recordExternal([ball], []);
    },
    onEnergyLedger(sample: EnergyLedgerSample) {
      for (const key of Object.keys(ledger))
        ledger[key]! += sample[key as keyof EnergyLedgerSample] as number;
      const gain =
        (sample.after.total - initialEnergy - ledger.cueEffectWork!) / Math.max(1, initialEnergy);
      maxGain = Math.max(maxGain, gain);
      maxResidual = Math.max(
        maxResidual,
        Math.abs(sample.numericalResidual) / Math.max(1, initialEnergy),
      );
      absoluteResidual += Math.abs(sample.numericalResidual);
    },
  };
  let failure: string | null = null;
  try {
    for (let i = 0; i < 20000 && isMoving(balls); i++) {
      if ((i & 255) === 0 && Date.now() - started > 60000)
        throw Error('Operational case timeout60s');
      const predicted = structuredClone(cue);
      applyClothFriction(predicted, 0.001, DEFAULT_PHYSICS);
      // Preserve the event-time pre-effect snapshot once the compliant window starts.
      // Later frame predictions must not overwrite it before the end callback.
      if (!episode && !startBoundary) natural = state(predicted, sim.time);
      if (startBoundary && !episode) {
        const predicted = structuredClone(balls);
        for (const b of predicted) if (b.active) applyClothFriction(b, 0.001, DEFAULT_PHYSICS);
        recordExternal(balls, predicted);
      }
      step(sim, 0.001, observed ? events : {});
      if (observed) {
        const now = state(cue, sim.time);
        observe(now);
        const currentEpisode = episode as Episode | null;
        if (currentEpisode && !post1ms && sim.time >= currentEpisode.start + 0.001) post1ms = now;
        if (currentEpisode && !plus60 && sim.time >= currentEpisode.start + 0.06) plus60 = now;
        if (currentEpisode)
          for (const targetSeconds of [0.05, 0.1, 0.25, 0.5, 1])
            if (
              sim.time >= currentEpisode.start + targetSeconds &&
              !afterImpactWindows.some((w) => w.targetSeconds === targetSeconds)
            )
              afterImpactWindows.push({
                targetSeconds,
                timingError: sim.time - currentEpisode.start - targetSeconds,
                cue: now,
                positions: balls.map((b) => [b.physicalSlot!, b.x, b.y, b.active ? 1 : 0]),
              });
        if (now.phase !== lastPhase) {
          phases.push({ time: now.time, phase: now.phase, slip: now.slip });
          lastPhase = now.phase;
        }
        for (const b of balls)
          if (b.id !== 0 && b.active && b.x >= table.spec.length / 2 !== initialHalf.get(b.id))
            crossing.add(b.physicalSlot!);
        if (sim.time + 1e-9 >= nextFrame) {
          trajectory.push({
            time: sim.time,
            positions: balls.map((b) => [b.physicalSlot!, b.x, b.y, b.active ? 1 : 0]),
          });
          nextFrame += sim.time < 1 ? 0.01 : 0.05;
        }
        for (const t of [0.05, 0.1, 0.25, 0.5, 1, 1.5])
          if (Math.abs(sim.time - t) < 1e-8)
            snapshots.push({
              time: t,
              positions: balls
                .filter((b) => b.id !== 0)
                .sort((a, b) => a.physicalSlot! - b.physicalSlot!)
                .map((b) => [b.x, b.y, b.active ? 1 : 0]),
            });
      }
    }
  } catch (error) {
    failure = String(error);
  }
  const ep = sim.compliant,
    episodeResult = episode as Episode | null;
  const final = state(cue, sim.time),
    finite = balls.every((b) => [b.x, b.y, b.vx, b.vy, b.ux, b.uy, b.side].every(Number.isFinite));
  const settled = !isMoving(balls);
  const gates = {
    finite,
    settled,
    energy: maxGain < 1e-6,
    ledger: Math.abs(ledger.numericalResidual!) / Math.max(1, initialEnergy) < 1e-6,
    handover:
      !ep ||
      (ep.finished &&
        ep.handoverGeometricPenetration < 1e-8 &&
        ep.residualElastic <= Math.max(ep.initialEnergy * 1e-14, 1e-24)),
    episodeTime: !ep || ep.elapsed <= 0.01,
    momentum: !episodeResult || episodeResult.momentumError < 1e-8,
    angular: !episodeResult || episodeResult.angularError < 1e-6,
  };
  return {
    variant,
    seed,
    physicalSeed: caseSeed,
    scenario,
    profile,
    input: { ...input, cuePosition: { x: initial.x, y: initial.y } },
    geometry,
    initialPositions,
    initial,
    initialEnergy,
    episode: episodeResult,
    post1ms,
    plus60,
    afterImpactWindows,
    plus60TimingError: plus60 && episodeResult ? plus60.time - episodeResult.start - 0.06 : null,
    rear,
    returned,
    second,
    afterRear,
    afterReturn,
    sequence: !!(rear && returned && afterReturn),
    maxRecoilX: episodeResult ? Math.max(0, episodeResult.before.x - minLegX) : null,
    maxRecoilAxial: episodeResult ? Math.max(0, -minLegAxial) : null,
    final,
    captures,
    spatial: spatialMetrics(balls, table),
    crossedCenter: crossing.size,
    firstRailTime,
    ledger,
    maxGain,
    maxResidual,
    absoluteResidual,
    phases,
    snapshots,
    trajectory,
    contacts,
    dense,
    compliant: ep
      ? {
          elapsed: ep.elapsed,
          substeps: ep.substeps,
          initialEnergy: ep.initialEnergy,
          normalDissipation: ep.normalDissipation,
          tangentialDissipation: ep.tangentialDissipation,
          residualElastic: ep.residualElastic,
          maxEnergyGain: ep.maxEnergyGain,
          pairs: ep.pairs.map((p) => ({
            slots: [ep.balls[p.a]!.physicalSlot!, ep.balls[p.b]!.physicalSlot!],
            duration: p.end - (p.start ?? p.end),
            normalImpulse: p.j,
            tangentImpulse: p.jt,
            impulseVector: [p.impulseX, p.impulseY],
            maximumReferenceSpeed: p.maximumReferenceSpeed,
            activations: p.activations,
          })),
        }
      : null,
    gates,
    passed: observed && !failure && Object.values(gates).every(Boolean),
    failure,
    settled,
    finite,
    elapsedSeconds: (Date.now() - started) / 1000,
    finalAll: balls.map((b) => ({ ...b, orientation: [...b.orientation] })),
    limits: [
      'C0 cloth/orientation splitting retained; no vertical dynamics',
      'PGS first event and complete compliant window are distinct; use common+60ms too',
      'Return crossing uses1ms interpolation',
      'Dense samples only representative strong seeds',
      'Momenta include measured cloth/wall/capture flux during compliant windows; equal-mass planar support model',
    ],
  };
}
