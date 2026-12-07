import { describe, expect, it } from 'vitest';
import {
  createMicroRack,
  createPerfectRack,
  createTableGeometry,
  TABLE_7FT,
  createRandom,
  BALL_DIAMETER as D,
  BALL_RADIUS as R,
  createBall,
  BreakPhysicsContext,
  DEFAULT_PHYSICS,
} from '../src';
import { elementary } from '../../../scripts/sbp2/elementary';
import { physicalSeed } from '../../../scripts/sbp2/run';
import { assertCompatible, canonical, hash } from '../../../scripts/sbp3/identity';
import { createCompliantEpisode, advanceCompliant } from '../src/physics/compliant';

const table = createTableGeometry(TABLE_7FT);
describe('SBP3 — geometria e persistência', () => {
  it.each([0, 0.005, 0.01, 0.025, 0.05, 0.1])(
    'microfolga física %s é consistente e não muda ápice/diâmetro',
    (gap) => {
      for (let seed = 1; seed <= 40; seed++) {
        const balls = createMicroRack(table, createRandom(seed), physicalSeed(seed), gap);
        const perfect = createPerfectRack(table, createRandom(seed));
        expect(balls[0]).toEqual(perfect[0]);
        expect(balls[1]).toEqual(perfect[1]);
        for (let a = 1; a < 16; a++)
          for (let b = a + 1; b < 16; b++) {
            const distance = Math.hypot(balls[a]!.x - balls[b]!.x, balls[a]!.y - balls[b]!.y);
            expect(distance).toBeGreaterThanOrEqual(D - 1e-9);
            const nominal = Math.hypot(
              perfect[a]!.x - perfect[b]!.x,
              perfect[a]!.y - perfect[b]!.y,
            );
            if (Math.abs(nominal - D) < 1e-7) expect(distance - D).toBeLessThanOrEqual(gap + 1e-9);
          }
        expect(balls.every((b) => b.vx === 0 && b.vy === 0 && b.side === 0)).toBe(true);
      }
    },
  );
  it('retomada rejeita mudança em fonte, esquema, configuração ou seed', () => {
    const value = { schema: 3, engine: hash('source'), seed: 1, config: { gap: 0.01 } };
    expect(() => assertCompatible(JSON.parse(canonical(value)), value)).not.toThrow();
    for (const changed of [
      { ...value, schema: 4 },
      { ...value, engine: hash('changed') },
      { ...value, seed: 2 },
      { ...value, config: { gap: 0.02 } },
    ])
      expect(() => assertCompatible(changed, value)).toThrow();
  });
});
describe('SBP3 — gates físicos', () => {
  it('contato simultâneo com tabela converge ao reduzir o subpasso local', () => {
    const states = [1e-6, 0.5e-6, 0.25e-6].map((h) => {
      const balls = [createBall(0, 600, R + D), createBall(1, 600, R)];
      balls[0]!.vy = -3000;
      const context = new BreakPhysicsContext(balls, physicalSeed(3), {
        deformable: true,
        restitutionVariation: 0,
        contactModel: { allowCushions: true },
      });
      const ep = createCompliantEpisode(balls, context, 0, 3000, {}, h);
      while (!ep.finished) advanceCompliant(ep, 0.001, {}, { table, params: DEFAULT_PHYSICS });
      return balls.flatMap((b) => [b.vx, b.vy, b.side]);
    });
    expect(Math.max(...states[1]!.map((x, i) => Math.abs(x - states[2]![i]!) / 3000))).toBeLessThan(
      0.001,
    );
  });
  it.each(['global', 'local', 'viscoelastic'] as const)(
    'calibra %s no ponto de referência',
    (damping) => {
      const r = elementary('head', 0.5e-6, 0, false, 0.94, 3000, { damping });
      expect(Math.abs(r.restitution - 0.94)).toBeLessThan(0.001);
      expect(r.momentumError).toBeLessThan(1e-8);
      expect(r.ep.maxEnergyGain / r.energy).toBeLessThan(1e-6);
    },
  );
  it.each(['head', 'oblique', 'chain', 'triangle', 'rack'])(
    'viscoelasticidade converge e conserva momento em %s',
    (kind) => {
      const a = elementary(kind, 1e-6, 0.05, false, 0.94, 3000, { damping: 'viscoelastic' });
      const b = elementary(kind, 0.5e-6, 0.05, false, 0.94, 3000, { damping: 'viscoelastic' });
      const c = elementary(kind, 1e-6, 0.05, true, 0.94, 3000, { damping: 'viscoelastic' });
      expect(
        Math.max(...a.velocities.map((v, i) => Math.abs(v - b.velocities[i]!) / 3000)),
      ).toBeLessThan(0.001);
      expect(
        Math.max(...a.velocities.map((v, i) => Math.abs(v - c.velocities[i]!) / 3000)),
      ).toBeLessThan(1e-8);
      expect(a.momentumError).toBeLessThan(1e-8);
      expect(a.angularError).toBeLessThan(1e-6);
      expect(a.ep.handoverGeometricPenetration).toBeLessThan(1e-8);
    },
  );
  it('folga efetiva incompatível não força handover nem separação artificial', () => {
    expect(() => elementary('rack', 1e-6, 0, false, 0.94, 3000, { effectiveGap: 0.1 })).toThrow(
      'did not resolve',
    );
  });
  it('troca com a tabela aprovada ocorre durante um episódio sem falha de execução', () => {
    // Contact chain next to the top cushion; not a change to its geometry or coefficients.
    const balls = [createBall(0, 600, R + D), createBall(1, 600, R)];
    balls[0]!.vy = -3000;
    const context = new BreakPhysicsContext(balls, physicalSeed(3), {
      deformable: true,
      restitutionVariation: 0,
      contactModel: { allowCushions: true },
    });
    const episode = createCompliantEpisode(balls, context, 0, 3000);
    let cushions = 0;
    while (!episode.finished)
      advanceCompliant(
        episode,
        0.001,
        { onCushionContact: () => cushions++ },
        { table, params: DEFAULT_PHYSICS },
      );
    expect(cushions).toBeGreaterThan(0);
    expect(episode.handoverGeometricPenetration).toBeLessThan(1e-8);
    expect(episode.maxEnergyGain / episode.initialEnergy).toBeLessThan(1e-6);
  });
});
