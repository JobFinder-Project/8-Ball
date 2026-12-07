import { describe, expect, it } from 'vitest';
import {
  createBall,
  BALL_DIAMETER as D,
  BALL_RADIUS as R,
  BreakPhysicsContext,
  createPerfectRack,
  createRandom,
  createTableGeometry,
  TABLE_7FT,
} from '../src';
import { advanceCompliant, createCompliantEpisode, dampingFactor } from '../src/physics/compliant';
import { kineticEnergy } from '../src/physics/energy';
import type { Ball } from '../src/ball';

const seed = '0123456789abcdef'.repeat(4);
const momentum = (bs: Ball[]) => [
  bs.reduce((s, b) => s + b.vx, 0),
  bs.reduce((s, b) => s + b.vy, 0),
];
const angular = (bs: Ball[]) =>
  bs.reduce((s, b) => s + b.x * b.vy - b.y * b.vx + 0.4 * R * b.side, 0);
function fixture(kind: string) {
  if (kind === 'rack') {
    const balls = createPerfectRack(createTableGeometry(TABLE_7FT), createRandom(1));
    balls[0]!.x = balls[1]!.x - D;
    balls[0]!.vx = 9000;
    return balls;
  }
  const balls = [createBall(0, -D, 0), createBall(1, 0, 0)];
  balls[0]!.vx = 9000;
  if (kind === 'oblique') {
    balls[0]!.x = (-D * Math.sqrt(3)) / 2;
    balls[0]!.y = D / 2;
    balls[0]!.side = 1000;
  }
  if (kind === 'chain') balls.push(createBall(2, D, 0));
  if (kind === 'triangle')
    balls.push(
      createBall(2, (D * Math.sqrt(3)) / 2, -D / 2),
      createBall(3, (D * Math.sqrt(3)) / 2, D / 2),
    );
  return balls;
}
export function elementary(
  kind: string,
  h: number,
  mu = 0,
  reverse = false,
  e = 0.94,
  speed = 9000,
) {
  const balls = fixture(kind);
  balls[0]!.vx = speed;
  const context = new BreakPhysicsContext(balls, seed, {
    deformable: true,
    restitutionVariation: 0,
    ballFriction: mu,
  });
  const p = momentum(balls),
    l = angular(balls),
    energy = kineticEnergy(balls);
  const ep = createCompliantEpisode(
    reverse ? [...balls].reverse() : balls,
    context,
    0,
    speed,
    {},
    h,
  );
  // Explicit isolated e override, independent from the context's cached coefficients.
  for (const pair of ep.pairs) {
    pair.e = e;
    pair.alpha = dampingFactor(e, speed);
  }
  while (!ep.finished) advanceCompliant(ep, 0.001);
  const pf = momentum(balls),
    lf = angular(balls);
  return {
    ep,
    balls,
    energy,
    momentumError: Math.hypot(pf[0]! - p[0]!, pf[1]! - p[1]!) / speed,
    angularError: Math.abs(lf - l) / Math.max(1, speed * D),
    restitution: (balls[1]!.vx - balls[0]!.vx) / speed,
    velocities: balls.flatMap((b) => [b.vx, b.vy, b.side]),
  };
}

describe('Hertz/Hunt–Crossley experimental — gates antes das aberturas', () => {
  it('mantém rigidez por par simétrica, limitada e independente da ordem', () => {
    const balls = fixture('rack');
    const constant = new BreakPhysicsContext(balls, seed, { stiffnessVariation: 0 });
    const variable = new BreakPhysicsContext(balls, seed, { stiffnessVariation: 0.05 });
    const values = balls.slice(1).map(b => variable.contact(balls[0]!, b).stiffnessMultiplier);
    expect(values.some(value => value !== 1)).toBe(true);
    for (const b of balls.slice(1)) {
      expect(constant.contact(balls[0]!, b).stiffnessMultiplier).toBe(1);
      const value = variable.contact(balls[0]!, b).stiffnessMultiplier;
      expect(value).toBe(variable.contact(b, balls[0]!).stiffnessMultiplier);
      expect(value).toBeGreaterThan(0.95);
      expect(value).toBeLessThan(1.05);
    }
    expect(() => new BreakPhysicsContext(balls, seed, { stiffnessVariation: 0.1 })).toThrow();
  });
  it.each([150, 3000, 9000])('calibra restituição em %s mm/s sem ganho artificial', (speed) => {
    for (const e of [0.91, 0.94, 0.97, 1]) {
      const result = elementary('head', 0.5e-6, 0, false, e, speed);
      expect(Math.abs(result.restitution - e)).toBeLessThan(0.001);
      expect(result.ep.maxEnergyGain / result.energy).toBeLessThan(1e-6);
    }
  });
  it.each(['head', 'oblique', 'chain', 'triangle', 'rack'])(
    'conserva momento, é passivo e converge: %s',
    (kind) => {
      const values = [2e-6, 1e-6, 0.5e-6].map((h) =>
        elementary(kind, h, kind === 'oblique' ? 0.05 : 0),
      );
      for (const r of values) {
        expect(r.momentumError).toBeLessThan(1e-8);
        expect(r.angularError).toBeLessThan(1e-6);
        expect(r.ep.maxEnergyGain / r.energy).toBeLessThan(1e-6);
        expect(r.ep.residualElastic / r.energy).toBeLessThan(1e-14);
        expect(r.ep.maxPenetration).toBeLessThan(1);
      }
      const a = values[1]!.velocities,
        b = values[2]!.velocities;
      expect(Math.max(...a.map((x, i) => Math.abs(x - b[i]!) / 9000))).toBeLessThan(0.001);
    },
  );
  it.each(['head', 'oblique', 'chain', 'triangle', 'rack'])(
    'não depende da ordem de pares: %s',
    (kind) => {
      const a = elementary(kind, 1e-6, 0.05),
        b = elementary(kind, 1e-6, 0.05, true);
      expect(
        Math.max(...a.velocities.map((x, i) => Math.abs(x - b.velocities[i]!) / 9000)),
      ).toBeLessThan(1e-8);
    },
  );
  it('mantém simetria lateral no rack determinístico', () => {
    const { balls } = elementary('rack', 1e-6);
    const objects = balls.filter((b) => b.id !== 0).sort((a, b) => a.x - b.x || a.y - b.y);
    for (const b of objects) {
      const mirror = objects.reduce((best, a) =>
        Math.hypot(a.x - b.x, a.y + b.y - TABLE_7FT.width) <
        Math.hypot(best.x - b.x, best.y + b.y - TABLE_7FT.width)
          ? a
          : best,
      );
      expect(Math.abs(b.vx - mirror.vx) / 9000).toBeLessThan(1e-8);
      expect(Math.abs(b.vy + mirror.vy) / 9000).toBeLessThan(1e-8);
    }
  });
});
