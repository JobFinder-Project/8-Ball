/** Isolated SBP laboratory. No visual deformation or production parameter changes. */
import type { Ball } from '../ball';
import { BALL_DIAMETER as D, BALL_RADIUS as R } from '../constants';
import type { BreakPhysicsContext } from './breakPhysics';
import { bufferedEvents, type SimulationEvents } from './events';
import { kineticEnergy } from './energy';
import { activateCueEffect } from './strike';
import { viscoelasticDamping } from './viscoelastic';
import type { CompliantOptions } from './compliantConfig';
import type { TableGeometry } from '../table/types';
import type { PhysicsParams } from '../constants';
import { ballContactTime, cushionContactTime } from './sweep';
import { CONTACT_TOLERANCE, resolveCushionContact } from './collisions';

export const COMPLIANT_MATERIAL = Object.freeze({ youngPa: 5e9, poisson: 0.34, massKg: 0.17 });
export const COMPLIANT_STEP = 1e-6;

/** Hertz SI N/m^1.5 -> acceleration coefficient mm^-0.5/s² per ball mass. */
export function hertzCoefficient(
  youngPa: number = COMPLIANT_MATERIAL.youngPa,
  poisson: number = COMPLIANT_MATERIAL.poisson,
  massKg: number = COMPLIANT_MATERIAL.massKg,
) {
  const effectiveE = youngPa / (2 * (1 - poisson ** 2));
  return ((4 / 3) * effectiveE * Math.sqrt(R / 2000)) / (massKg * Math.sqrt(1000));
}

/** Exact isolated Hunt–Crossley calibration, q=alpha*vImpact (dimensionless).
 * log(1+q)-log(1-e*q)=q*(1+e). Not the approximate LN damping formula.
 */
export function dampingFactor(e: number, speed: number): number {
  if (!(e > 0.1 && e <= 1 && speed > 0)) throw Error('Unsupported compliant calibration');
  if (e === 1) return 0;
  let lo = 1e-7,
    hi = (1 - 1e-12) / e;
  for (let i = 0; i < 70; i++) {
    const q = (lo + hi) / 2;
    const f = Math.log1p(q) - Math.log1p(-e * q) - q * (1 + e);
    if (f > 0) hi = q;
    else lo = q;
  }
  return (lo + hi) / (2 * speed);
}

interface Pair {
  referenceSpeed: number;
  maximumReferenceSpeed: number;
  historyArmed: boolean;
  gap: number;
  beta: number;
  localArmed: boolean;
  activations: number;
  a: number;
  b: number;
  k: number;
  alpha: number;
  e: number;
  mu: number;
  start: number | null;
  end: number;
  j: number;
  jt: number;
  impulseX: number;
  impulseY: number;
  penetration: number;
  nx: number;
  ny: number;
  approach: number;
  slip: number;
}
export interface CompliantEpisode {
  options: Readonly<CompliantOptions>;
  balls: Ball[];
  pairs: Pair[];
  start: number;
  elapsed: number;
  finished: boolean;
  step: number;
  substeps: number;
  initialEnergy: number;
  maxEnergyGain: number;
  maxPenetration: number;
  maxGeometricPenetration: number;
  handoverGeometricPenetration: number;
  residualElastic: number;
  finalEnergy: number;
  initialElastic: number;
  normalDissipation: number;
  tangentialDissipation: number;
  cushionDissipation: number;
  correctionWork: number;
}

/** Every active pair, including contacts born after the initial impact. */
export function compliantElasticEnergy(episode: CompliantEpisode): number {
  if (episode.finished) return 0;
  let elastic = 0;
  for (const pair of episode.pairs) {
    const a = episode.balls[pair.a]!,
      b = episode.balls[pair.b]!;
    if (!a.active || !b.active) continue;
    const delta = Math.max(0, D - Math.hypot(a.x - b.x, a.y - b.y) - pair.gap);
    elastic += (2 / 5) * pair.k * delta ** 2.5;
  }
  return elastic;
}

