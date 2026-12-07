import { describe, expect, it } from 'vitest';
import { createBall, DEFAULT_PHYSICS } from '../src';
import { resolveBallContact, resolveCushionContact } from '../src/physics/collisions';
import { runRecoil } from '../../../scripts/cue-recoil/run';
import { beforeRigid } from '../../../scripts/cue-recoil/state';
import { freePath } from '../../../scripts/cue-recoil/free-path';
import { applyClothFriction } from '../src/physics/friction';
import { resolveBallCluster } from '../src/physics/cluster';
import { advanceCompliant, createCompliantEpisode } from '../src/physics/compliant';
import { BreakPhysicsContext } from '../src';

describe('instrumentação complementar da branca', () => {
  it.each([
    [-6316.6, 515.025],
    [-1342.75, 520],
    [-1342.75, 4706],
  ])('previsão independente de recuo livre converge com o feltro aprovado (%s,%s)', (v, u) => {
    const predicted = freePath(v!, u!);
    const b = createBall(0, 0, 0);
    b.vx = v!;
    b.ux = u!;
    let min = 0;
    for (let i = 0; i < 2e6 && (b.vx < 0 || b.ux < 0); i++) {
      applyClothFriction(b, 1e-5, DEFAULT_PHYSICS);
      b.x += b.vx * 1e-5;
      min = Math.min(min, b.x);
    }
    expect(Math.abs(-min - predicted.maxDistance)).toBeLessThan(1);
  });
  it('o grupo rígido de uma cadeia se comporta como massa composta, sem perder momento', () => {
    for (const n of [1, 3, 15]) {
      const balls = Array.from({ length: n + 1 }, (_, i) => createBall(i, i * 57.15, 0));
      balls[0]!.vx = 3000;
      resolveBallCluster(balls, [balls[0]!, balls[1]!], DEFAULT_PHYSICS, {});
      expect(balls[0]!.vx / 3000).toBeCloseTo((1 - n * 0.94) / (n + 1), 8);
      expect(balls.reduce((sum, b) => sum + b.vx, 0)).toBeCloseTo(3000, 7);
    }
  });
  it('a onda de contato deformável não impõe o mesmo recuo composto à cadeia', () => {
    const balls = Array.from({ length: 4 }, (_, i) => createBall(i, i * 57.15, 0));
    balls[0]!.vx = 3000;
    const context = new BreakPhysicsContext(balls, '0123456789abcdef'.repeat(4), {
      deformable: true,
      restitutionVariation: 0,
    });
    const ep = createCompliantEpisode(balls, context, 0, 3000);
    while (!ep.finished) advanceCompliant(ep, 0.001);
    expect(balls[0]!.vx / 3000).toBeCloseTo(-0.05141463, 6);
    expect(balls.reduce((sum, b) => sum + b.vx, 0)).toBeCloseTo(3000, 7);
  });
  it('inverte os impulsos bola–bola e recupera os três eixos sem modificar estados', () => {
    const a = createBall(0, 0, 0),
      b = createBall(1, 57.15, 0);
    a.vx = 3000;
    a.vy = 100;
    a.ux = 500;
    a.uy = -200;
    a.side = 80;
    const before = { ...a },
      other = { ...b };
    resolveBallContact(a, b, DEFAULT_PHYSICS, undefined, {
      onContactTrace: (trace) => {
        const recovered = beforeRigid(a, trace),
          recoveredOther = beforeRigid(b, trace);
        for (const key of ['vx', 'vy', 'ux', 'uy', 'side'] as const) {
          expect(recovered[key]).toBeCloseTo(before[key], 9);
          expect(recoveredOther[key]).toBeCloseTo(other[key], 9);
        }
      },
    });
    expect(a.vx).not.toBe(before.vx);
  });
  it('reconstrói chegada e inversão angular de uma tabela sem mudar seus coeficientes', () => {
    const b = createBall(0, 28.575, 500);
    b.vx = -2000;
    b.vy = 100;
    b.ux = -700;
    b.uy = 10;
    b.side = 70;
    const before = { ...b };
    resolveCushionContact(
      b,
      { x1: 0, y1: 0, x2: 0, y2: 1000, dx: 0, dy: 1000, lengthSq: 1e6 },
      DEFAULT_PHYSICS,
      {
        onContactTrace: (trace) => {
          const recovered = beforeRigid(b, trace);
          for (const key of ['vx', 'vy', 'ux', 'uy', 'side'] as const)
            expect(recovered[key]).toBeCloseTo(before[key], 9);
        },
      },
    );
    expect(b.vx).toBe(1520);
    expect(b.ux).toBe(420);
  });
  it.each(['V0', 'V17-hunt'])(
    'observar %s não altera a partida nem descarta o giro natural',
    (variant) => {
      const observed = runRecoil(variant, 1),
        plain = runRecoil(variant, 1, 'strong', false);
      expect(observed.finalAll).toEqual(plain.finalAll);
      expect(observed.episode!.before.ux).toBeGreaterThan(0);
      expect(observed.episode!.horizontalSpinResidual).toBeLessThan(1e-8);
      expect(observed.episode!.velocityReconstructionError).toBeLessThan(1e-8);
      expect(observed.episode!.momentumError).toBeLessThan(1e-8);
      expect(observed.episode!.angularError).toBeLessThan(1e-6);
      expect(observed.episode!.relativeEnergyGain).toBeLessThan(1e-6);
      expect(observed.maxClothGain).toBe(0);
      expect(observed.settled && observed.finite).toBe(true);
      if (variant === 'V0') {
        expect(observed.sequence).toBe(true);
        expect(observed.episode!.end).toBeLessThan(observed.rear!.time);
        expect(observed.rear!.time).toBeLessThan(observed.returned!.time);
        expect(observed.returned!.time).toBeLessThan(observed.afterReturn!.time);
      }
    },
  );
});
