import { BALL_RADIUS as R, type Ball, type ContactTrace } from '../../packages/core/src';
export const MASS = 0.17;
export function state(b: Ball, time: number) {
  const translation = 0.5 * (b.vx ** 2 + b.vy ** 2),
    rotation = 0.2 * (b.ux ** 2 + b.uy ** 2 + b.side ** 2);
  return {
    time,
    x: b.x,
    y: b.y,
    vx: b.vx,
    vy: b.vy,
    ux: b.ux,
    uy: b.uy,
    side: b.side,
    omega: [-b.uy / R, b.ux / R, b.side / R],
    speed: Math.hypot(b.vx, b.vy),
    slip: [b.vx - b.ux, b.vy - b.uy],
    slipSpeed: Math.hypot(b.vx - b.ux, b.vy - b.uy),
    translation,
    rotation,
    joules: ((translation + rotation) * MASS) / 1e6,
    phase: !b.active
      ? 'captured'
      : Math.hypot(b.vx, b.vy, b.ux, b.uy) === 0
        ? 'rest'
        : Math.hypot(b.vx - b.ux, b.vy - b.uy) < 1e-7
          ? 'rolling'
          : 'sliding',
    active: b.active,
  };
}
export type CueState = ReturnType<typeof state>;
/** Invert the recorded instantaneous impulse, not a backwards simulation. */
export function beforeRigid(b: Ball, trace: ContactTrace, rollReversal = 0.6) {
  const before = { ...b };
  for (const p of trace.contacts) {
    if (p.a !== b.id && p.b !== b.id) continue;
    const tx = -p.ny,
      ty = p.nx;
    if (trace.solver === 'cushion') {
      before.vx -= p.normalImpulse * p.nx + p.tangentImpulse * tx;
      before.vy -= p.normalImpulse * p.ny + p.tangentImpulse * ty;
      const afterNormal = b.ux * p.nx + b.uy * p.ny;
      if (!rollReversal) throw Error('Cannot reconstruct zero-reversal cushion spin');
      before.ux += (-1 / rollReversal - 1) * afterNormal * p.nx;
      before.uy += (-1 / rollReversal - 1) * afterNormal * p.ny;
    } else {
      const sign = p.a === b.id ? 1 : -1;
      before.vx += sign * (p.normalImpulse * p.nx + p.tangentImpulse * tx);
      before.vy += sign * (p.normalImpulse * p.ny + p.tangentImpulse * ty);
    }
    before.side += 2.5 * p.tangentImpulse;
  }
  return before;
}