export function createCompliantEpisode(
  balls: readonly Ball[],
  context: BreakPhysicsContext,
  time: number,
  referenceSpeed: number,
  events: SimulationEvents = {},
  step = context.contactOptions.step,
): CompliantEpisode {
  if (!(step > 0 && step <= 4e-6 && referenceSpeed > 0))
    throw Error('Invalid compliant integration');
  const active = balls.filter((b) => b.active);
  const beforeEffect = events.onCompliantBoundary
    ? active.map((ball) => structuredClone(ball))
    : undefined;
  // The approved deferred effect is activated at the first physical contact only.
  // Initially resting internal pairs use the same episode reference speed, never 1/0.
  for (const b of active)
    if (b.pendingEffect && Math.hypot(b.vx, b.vy) > 0) activateCueEffect(b, events);
  const pairs: Pair[] = [];
  for (let a = 0; a < active.length; a++)
    for (let b = a + 1; b < active.length; b++) {
      const material = context.contact(active[a]!, active[b]!);
      const options = context.contactOptions;
      const k = hertzCoefficient(options.youngPa, options.poisson) * material.stiffnessMultiplier;
      pairs.push({
        referenceSpeed: 0,
        maximumReferenceSpeed: 0,
        historyArmed: false,
        gap: material.gap,
        beta:
          options.damping === 'viscoelastic'
            ? viscoelasticDamping(material.restitution, k, options.referenceSpeed)
            : 0,
        localArmed: false,
        activations: 0,
        a,
        b,
        k,
        alpha: options.damping.startsWith('ln-')
          ? lankaraniFactor(material.restitution, options.lnCalibration) / options.localSpeedScale
          : options.damping === 'local'
            ? 0
            : dampingFactor(material.restitution, referenceSpeed),
        e: material.restitution,
        mu: material.friction,
        start: null,
        end: time,
        j: 0,
        jt: 0,
        impulseX: 0,
        impulseY: 0,
        penetration: 0,
        nx: 0,
        ny: 0,
        approach: 0,
        slip: 0,
      });
    }
  const episode: CompliantEpisode = {
    options: context.contactOptions,
    balls: active,
    pairs,
    start: time,
    elapsed: 0,
    finished: false,
    step,
    substeps: 0,
    initialEnergy: kineticEnergy(active),
    maxEnergyGain: 0,
    maxPenetration: 0,
    maxGeometricPenetration: 0,
    handoverGeometricPenetration: 0,
    residualElastic: 0,
    finalEnergy: 0,
    initialElastic: 0,
    normalDissipation: 0,
    tangentialDissipation: 0,
    cushionDissipation: 0,
    correctionWork: 0,
  };
  episode.initialElastic = compliantElasticEnergy(episode);
  episode.initialEnergy += episode.initialElastic;
  if (episode.options.damping.startsWith('ln-')) updateLankaraniHistory(episode);
  events.onCompliantBoundary?.({
    phase: 'start',
    time,
    balls: active.map((ball) => structuredClone(ball)),
    beforeEffect,
    kinetic: kineticEnergy(active),
    elastic: episode.initialElastic,
  });
  return episode;
}

/** Dimensionless chi*vref/K. Calibration uses only an isolated restitution law,
 * never a rack, seed outcome, capture count or desired recoil. */
export function lankaraniFactor(e: number, calibrated = false): number {
  return calibrated ? dampingFactor(e, 1) : (3 * (1 - e * e)) / 4;
}

/** Called only on accepted endpoint states, NEVER from an RK derivative.
 * Equal masses: meff/m=1/2, so vest²=deltaDot²+4*(U/m).
 */
function updateLankaraniHistory(episode: CompliantEpisode) {
  for (const pair of episode.pairs) {
    const a = episode.balls[pair.a]!,
      b = episode.balls[pair.b]!;
    if (!a.active || !b.active) continue;
    const dx = b.x - a.x,
      dy = b.y - a.y,
      distance = Math.hypot(dx, dy);
    const delta = D - distance - pair.gap;
    const approach = distance > 0 ? ((a.vx - b.vx) * dx + (a.vy - b.vy) * dy) / distance : 0;
    if (delta <= 0 && approach <= 0) {
      pair.referenceSpeed = 0;
      pair.historyArmed = false;
      pair.alpha =
        lankaraniFactor(pair.e, episode.options.lnCalibration) / episode.options.localSpeedScale;
      continue;
    }
    // Only the touching/penetrating pair can arm. The tiny tolerance seeds an
    // incoming exact-contact limit; it never creates force across a real gap.
    if (delta < -CONTACT_TOLERANCE) continue;
    const u = (2 / 5) * pair.k * Math.max(0, delta) ** 2.5;
    const vest = Math.sqrt(approach * approach + 4 * u);
    if (!pair.historyArmed) {
      pair.referenceSpeed = Math.max(vest, episode.options.localSpeedScale);
      pair.historyArmed = true;
      pair.activations++;
    } else if (episode.options.damping === 'ln-energy') {
      pair.referenceSpeed = Math.max(pair.referenceSpeed, vest, episode.options.localSpeedScale);
    }
    pair.alpha = lankaraniFactor(pair.e, episode.options.lnCalibration) / pair.referenceSpeed;
    pair.maximumReferenceSpeed = Math.max(pair.maximumReferenceSpeed, pair.referenceSpeed);
  }
}

