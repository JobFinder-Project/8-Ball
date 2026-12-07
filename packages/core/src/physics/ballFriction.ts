import type { Ball } from '../ball';

/** Impulso tangencial/m, n de a para b. I=2mR²/5 ⇒ massa efetiva m/7. */
export function applyBallTangent(a: Ball, b: Ball, nx: number, ny: number, impulse: number): void {
  const tx = -ny,
    ty = nx;
  a.vx -= impulse * tx;
  a.vy -= impulse * ty;
  b.vx += impulse * tx;
  b.vy += impulse * ty;
  // Ambos recebem torque no mesmo sentido; momento angular orbital compensa.
  a.side -= 2.5 * impulse;
  b.side -= 2.5 * impulse;
}

export function ballTangentSlip(a: Ball, b: Ball, nx: number, ny: number): number {
  return (b.vx - a.vx) * -ny + (b.vy - a.vy) * nx - a.side - b.side;
}
