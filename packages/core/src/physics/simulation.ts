import type { Ball } from '../ball';
import { DEFAULT_PHYSICS, SIMULATION_STEP, type PhysicsParams } from '../constants';
import { orthonormalize } from '../math/mat3';
import type { Segment, TableGeometry } from '../table/types';
import { resolveBallContact, resolveCushionContact } from './collisions';
import { resolveBallCluster } from './cluster';
import { bufferedEvents, type SimulationEvents } from './events';
import { applyClothFriction } from './friction';
import { integrateOrientation } from './orientation';
import { detectPocket } from './pockets';
import { ballContactTime, cushionContactTime } from './sweep';
import type { BreakPhysicsContext } from './breakPhysics';
import { kineticEnergy, ballKineticEnergy, energyState } from './energy';
import {
  advanceCompliant,
  createCompliantEpisode,
  compliantElasticEnergy,
  type CompliantEpisode,
} from './compliant';

export interface Simulation {
  table: TableGeometry;
  balls: Ball[];
  params: PhysicsParams;
  steps: number;
  time: number;
  /** Ausente fora da saída: nenhum parâmetro SBP vaza para o jogo convencional. */
  breakPhysics?: BreakPhysicsContext;
  /** Experimental first-impact episode only; absent in the default engine. */
  compliant?: CompliantEpisode;
}

export function createSimulation(
  table: TableGeometry,
  balls: Ball[],
  params: PhysicsParams = DEFAULT_PHYSICS,
): Simulation {
  return { table, balls, params, steps: 0, time: 0 };
}

export function isMoving(balls: readonly Ball[]): boolean {
  for (const b of balls) if (b.active && (b.vx || b.vy || b.ux || b.uy || b.side)) return true;
  return false;
}

/** Avança a simulação um passo de `dt` segundos. */
export function step(
  sim: Simulation,
  dt: number = SIMULATION_STEP,
  events: SimulationEvents = {},
): void {
  if (
    sim.compliant?.finished ||
    !(sim.breakPhysics?.contactOptions.transactional || sim.compliant?.options.transactional)
  ) {
    stepInternal(sim, dt, events);
    return;
  }
  const balls = sim.balls.map((ball) => structuredClone(ball));
  const original = sim.compliant;
  const episode = original
    ? { ...original, pairs: original.pairs.map((pair) => ({ ...pair })) }
    : null;
  const context = sim.breakPhysics;
  const time = sim.time,
    steps = sim.steps;
  const buffered = bufferedEvents(events);
  try {
    stepInternal(sim, dt, buffered.events);
  } catch (error) {
    for (let i = 0; i < sim.balls.length; i++) {
      const ball = sim.balls[i]!;
      delete ball.pendingEffect;
      Object.assign(ball, balls[i]);
    }
    sim.time = time;
    sim.steps = steps;
    if (original && episode) {
      Object.assign(original, episode);
      sim.compliant = original;
    } else delete sim.compliant;
    if (context) sim.breakPhysics = context;
    else delete sim.breakPhysics;
    throw error;
  }
  // Observer exceptions are not a failed integration attempt: state is accepted.
  buffered.flush();
}

