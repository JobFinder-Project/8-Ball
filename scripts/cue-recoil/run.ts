import {
  applyCueStrike,
  BALL_RADIUS as R,
  BreakPhysicsContext,
  createMicroRack,
  createPerfectRack,
  createRandom,
  createSimulation,
  createTableGeometry,
  isMoving,
  step,
  TABLE_7FT,
  type Ball,
  type ContactTrace,
  type SimulationEvents,
} from '../../packages/core/src';
import { createRack } from '../fixtures/rack-v0';
import { physicalSeed, geometricSlots } from '../sbp2/run';
import { kineticEnergy } from '../../packages/core/src/physics/energy';
import { experiment } from './profiles';
import { beforeRigid, MASS, state, type CueState } from './state';

const momentum = (balls: Ball[]) => [
  balls.reduce((s, b) => s + b.vx, 0),
  balls.reduce((s, b) => s + b.vy, 0),
];
const angular = (balls: Ball[]) =>
  balls.reduce((s, b) => s + b.x * b.vy - b.y * b.vx + 0.4 * R * b.side, 0);
export function runRecoil(variant: string, seed: number, scenario = 'strong', observed = true) {
  const config = experiment(variant),
    table = createTableGeometry(TABLE_7FT);
  const balls =
    config.rack === 'legacy'
      ? createRack(table, createRandom(seed))
      : config.rack === 'micro'
        ? createMicroRack(table, createRandom(seed), physicalSeed(seed), config.physicalGap ?? 0)
        : createPerfectRack(table, createRandom(seed));
  const cue = balls.find((b) => b.id === 0)!,
    slots = geometricSlots(balls);
  if (scenario === 'offset' || scenario === 'mirror') cue.y += scenario === 'offset' ? 170 : -170;
  const input = {
    angle: Math.atan2(table.footSpot.y - cue.y, table.footSpot.x - cue.x),
    power: scenario === 'moderate' ? 0.5 : 1,
    spin: { x: 0, y: scenario === 'follow' ? 0.4 : scenario === 'draw' ? -0.4 : 0 },
  };
  if (scenario === 'angle-plus' || scenario === 'angle-minus')
    input.angle += ((scenario === 'angle-plus' ? 1 : -1) * Math.PI) / 360;
  const sim = createSimulation(table, balls);
  if (config.config)
    sim.breakPhysics = new BreakPhysicsContext(balls, physicalSeed(seed), config.config);
  applyCueStrike(cue, input);
  const initial = state(cue, 0),
    initialEnergy = kineticEnergy(balls);
  const dir = { x: Math.cos(input.angle), y: Math.sin(input.angle) };
  let preStep = state(cue, 0),
    stepEnergy = initialEnergy,
    stepMomentum = momentum(balls),
    stepAngular = angular(balls);
  let natural: CueState | null = null,
    activated: CueState | null = null;
  let activatedSystem: { energy: number; momentum: number[]; angular: number } | null = null;
  let lastSampleTime = 0,
    lastSoftCue: CueState | null = null;
  const external = { vx: 0, vy: 0, ux: 0, uy: 0, side: 0, px: 0, py: 0, angular: 0, energy: 0 };
  type Episode = {
    start: number;
    end: number;
    solver: string;
    before: CueState;
    natural: CueState;
    after: CueState;
    impulseSpecific: number[];
    impulseNs: number[];
    ratio: number;
    speedRatio: number;
    momentumError: number;
    angularError: number;
    relativeEnergyGain: number;
    horizontalSpinResidual: number;
    velocityReconstructionError: number;
    pairs: number;
    restingTargets: number;
    firstTarget: number | null;
    external: typeof external;
  };
  let episode: Episode | null = null;
  type Impact = {
    time: number;
    before: CueState;
    after: CueState;
    surface?: readonly number[];
    object?: number;
    slot?: number;
  };
  let rear: Impact | null = null,
    second: Impact | null = null,
    afterRear: Impact | null = null,
    afterReturn: Impact | null = null;
  let returned: { time: number; x: number; y: number } | null = null,
    receding = false,
    legFinished = false;
  let legMinX = Infinity,
    legMinAxial = Infinity,
    globalMinX = Infinity,
    lastPosition = initial;
  const samples: CueState[] = [initial],
    phases: CueState[] = [],
    impacts: Impact[] = [];
  let nextSample = 0.01,
    lastPhase = initial.phase,
    maxClothGain = 0,
    maxGroupGain = 0;
  const softImpulse = { x: 0, y: 0 };
  const softSnapshots: CueState[] = [];
  const softEnergy: { time: number; kinetic: number; elastic: number }[] = [];
  let maxSoftGain = 0;
  function observePosition(s: CueState) {
    if (episode) {
      globalMinX = Math.min(globalMinX, s.x);
      if (!legFinished) {
        legMinX = Math.min(legMinX, s.x);
        legMinAxial = Math.min(
          legMinAxial,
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
        s.x >= table.spec.length / 2 &&
        lastPosition.x < table.spec.length / 2
      ) {
        const fraction = (table.spec.length / 2 - lastPosition.x) / (s.x - lastPosition.x);
        returned = {
          time: lastPosition.time + fraction * (s.time - lastPosition.time),
          x: table.spec.length / 2,
          y: lastPosition.y + fraction * (s.y - lastPosition.y),
        };
      }
    }
    lastPosition = s;
  }
  const events: SimulationEvents = {
    onEnergyChange: (source) => {
      if (source === 'cloth') {
        const now = state(cue, sim.time),
          p = momentum(balls),
          l = angular(balls),
          e = kineticEnergy(balls);
        maxClothGain = Math.max(maxClothGain, (e - stepEnergy) / initialEnergy);
        if (activated && !episode) {
          external.vx += now.vx - preStep.vx;
          external.vy += now.vy - preStep.vy;
          external.ux += now.ux - preStep.ux;
          external.uy += now.uy - preStep.uy;
          external.side += now.side - preStep.side;
          external.px += p[0]! - stepMomentum[0]!;
          external.py += p[1]! - stepMomentum[1]!;
          external.angular += l - stepAngular;
          external.energy += e - stepEnergy;
          lastSoftCue = now;
        }
        if (!activated) natural = now;
      } else if (source === 'cue-effect' && !activated) {
        activated = state(cue, sim.time);
        natural = { ...(natural ?? activated), x: cue.x, y: cue.y };
        activatedSystem = {
          energy: kineticEnergy(balls),
          momentum: momentum(balls),
          angular: angular(balls),
        };
        lastSoftCue = activated;
      }
    },
    onCompliantSample: (sample) => {
      lastSampleTime = sample.time;
      if (!episode) {
        if (activatedSystem)
          maxSoftGain = Math.max(
            maxSoftGain,
            (sample.kinetic + sample.elastic - activatedSystem.energy - external.energy) /
              initialEnergy,
          );
        const now = state(cue, sample.time);
        if (lastSoftCue) {
          softImpulse.x += now.vx - lastSoftCue.vx;
          softImpulse.y += now.vy - lastSoftCue.vy;
        }
        lastSoftCue = now;
        if (softSnapshots.length < 1 || sample.time - softSnapshots.at(-1)!.time >= 0.00005) {
          softSnapshots.push(now);
          softEnergy.push({ time: sample.time, kinetic: sample.kinetic, elastic: sample.elastic });
        }
      }
    },
    onContactTrace: (trace: ContactTrace) => {
      maxGroupGain = Math.max(
        maxGroupGain,
        (trace.energyAfter - trace.energyBefore) / initialEnergy,
      );
      const pairs = trace.contacts.filter(
        (p) => (p.a === 0 || p.b === 0) && p.normalImpulse > 1e-7,
      );
      if (!pairs.length) return;
      const time = trace.solver === 'compliant' ? lastSampleTime : trace.time;
      if (!episode && trace.solver !== 'cushion') {
        if (!activated || !natural || !activatedSystem)
          throw Error('Missing pre-impact activation snapshot');
        const before = { ...activated, time: trace.time },
          after = state(cue, time),
          p = momentum(balls);
        const reconstructed =
          trace.solver === 'compliant' ? activated : state(beforeRigid(cue, trace), trace.time);
        const impulse = [after.vx - before.vx - external.vx, after.vy - before.vy - external.vy];
        episode = {
          start: trace.time,
          end: time,
          solver: trace.solver,
          before,
          natural: { ...natural, time: trace.time },
          after,
          impulseSpecific: impulse,
          impulseNs: impulse.map((x) => (x * MASS) / 1000),
          ratio: -(after.vx * dir.x + after.vy * dir.y) / before.speed,
          speedRatio: after.speed / before.speed,
          momentumError:
            Math.hypot(
              p[0]! - activatedSystem.momentum[0]! - external.px,
              p[1]! - activatedSystem.momentum[1]! - external.py,
            ) / before.speed,
          angularError:
            Math.abs(angular(balls) - activatedSystem.angular - external.angular) /
            (before.speed * 2 * R),
          relativeEnergyGain:
            (kineticEnergy(balls) - activatedSystem.energy - external.energy) / initialEnergy,
          horizontalSpinResidual: Math.hypot(
            after.ux - before.ux - external.ux,
            after.uy - before.uy - external.uy,
          ),
          velocityReconstructionError: Math.hypot(
            reconstructed.vx - before.vx,
            reconstructed.vy - before.vy,
          ),
          pairs:
            trace.solver === 'compliant'
              ? sim.compliant!.pairs.filter((p) => p.j > 1e-7).length
              : trace.contacts.length,
          restingTargets:
            trace.solver === 'compliant'
              ? 0
              : trace.contacts.filter((p) => Math.abs(p.approach) < 1e-7 && p.target === 0).length,
          firstTarget: trace.solver === 'compliant' ? null : pairs[0]!.target,
          external: { ...external },
        };
        globalMinX = before.x;
        legMinX = before.x;
        legMinAxial = 0;
        lastPosition = before;
        observePosition(after);
        samples.push(before, after);
        return;
      }
      // All soft pair traces describe the already-recorded one initial episode.
      if (trace.solver === 'compliant') return;
      const before = state(beforeRigid(cue, trace), time),
        after = state(cue, time);
      observePosition(before);
      if (trace.solver === 'cushion') {
        const surface = pairs[0]!.surface;
        const impact = { time, before, after, surface };
        if (
          episode &&
          !rear &&
          surface &&
          Math.abs(surface[0]!) < 1e-6 &&
          Math.abs(surface[2]!) < 1e-6 &&
          before.vx < 0
        ) {
          rear = impact;
          legFinished = true;
        }
        impacts.push(impact);
      } else if (episode && time > episode.end + 1e-8) {
        const pair = pairs[0]!,
          object = pair.a === 0 ? pair.b! : pair.a;
        const impact = {
          time,
          before,
          after,
          object,
          slot: slots.get(balls.find((b) => b.id === object)!),
        };
        second ??= impact;
        if (rear && time > rear.time) {
          afterRear ??= impact;
          if (returned) afterReturn ??= impact;
        }
        impacts.push(impact);
      }
      observePosition(after);
    },
    onCaptureTrace: (ball, _pocket, time) => {
      if (ball.id === 0) samples.push(state(cue, time));
    },
  };
  let i = 0;
  for (; i < 20000 && isMoving(balls); i++) {
    preStep = state(cue, sim.time);
    stepEnergy = kineticEnergy(balls);
    stepMomentum = momentum(balls);
    stepAngular = angular(balls);
    step(sim, 0.001, observed ? events : {});
    if (observed) {
      const now = state(cue, sim.time);
      observePosition(now);
      if (now.phase !== lastPhase) {
        phases.push(now);
        lastPhase = now.phase;
      }
      if (sim.time + 1e-9 >= nextSample) {
        samples.push(now);
        nextSample += sim.time < 1 ? 0.01 : 0.05;
      }
    }
  }
  const final = state(cue, sim.time);
  const ep = episode as Episode | null,
    re = rear as Impact | null,
    ret = returned as { time: number; x: number; y: number } | null;
  const secondImpact = second as Impact | null,
    postRear = afterRear as Impact | null,
    postReturn = afterReturn as Impact | null;
  return {
    variant,
    seed,
    physicalSeed: physicalSeed(seed),
    scenario,
    config,
    input: { ...input, cuePosition: { x: initial.x, y: initial.y } },
    initial,
    episode: ep,
    rear: re,
    returned: ret,
    second: secondImpact,
    afterRear: postRear,
    afterReturn: postReturn,
    sequence: !!(re && ret && postReturn),
    rearBeforeOtherBall: !!re && (!secondImpact || re.time < secondImpact.time),
    maxRecoilX: ep ? Math.max(0, ep.before.x - legMinX) : null,
    maxRecoilAxial: ep ? Math.max(0, -legMinAxial) : null,
    globalMaxRecoilX: ep ? Math.max(0, ep.before.x - globalMinX) : null,
    maxClothGain,
    maxGroupGain,
    maxSoftGain,
    softImpulseSpecific: [softImpulse.x, softImpulse.y],
    samples,
    phases,
    softSnapshots,
    softEnergy,
    impacts,
    final,
    settled: !isMoving(balls),
    finite: balls.every((b) => [b.x, b.y, b.vx, b.vy, b.ux, b.uy, b.side].every(Number.isFinite)),
    finalAll: balls.map((b) => ({ ...b, orientation: [...b.orientation] })),
  };
}
export type RecoilRun = ReturnType<typeof runRecoil>;