/** RK4 derivative: accumulate ALL internal forces before updating ANY ball. */
function derivative(y: Float64Array, episode: CompliantEpisode) {
  const dy = new Float64Array(y.length),
    forces: {
      p: Pair;
      fn: number;
      ft: number;
      delta: number;
      nx: number;
      ny: number;
      approach: number;
      slip: number;
    }[] = [];
  let elastic = 0;
  for (let i = 0; i < y.length; i += 5) {
    if (!episode.balls[i / 5]!.active) continue;
    dy[i] = y[i + 2]!;
    dy[i + 1] = y[i + 3]!;
  }
  for (const p of episode.pairs) {
    if (!episode.balls[p.a]!.active || !episode.balls[p.b]!.active) continue;
    const a = p.a * 5,
      b = p.b * 5;
    const dx = y[b]! - y[a]!,
      dyPos = y[b + 1]! - y[a + 1]!;
    if (Math.abs(dx) >= D || Math.abs(dyPos) >= D) continue;
    const d = Math.hypot(dx, dyPos),
      delta = D - d - p.gap;
    if (delta <= 0) continue;
    if (d < D / 2) throw Error('Invalid microscopic contact');
    const nx = dx / d,
      ny = dyPos / d,
      lever = d / D;
    const approach = (y[a + 2]! - y[b + 2]!) * nx + (y[a + 3]! - y[b + 3]!) * ny;
    const slip =
      (y[b + 2]! - y[a + 2]!) * -ny +
      (y[b + 3]! - y[a + 3]!) * nx -
      lever * (y[a + 4]! + y[b + 4]!);
    const fn =
      episode.options.damping === 'viscoelastic'
        ? Math.max(0, p.k * delta ** 1.5 + p.beta * p.k * Math.sqrt(delta) * approach)
        : Math.max(0, p.k * delta ** 1.5 * (1 + p.alpha * approach));
    // Smooth dissipative Coulomb approximation; 10 mm/s is an explicit lab hypothesis.
    const ft = -p.mu * fn * Math.tanh(slip / 10);
    const fx = fn * nx - ft * ny,
      fy = fn * ny + ft * nx;
    dy[a + 2]! -= fx;
    dy[a + 3]! -= fy;
    dy[b + 2]! += fx;
    dy[b + 3]! += fy;
    dy[a + 4]! -= 2.5 * lever * ft;
    dy[b + 4]! -= 2.5 * lever * ft;
    elastic += (2 / 5) * p.k * delta ** 2.5;
    forces.push({ p, fn, ft, delta, nx, ny, approach, slip });
  }
  return { dy, forces, elastic };
}

/** Returns elapsed local time; caller retains the unused conventional step. */
export function advanceCompliant(
  episode: CompliantEpisode,
  duration: number,
  events: SimulationEvents = {},
  boundary?: { table: TableGeometry; params: PhysicsParams },
) {
  if (!episode.options.transactional)
    return advanceCompliantInternal(episode, duration, events, boundary);
  const state = { ...episode, pairs: episode.pairs.map((pair) => ({ ...pair })) };
  const balls = episode.balls.map((ball) => structuredClone(ball));
  const buffered = bufferedEvents(events);
  let used: number;
  try {
    used = advanceCompliantInternal(episode, duration, buffered.events, boundary);
  } catch (error) {
    episode.balls.forEach((ball, i) => {
      delete ball.pendingEffect;
      Object.assign(ball, balls[i]);
    });
    Object.assign(episode, state);
    throw error;
  }
  buffered.flush();
  return used;
}