function stepInternal(
  sim: Simulation,
  dt: number = SIMULATION_STEP,
  events: SimulationEvents = {},
): void {
  const { balls, params, table } = sim;
  const ledgerObserver = events.onEnergyLedger;
  const energyBefore = ledgerObserver
    ? energyState(balls, sim.compliant ? compliantElasticEnergy(sim.compliant) : 0)
    : null;
  const priorNormal = sim.compliant?.normalDissipation ?? 0;
  const priorTangential = sim.compliant?.tangentialDissipation ?? 0;
  const priorCorrection = sim.compliant?.correctionWork ?? 0;
  let cueEffectWork = 0,
    clothDissipation = 0,
    cushionDissipation = 0,
    rigidDissipation = 0,
    capturedEnergy = 0;
  if (ledgerObserver) {
    const original = events;
    events = {
      ...events,
      onEnergyChange(source, delta) {
        if (source === 'cue-effect') cueEffectWork += delta;
        if (source === 'cloth') clothDissipation -= delta;
        if (source === 'cushion') cushionDissipation -= delta;
        if (source === 'pocket') capturedEnergy -= delta;
        original.onEnergyChange?.(source, delta);
      },
    };
  }
  const traced = !!events.onContactTrace;
  const at = (time: number): SimulationEvents =>
    traced ? { ...events, diagnosticTime: time } : events;
  // Empates de tempo entre contatos não podem depender da cor/número das bolas
  // nem da ordem recebida do servidor. Mantém a lista pública intacta (índice=id).
  const contactOrder = balls.filter((ball) => ball.active).sort((a, b) => a.x - b.x || a.y - b.y);

  const observed = !!events.onEnergyChange;
  const beforeCloth = observed ? kineticEnergy(balls) : 0;
  for (const ball of balls) {
    if (!ball.active) continue;
    applyClothFriction(ball, dt, params);
    integrateOrientation(ball, dt);
  }
  if (observed) events.onEnergyChange!('cloth', kineticEnergy(balls) - beforeCloth);

  // Atrito/giro continuam em passos fixos; dentro de cada passo os impactos
  // ocorrem no instante de contato, não na normal de uma sobreposição tardia.
  let remaining = dt;
  for (let impacts = 0; remaining > 1e-12 && impacts < 64; impacts++) {
    if (sim.compliant && !sim.compliant.finished) {
      // Initial rack is far from walls. Reject unsupported wall encounters rather
      // than silently skip CCD or apply a second ball solver to elastic contacts.
      if (!sim.compliant.options.allowCushions)
        for (const ball of contactOrder)
          for (const segment of table.cushions)
            if (cushionContactTime(ball, segment, remaining) < remaining)
              throw Error('Experimental compliant episode reached a cushion');
      const before = observed ? kineticEnergy(balls) : 0;
      let cushionDelta = 0;
      const compliantEvents = observed
        ? {
            ...events,
            onEnergyChange(
              source: Parameters<NonNullable<SimulationEvents['onEnergyChange']>>[0],
              delta: number,
            ) {
              if (source === 'cushion') cushionDelta += delta;
              events.onEnergyChange?.(source, delta);
            },
          }
        : events;
      const used = advanceCompliant(sim.compliant, remaining, compliantEvents, { table, params });
      remaining -= used;
      // The window includes internal wall impulses. Their delta has already
      // been emitted as 'cushion'; subtract it from the aggregate exactly once.
      if (observed) events.onEnergyChange!('ball', kineticEnergy(balls) - before - cushionDelta);
      continue;
    }
    let time = Infinity;
    let pair: [Ball, Ball] | null = null;
    let wall: { ball: Ball; segment: Segment } | null = null;
    for (let i = 0; i < contactOrder.length; i++) {
      const a = contactOrder[i]!;
      if (!a.active) continue;
      for (let j = i + 1; j < contactOrder.length; j++) {
        const b = contactOrder[j]!;
        if (!b.active) continue;
        const at = ballContactTime(a, b, remaining);
        if (at < time) {
          time = at;
          pair = [a, b];
          wall = null;
        }
      }
      if (a.vx === 0 && a.vy === 0) continue;
      for (const segment of table.cushions) {
        const at = cushionContactTime(a, segment, remaining);
        if (at < time) {
          time = at;
          wall = { ball: a, segment };
          pair = null;
        }
      }
    }
    if (!Number.isFinite(time)) break;
    move(time);
    remaining -= time;
    if (pair) {
      if (sim.breakPhysics?.config.deformable && !sim.compliant) {
        sim.compliant = createCompliantEpisode(
          contactOrder,
          sim.breakPhysics,
          sim.time + dt - remaining,
          Math.hypot(pair[0].vx - pair[1].vx, pair[0].vy - pair[1].vy),
          events,
        );
        continue;
      }
      const before = observed ? kineticEnergy(balls) : 0;
      const effectBefore = cueEffectWork;
      resolveBallCluster(
        contactOrder,
        pair,
        params,
        at(sim.time + dt - remaining),
        sim.breakPhysics,
      );
      if (observed) events.onEnergyChange!('ball', kineticEnergy(balls) - before);
      if (ledgerObserver)
        rigidDissipation += before - kineticEnergy(balls) + cueEffectWork - effectBefore;
    } else if (wall) {
      const before = observed ? ballKineticEnergy(wall.ball) : 0;
      const effectBefore = cueEffectWork;
      const speed = resolveCushionContact(
        wall.ball,
        wall.segment,
        params,
        at(sim.time + dt - remaining),
      );
      if (observed) events.onEnergyChange!('cushion', ballKineticEnergy(wall.ball) - before);
      if (ledgerObserver) cushionDissipation += cueEffectWork - effectBefore;
      if (speed > 0) events.onCushionContact?.(wall.ball, speed);
    }
  }
  move(remaining);

  function move(seconds: number) {
    for (const ball of balls)
      if (ball.active) {
        ball.x += ball.vx * seconds;
        ball.y += ball.vy * seconds;
      }
  }

  // Corrige também sobreposições preexistentes/contatos simultâneos no rack.
  for (let i = 0; (!sim.compliant || sim.compliant.finished) && i < contactOrder.length; i++) {
    const a = contactOrder[i]!;
    if (!a.active) continue;
    for (let j = i + 1; j < contactOrder.length; j++) {
      const b = contactOrder[j]!;
      if (!b.active) continue;
      const before = observed ? ballKineticEnergy(a) + ballKineticEnergy(b) : 0;
      const effectBefore = cueEffectWork;
      const speed = resolveBallContact(a, b, params, sim.breakPhysics, at(sim.time + dt));
      if (observed)
        events.onEnergyChange!('ball', ballKineticEnergy(a) + ballKineticEnergy(b) - before);
      if (speed > 0) events.onBallContact?.(a, b, speed);
      if (ledgerObserver)
        rigidDissipation +=
          before - ballKineticEnergy(a) - ballKineticEnergy(b) + cueEffectWork - effectBefore;
    }
  }

  for (const ball of balls) {
    if (!ball.active) continue;
    for (const s of table.cushions) {
      const before = observed ? ballKineticEnergy(ball) : 0;
      const effectBefore = cueEffectWork;
      const speed = resolveCushionContact(ball, s, params, at(sim.time + dt));
      if (observed) events.onEnergyChange!('cushion', ballKineticEnergy(ball) - before);
      if (ledgerObserver) cushionDissipation += cueEffectWork - effectBefore;
      if (speed > 0) events.onCushionContact?.(ball, speed);
    }
  }

  for (const ball of balls) {
    if (!ball.active) continue;
    const pocket = detectPocket(ball, table);
    if (pocket) {
      events.onCaptureTrace?.(ball, pocket, sim.time + dt);
      if (observed) events.onEnergyChange!('pocket', -ballKineticEnergy(ball));
      const elasticBeforeCapture =
        ledgerObserver && sim.compliant ? compliantElasticEnergy(sim.compliant) : 0;
      ball.active = false;
      ball.vx = ball.vy = ball.ux = ball.uy = ball.side = 0;
      delete ball.pendingEffect;
      events.onPocket?.(ball, pocket);
      if (ledgerObserver && sim.compliant)
        capturedEnergy += elasticBeforeCapture - compliantElasticEnergy(sim.compliant);
    }
  }

  sim.time += dt;
  if (ledgerObserver && energyBefore) {
    const after = energyState(balls, sim.compliant ? compliantElasticEnergy(sim.compliant) : 0);
    const normalDissipation = (sim.compliant?.normalDissipation ?? 0) - priorNormal;
    const tangentialDissipation = (sim.compliant?.tangentialDissipation ?? 0) - priorTangential;
    const correctionWork = (sim.compliant?.correctionWork ?? 0) - priorCorrection;
    const numericalResidual =
      after.total -
      energyBefore.total -
      cueEffectWork +
      normalDissipation +
      tangentialDissipation +
      clothDissipation +
      cushionDissipation +
      rigidDissipation +
      capturedEnergy -
      correctionWork;
    ledgerObserver({
      start: sim.time - dt,
      end: sim.time,
      before: energyBefore,
      after,
      cueEffectWork,
      externalWork: 0,
      normalDissipation,
      tangentialDissipation,
      clothDissipation,
      cushionDissipation,
      rigidDissipation,
      capturedEnergy,
      correctionWork,
      numericalResidual,
    });
  }
  if (++sim.steps % 400 === 0) for (const ball of balls) orthonormalize(ball.orientation);
  if (sim.breakPhysics && !isMoving(balls)) delete sim.breakPhysics;
}

/** Avança `elapsed` segundos em passos fixos. Retorna o tempo que sobrou (menor que um passo). */
export function advance(
  sim: Simulation,
  elapsed: number,
  events?: SimulationEvents,
  maxSteps = 80,
): number {
  let remaining = elapsed;
  let n = 0;
  while (remaining + 1e-12 >= SIMULATION_STEP && n < maxSteps) {
    step(sim, SIMULATION_STEP, events);
    remaining -= SIMULATION_STEP;
    n++;
  }
  return n >= maxSteps ? 0 : Math.max(0, remaining);
}

/** Roda até todas as bolas pararem. Útil para servidor, testes e IA. */
export function simulateUntilRest(
  sim: Simulation,
  events?: SimulationEvents,
  maxSeconds = 60,
): number {
  let t = 0;
  while (isMoving(sim.balls) && t < maxSeconds) {
    step(sim, SIMULATION_STEP, events);
    t += SIMULATION_STEP;
  }
  return t;
}
