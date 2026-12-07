import { describe, expect, it } from 'vitest';
import {
  createBall,
  createPerfectRack,
  createRandom,
  createTableGeometry,
  TABLE_7FT,
  BALL_DIAMETER as D,
  BALL_RADIUS as R,
  DEFAULT_PHYSICS,
  BreakPhysicsContext,
} from '../src';
import { advanceCompliant, createCompliantEpisode } from '../src/physics/compliant';
import { kineticEnergy } from '../src/physics/energy';
import type { CompliantOptions } from '../src/physics/compliantConfig';

const seed = '0123456789abcdef'.repeat(4);
export function lnElementary(
  kind: string,
  h = 1e-6,
  speed = 3000,
  e = 0.94,
  calibrated = true,
  reverse = false,
  damping: CompliantOptions['damping'] = 'ln-energy',
  floor = 1,
) {
  const random = createRandom(1),
    table = createTableGeometry(TABLE_7FT);
  const balls =
    kind === 'rack'
      ? createPerfectRack(table, random)
      : [createBall(0, 800, 500, random), createBall(1, 800 + D, 500, random)];
  if (kind === 'rack') balls[0]!.x = balls[1]!.x - D;
  balls[0]!.vx = speed;
  if (kind === 'oblique') {
    balls[0]!.x = 800 + D - (D * Math.sqrt(3)) / 2;
    balls[0]!.y = 500 + D / 2;
    balls[0]!.side = 700;
  }
  if (kind === 'chain')
    balls.push(createBall(2, 800 + 2 * D, 500, random), createBall(3, 800 + 3 * D, 500, random));
  if (kind === 'triangle')
    balls.push(
      createBall(2, 800 + D + (D * Math.sqrt(3)) / 2, 500 - D / 2, random),
      createBall(3, 800 + D + (D * Math.sqrt(3)) / 2, 500 + D / 2, random),
    );
  const p = balls.reduce((s, b) => [s[0]! + b.vx, s[1]! + b.vy], [0, 0]);
  const angular = () => balls.reduce((s, b) => s + b.x * b.vy - b.y * b.vx + 0.4 * R * b.side, 0);
  const l = angular(),
    energy = kineticEnergy(balls);
  const context = new BreakPhysicsContext(
    balls,
    seed,
    {
      deformable: true,
      restitutionVariation: 0,
      ballFriction: kind === 'oblique' ? 0.05 : 0,
      contactModel: {
        damping,
        transactional: true,
        lnCalibration: calibrated,
        localSpeedScale: floor,
      },
    },
    { ...DEFAULT_PHYSICS, ballRestitution: e },
  );
  const ep = createCompliantEpisode(
    reverse ? [...balls].reverse() : balls,
    context,
    0,
    speed,
    {},
    h,
  );
  while (!ep.finished) advanceCompliant(ep, 0.001);
  const pEnd = balls.reduce((s, b) => [s[0]! + b.vx, s[1]! + b.vy], [0, 0]);
  return {
    balls,
    ep,
    energy,
    velocities: balls.flatMap((b) => [b.vx, b.vy, b.side]),
    restitution: (balls[1]!.vx - balls[0]!.vx) / speed,
    momentumError: Math.hypot(pEnd[0]! - p[0]!, pEnd[1]! - p[1]!) / speed,
    angularError: Math.abs(angular() - l) / Math.max(1, speed * D),
    closure:
      (kineticEnergy(balls) - energy + ep.normalDissipation + ep.tangentialDissipation) / energy,
  };
}
describe('A — LN energético aceito, sem mutar histórico nas derivadas', () => {
  it('a aproximação nominal não finge restituição exata; a calibração é explícita', () => {
    const nominal = lnElementary('head', 0.5e-6, 3000, 0.94, false);
    expect(Math.abs(nominal.restitution - 0.94)).toBeGreaterThan(0.001);
    const calibrated = lnElementary('head', 0.5e-6);
    expect(Math.abs(calibrated.restitution - 0.94)).toBeLessThan(0.001);
  });
  it.each([150, 1000, 3000, 9000])('restituição isolada e passividade em %s mm/s', (speed) => {
    for (const e of [0.91, 0.94, 0.97, 1]) {
      const r = lnElementary('head', 0.5e-6, speed, e);
      expect(Math.abs(r.restitution - e)).toBeLessThan(0.001);
      expect(r.momentumError).toBeLessThan(1e-8);
      expect(r.ep.maxEnergyGain / r.energy).toBeLessThan(1e-6);
      expect(Math.abs(r.closure)).toBeLessThan(1e-6);
    }
  });
  it.each(['head', 'oblique', 'chain', 'triangle', 'rack'])(
    'convergência, ordem e momento: %s',
    (kind) => {
      const [coarse, a, b] = [2e-6, 1e-6, 0.5e-6].map((h) => lnElementary(kind, h));
      const reversed = lnElementary(kind, 1e-6, 3000, 0.94, true, true);
      for (const r of [coarse, a, b, reversed]) {
        expect(r.momentumError).toBeLessThan(1e-8);
        expect(r.angularError).toBeLessThan(1e-6);
        expect(r.ep.maxEnergyGain / r.energy).toBeLessThan(1e-6);
        expect(r.ep.handoverGeometricPenetration).toBeLessThan(1e-8);
        expect(Math.abs(r.closure)).toBeLessThan(1e-6);
      }
      expect(
        Math.max(...a.velocities.map((v, i) => Math.abs(v - b.velocities[i]!) / 3000)),
      ).toBeLessThan(0.001);
      expect(
        Math.max(...a.velocities.map((v, i) => Math.abs(v - reversed.velocities[i]!) / 3000)),
      ).toBeLessThan(1e-8);
    },
  );
  it('rollback restaura histórico de todos os pares e não emite amostras rejeitadas', () => {
    const balls = [createBall(0, 800, 500), createBall(1, 800 + D, 500)];
    balls[0]!.vx = 3000;
    const context = new BreakPhysicsContext(balls, seed, {
      deformable: true,
      restitutionVariation: 0,
      contactModel: { damping: 'ln-energy', transactional: true, lnCalibration: true },
    });
    const ep = createCompliantEpisode(balls, context, 0, 3000);
    ep.pairs[0]!.k = NaN;
    const before = structuredClone(ep);
    let samples = 0;
    expect(() => advanceCompliant(ep, 0.001, { onCompliantSample: () => samples++ })).toThrow(
      'Non-finite',
    );
    expect(ep).toEqual(before);
    expect(samples).toBe(0);
  });
  it('contato interno recebe referência crescente, não a primeira velocidade microscópica congelada', () => {
    const r = lnElementary('chain');
    expect(r.ep.normalDissipation).toBeGreaterThan(0);
    expect(r.ep.pairs.filter((p) => p.start !== null).length).toBeGreaterThan(1);
    expect(r.ep.elapsed).toBeLessThan(0.01);
  });
});
