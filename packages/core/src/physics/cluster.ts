import type { Ball } from '../ball';
import { BALL_DIAMETER, type PhysicsParams } from '../constants';
import { CONTACT_TOLERANCE, resolveBallContact } from './collisions';
import type { SimulationEvents } from './events';
import { activateCueEffect } from './strike';
import type { BreakPhysicsContext } from './breakPhysics';
import { applyBallTangent, ballTangentSlip } from './ballFriction';
import { kineticEnergy } from './energy';

/** Resolve o grupo de contatos ligado ao impacto, com impulsos acumulados. */
export function resolveBallCluster(
  balls: readonly Ball[],
  pair: readonly [Ball, Ball],
  params: PhysicsParams,
  events: SimulationEvents,
  sbp?: BreakPhysicsContext,
): void {
  const contacts: {
    a: Ball;
    b: Ball;
    nx: number;
    ny: number;
    approach: number;
    impulse: number;
    target: number;
    restitution: number;
    friction: number;
    tangent: number;
    fixed: number;
    slip: number;
  }[] = [];
  for (let i = 0; i < balls.length; i++)
    for (let j = i + 1; j < balls.length; j++) {
      const a = balls[i]!,
        b = balls[j]!;
      const dx = b.x - a.x,
        dy = b.y - a.y,
        d = Math.hypot(dx, dy);
      if (d < 1e-9 || d > BALL_DIAMETER + CONTACT_TOLERANCE) continue;
      const nx = dx / d,
        ny = dy / d;
      const approach = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
      const material = sbp?.contact(a, b);
      contacts.push({
        a,
        b,
        nx,
        ny,
        approach,
        impulse: 0,
        target: -params.ballRestitution * Math.max(0, approach),
        restitution: material?.restitution ?? params.ballRestitution,
        friction: material?.friction ?? 0,
        tangent: 0,
        fixed: 0,
        slip: events.onContactTrace ? ballTangentSlip(a, b, nx, ny) : 0,
      });
    }
  const connected = new Set<Ball>(pair);
  let added = true;
  while (added) {
    added = false;
    for (const c of contacts)
      if (connected.has(c.a) !== connected.has(c.b)) {
        connected.add(c.a);
        connected.add(c.b);
        added = true;
      }
  }
  const group = contacts.filter((c) => connected.has(c.a) && connected.has(c.b));
  if (group.length < 2) {
    const speed = resolveBallContact(pair[0], pair[1], params, sbp, events);
    if (speed > 0) events.onBallContact?.(pair[0], pair[1], speed);
    return;
  }
  for (const c of group)
    if (c.approach > 1e-8) {
      activateCueEffect(c.a, events);
      activateCueEffect(c.b, events);
    }
  const members = [...connected];
  const meanX = members.reduce((sum, ball) => sum + ball.vx, 0) / members.length;
  const meanY = members.reduce((sum, ball) => sum + ball.vy, 0) / members.length;
  const tangential = group.some((c) => c.friction > 0);
  const relativeEnergy = () =>
    members.reduce(
      (sum, ball) =>
        sum +
        (ball.vx - meanX) ** 2 +
        (ball.vy - meanY) ** 2 +
        (tangential ? 0.4 * ball.side ** 2 : 0),
      0,
    );
  const before = relativeEnergy();
  const traceBefore = events.onContactTrace ? kineticEnergy(members) : 0;
  let iterations = 0, attempts = 0, residual = 0;
  const incoming = members.map((ball) => ({ ball, vx: ball.vx, vy: ball.vy, side: ball.side }));
  let restitution = 1;
  // O alvo de restituição é o da chegada, não é recalculado a cada iteração.
  // Limita o impulso ACUMULADO, permitindo desfazer excessos de outra restrição.
  for (let attempt = 0; attempt < 9; attempt++) {
    attempts++;
    for (const state of incoming) {
      state.ball.vx = state.vx;
      state.ball.vy = state.vy;
      if (tangential) state.ball.side = state.side;
    }
    for (const c of group) {
      c.impulse = 0;
      c.tangent = 0;
      c.target = -restitution * c.restitution * Math.max(0, c.approach);
      c.fixed = 0;
    }
    if (sbp?.config.propagatedRestitution) {
      // Compressão conjunta pelo mesmo PGS. Contatos internos inicialmente parados
      // também transmitem impulso; a restituição age uma única vez nessa compressão.
      for (let iteration = 0; iteration < 512; iteration++) {
        iterations++;
        let largest = 0;
        for (const c of group) {
          const approach = (c.a.vx - c.b.vx) * c.nx + (c.a.vy - c.b.vy) * c.ny;
          const total = Math.max(0, c.impulse + approach / 2),
            j = total - c.impulse;
          c.impulse = total;
          largest = Math.max(largest, Math.abs(j));
          c.a.vx -= j * c.nx;
          c.a.vy -= j * c.ny;
          c.b.vx += j * c.nx;
          c.b.vy += j * c.ny;
        }
        if (largest < 1e-8) break;
      }
      for (const state of incoming) {
        state.ball.vx = state.vx;
        state.ball.vy = state.vy;
      }
      for (const c of group) {
        c.fixed = c.impulse * (1 + restitution * c.restitution);
        c.impulse = c.fixed;
        c.target = 0;
        c.a.vx -= c.fixed * c.nx;
        c.a.vy -= c.fixed * c.ny;
        c.b.vx += c.fixed * c.nx;
        c.b.vy += c.fixed * c.ny;
      }
    }
    for (let iteration = 0; iteration < 512; iteration++) {
      iterations++;
      let largest = 0;
      for (const c of group) {
        const approach = (c.a.vx - c.b.vx) * c.nx + (c.a.vy - c.b.vy) * c.ny;
        const total = Math.max(0, c.impulse - c.fixed + (approach - c.target) / 2) + c.fixed;
        const impulse = total - c.impulse;
        c.impulse = total;
        largest = Math.max(largest, Math.abs(impulse));
        c.a.vx -= impulse * c.nx;
        c.a.vy -= impulse * c.ny;
        c.b.vx += impulse * c.nx;
        c.b.vy += impulse * c.ny;
        if (c.friction) {
          const limit = c.friction * c.impulse;
          const totalT = Math.max(
            -limit,
            Math.min(limit, c.tangent - ballTangentSlip(c.a, c.b, c.nx, c.ny) / 7),
          );
          const jt = totalT - c.tangent;
          c.tangent = totalT;
          applyBallTangent(c.a, c.b, c.nx, c.ny, jt);
          largest = Math.max(largest, Math.abs(jt));
        }
      }
      residual = largest;
      if (largest < 1e-8) break;
    }
    if (relativeEnergy() <= before + 1e-6) break;
    // Contatos que já se afastavam podem tornar a restituição múltipla
    // incompatível com passividade. Refaz apenas com menos restituição, até
    // compressão inelástica no último caso: não escala velocidades tangenciais
    // nem altera o momento linear/angular com uma correção arbitrária.
    restitution = attempt === 7 ? 0 : restitution * 0.5;
  }
  events.onContactTrace?.({
    time: events.diagnosticTime ?? 0, solver: 'cluster', iterations, attempts, residual,
    energyBefore: traceBefore, energyAfter: kineticEnergy(members),
    contacts: group.map((c) => ({ a: c.a.id, b: c.b.id, nx: c.nx, ny: c.ny,
      approach: c.approach, slip: c.slip, normalImpulse: c.impulse, tangentImpulse: c.tangent,
      restitution: restitution * c.restitution, friction: c.friction, target: c.target })),
  });
  for (const c of group)
    if (c.impulse > 1e-7) {
      const speed = Math.max(c.approach, (2 * c.impulse) / (1 + restitution * c.restitution));
      events.onBallContact?.(c.a, c.b, speed);
    }
}