function advanceCompliantInternal(
  episode: CompliantEpisode,
  duration: number,
  events: SimulationEvents = {},
  boundary?: { table: TableGeometry; params: PhysicsParams },
) {
  if (episode.finished) return 0;
  let elapsed = 0;
  let y = Float64Array.from(episode.balls.flatMap((b) => [b.x, b.y, b.vx, b.vy, b.side]));
  const shifted = (base: Float64Array, d: Float64Array, dt: number) =>
    Float64Array.from(base, (v, i) => v + dt * d[i]!);
  while (elapsed < duration - 1e-14 && !episode.finished) {
    let h = Math.min(episode.step, duration - elapsed);
    if (episode.options.allowCushions && boundary) {
      let changed = false;
      for (const ball of episode.balls)
        for (const segment of boundary.table.cushions) {
          if (!ball.active) continue;
          const at = cushionContactTime(ball, segment, h);
          if (at <= 1e-12) {
            const before = kineticEnergy([ball]);
            const beforeElastic = compliantElasticEnergy(episode);
            const impact = resolveCushionContact(ball, segment, boundary.params, {
              ...events,
              diagnosticTime: episode.start + episode.elapsed + elapsed,
            });
            if (impact > 0) {
              events.onCushionContact?.(ball, impact);
              events.onEnergyChange?.('cushion', kineticEnergy([ball]) - before);
              episode.cushionDissipation += before - kineticEnergy([ball]);
              episode.correctionWork += compliantElasticEnergy(episode) - beforeElastic;
              changed = true;
            }
          } else if (Number.isFinite(at)) h = Math.min(h, at);
        }
      if (changed)
        y = Float64Array.from(episode.balls.flatMap((b) => [b.x, b.y, b.vx, b.vy, b.side]));
    }
    if (episode.options.damping === 'local')
      for (const p of episode.pairs) {
        const a = p.a * 5,
          b = p.b * 5,
          dx = y[b]! - y[a]!,
          dy = y[b + 1]! - y[a + 1]!;
        const d = Math.hypot(dx, dy),
          delta = D - d - p.gap;
        if (delta <= 0 && p.localArmed) {
          p.localArmed = false;
          p.alpha = 0;
        }
        const approach = Math.max(
          0,
          ((y[a + 2]! - y[b + 2]!) * dx + (y[a + 3]! - y[b + 3]!) * dy) / d,
        );
        if (
          !p.localArmed &&
          delta < episode.options.activationCompression - 1e-10 &&
          approach > 0
        ) {
          const activationTime = (episode.options.activationCompression - delta) / approach;
          if (activationTime > 0) h = Math.min(h, Math.max(1e-12, activationTime));
        }
        if (!p.localArmed && delta >= episode.options.activationCompression - 1e-10) {
          p.alpha = dampingFactor(p.e, Math.hypot(approach, episode.options.localSpeedScale));
          p.localArmed = true;
          p.activations++;
        }
      }
    if (episode.options.damping.startsWith('ln-')) {
      updateLankaraniHistory(episode);
      for (const pair of episode.pairs) {
        if (!episode.balls[pair.a]!.active || !episode.balls[pair.b]!.active) continue;
        if (pair.historyArmed) continue;
        const time = ballContactTime(episode.balls[pair.a]!, episode.balls[pair.b]!, h);
        if (time > 1e-12 && Number.isFinite(time)) h = Math.min(h, time);
      }
    }
    const a = derivative(y, episode),
      b = derivative(shifted(y, a.dy, h / 2), episode),
      c = derivative(shifted(y, b.dy, h / 2), episode),
      d = derivative(shifted(y, c.dy, h), episode);
    y = Float64Array.from(
      y,
      (v, i) => v + (h * (a.dy[i]! + 2 * b.dy[i]! + 2 * c.dy[i]! + d.dy[i]!)) / 6,
    );
    if (!y.every(Number.isFinite)) throw Error('Non-finite compliant state');
    for (const [stage, weight] of [
      [a, 1],
      [b, 2],
      [c, 2],
      [d, 1],
    ] as const)
      for (const f of stage.forces) {
        const p = f.p;
        if (p.start === null && f.delta > 1e-9) {
          p.start = episode.start + episode.elapsed + elapsed;
          p.approach = f.approach;
          p.slip = f.slip;
        }
        p.j += (weight * h * f.fn) / 6;
        p.jt += (weight * h * f.ft) / 6;
        p.impulseX += (weight * h * (f.fn * f.nx - f.ft * f.ny)) / 6;
        p.impulseY += (weight * h * (f.fn * f.ny + f.ft * f.nx)) / 6;
        p.penetration = Math.max(p.penetration, f.delta);
        p.nx = f.nx;
        p.ny = f.ny;
        p.end = episode.start + episode.elapsed + elapsed + h;
        // Use the applied (possibly clipped) force, not the unclipped HC formula.
        episode.normalDissipation += (weight * h * (f.fn - p.k * f.delta ** 1.5) * f.approach) / 6;
        episode.tangentialDissipation -= (weight * h * f.ft * f.slip) / 6;
      }
    elapsed += h;
    episode.substeps++;
    for (let i = 0; i < episode.balls.length; i++) {
      const ball = episode.balls[i]!,
        j = i * 5;
      ball.x = y[j]!;
      ball.y = y[j + 1]!;
      ball.vx = y[j + 2]!;
      ball.vy = y[j + 3]!;
      ball.side = y[j + 4]!;
    }
    if (episode.options.damping.startsWith('ln-')) updateLankaraniHistory(episode);
    const end = derivative(y, episode),
      kinetic = kineticEnergy(episode.balls);
    const penetration = Math.max(0, ...end.forces.map((f) => f.delta));
    const geometricPenetration = Math.max(
      0,
      ...episode.pairs.map((p) => {
        const a = episode.balls[p.a]!,
          b = episode.balls[p.b]!;
        if (!a.active || !b.active) return 0;
        return D - Math.hypot(a.x - b.x, a.y - b.y);
      }),
    );
    episode.maxGeometricPenetration = Math.max(
      episode.maxGeometricPenetration,
      geometricPenetration,
    );
    episode.maxPenetration = Math.max(episode.maxPenetration, penetration);
    episode.maxEnergyGain = Math.max(
      episode.maxEnergyGain,
      kinetic + end.elastic - episode.initialEnergy,
    );
    episode.residualElastic = end.elastic;
    episode.finalEnergy = kinetic;
    const time = episode.start + episode.elapsed + elapsed;
    events.onCompliantSample?.({
      time,
      kinetic,
      elastic: end.elastic,
      maxPenetration: penetration,
      contacts: end.forces.length,
      step: h,
      normalDissipation: episode.normalDissipation,
      tangentialDissipation: episode.tangentialDissipation,
      balls: events.compliantStateSamples
        ? episode.balls.map(({ id, x, y, vx, vy, ux, uy, side, active }) => ({
            id,
            x,
            y,
            vx,
            vy,
            ux,
            uy,
            side,
            active,
          }))
        : undefined,
    });
    // Absolute floating point overlap bound, plus an explicit elastic energy gate.
    // No velocity projection or position separation takes place at handover.
    if (
      episode.substeps > 2 &&
      geometricPenetration < 1e-8 &&
      end.elastic <= Math.max(episode.initialEnergy * 1e-14, 1e-24)
    ) {
      episode.finished = true;
      episode.handoverGeometricPenetration = geometricPenetration;
      events.onCompliantBoundary?.({
        phase: 'end',
        time,
        balls: episode.balls.map((ball) => structuredClone(ball)),
        kinetic,
        elastic: end.elastic,
      });
      const reportingOrder = episode.options.transactional
        ? [...episode.pairs].sort((a, b) => (a.start ?? Infinity) - (b.start ?? Infinity))
        : episode.pairs;
      for (const p of reportingOrder)
        if (p.start !== null && p.j > 1e-7) {
          const ba = episode.balls[p.a]!,
            bb = episode.balls[p.b]!;
          events.onBallContact?.(ba, bb, Math.max(p.approach, (2 * p.j) / (1 + p.e)));
          events.onContactTrace?.({
            time: p.start,
            solver: 'compliant',
            iterations: episode.substeps,
            attempts: 1,
            residual: end.elastic,
            energyBefore: episode.initialEnergy,
            energyAfter: kinetic,
            duration: p.end - p.start,
            maxPenetration: p.penetration,
            contacts: [
              {
                a: ba.id,
                b: bb.id,
                nx: p.nx,
                ny: p.ny,
                approach: p.approach,
                slip: p.slip,
                normalImpulse: p.j,
                tangentImpulse: p.jt,
                restitution: p.e,
                friction: p.mu,
                target: 0,
              },
            ],
          });
        }
    }
    if (episode.elapsed + elapsed > 0.01)
      throw Error('Compliant episode did not resolve; no forced handover');
    if (episode.maxEnergyGain > episode.initialEnergy * 1e-6)
      throw Error('Non-passive compliant integration');
  }
  episode.elapsed += elapsed;
  return elapsed;
}
