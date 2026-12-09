import { describe, expect, it } from 'vitest';
import {
  BALL_DIAMETER as D,
  BALL_RADIUS as R,
  createRandom,
  createTableGeometry,
  TABLE_7FT,
  TABLE_9FT,
  createPerfectRack,
  BreakPhysicsContext,
} from '../src';
import { createSupportRack } from '../src/supportRack';
import { advanceCompliant, createCompliantEpisode } from '../src/physics/compliant';
import { kineticEnergy } from '../src/physics/energy';
import { physicalSeed } from '../../../scripts/sbp2/run';
import { breakProfile } from '../../game/src/breakProfiles';

const table = createTableGeometry(TABLE_7FT);
describe('montagem suportada experimental, sem giro global', () => {
  it.each([TABLE_7FT, TABLE_9FT])('preserva a cunha nominal exatamente na mesa %j', (spec) => {
    const geometry = createTableGeometry(spec);
    const perfect = createPerfectRack(geometry, createRandom(101))
      .filter((b) => b.id !== 0)
      .sort((a, b) => a.x - b.x || a.y - b.y)
      .slice(0, 3)
      .map((b) => [b.x, b.y]);
    const actual = createSupportRack(geometry, createRandom(101), physicalSeed(51001));
    expect(actual.geometry.slots.slice(0, 3).map((b) => [b.x, b.y])).toEqual(perfect);
  });
  it('mil geometrias: apoios, cunha fixa, centros microscópicos e nenhum reroll', () => {
    const unique = new Set<string>();
    for (let i = 51001; i < 52001; i++) {
      const a = createSupportRack(table, createRandom(101), physicalSeed(i));
      const b = createSupportRack(table, createRandom(202), physicalSeed(i));
      expect(a.geometry.slots.map(({ x, y }) => [x, y])).toEqual(
        b.geometry.slots.map(({ x, y }) => [x, y]),
      );
      expect(a.geometry.gaps.every((p) => p.gap > -1e-9)).toBe(true);
      expect(a.geometry.slots.slice(0, 3).every((p) => Math.hypot(p.dx, p.dy) < 1e-9)).toBe(true);
      expect(Math.max(...a.geometry.slots.map((p) => Math.hypot(p.dx, p.dy)))).toBeLessThan(0.24);
      for (let slot = 2; slot <= 15; slot++)
        expect(a.geometry.exactEdges.some((e) => e[1] === slot)).toBe(true);
      unique.add(JSON.stringify(a.geometry.slots.map(({ x, y }) => [x, y])));
      expect(
        a.balls.every((ball) =>
          [ball.vx, ball.vy, ball.ux, ball.uy, ball.side].every((v) => v === 0),
        ),
      ).toBe(true);
    }
    expect(unique.size).toBe(1000);
  });
  it('mesmo estado reproduzível; h/h2/h4, rótulos e reflexão conservam os gates físicos', () => {
    const run = (h: number, labels = 101, reflect = false, reverse = false) => {
      const { balls } = createSupportRack(table, createRandom(labels), physicalSeed(51001));
      balls[0]!.x = table.footSpot.x - D;
      balls[0]!.vx = 8793.99;
      balls[0]!.ux = 515.025;
      if (reflect)
        for (const b of balls) {
          b.y = table.spec.width - b.y;
          b.vy *= -1;
          b.uy *= -1;
          b.side *= -1;
        }
      const config = breakProfile('LAB-LN-SUPPORT').config;
      if (!config) throw Error('Missing experimental law');
      const context = new BreakPhysicsContext(balls, physicalSeed(51001), config);
      const order = reverse ? [...balls].reverse() : balls;
      const energy = kineticEnergy(balls);
      const momentum = () => balls.reduce((s, b) => [s[0]! + b.vx, s[1]! + b.vy], [0, 0]);
      const angular = () =>
        balls.reduce((s, b) => s + b.x * b.vy - b.y * b.vx + 0.4 * R * b.side, 0);
      const p = momentum(),
        l = angular();
      const episode = createCompliantEpisode(order, context, 0, 8793.99, {}, h);
      while (!episode.finished) advanceCompliant(episode, 0.001);
      expect(Math.hypot(momentum()[0]! - p[0]!, momentum()[1]! - p[1]!) / 8793.99).toBeLessThan(
        1e-8,
      );
      expect(Math.abs(angular() - l) / (8793.99 * table.spec.length)).toBeLessThan(1e-6);
      expect(episode.maxEnergyGain / energy).toBeLessThan(1e-6);
      expect(
        Math.abs(
          kineticEnergy(balls) - energy + episode.normalDissipation + episode.tangentialDissipation,
        ) / energy,
      ).toBeLessThan(1e-6);
      expect(episode.handoverGeometricPenetration).toBeLessThan(1e-8);
      expect(episode.elapsed).toBeLessThan(0.01);
      return balls
        .sort((a, b) => a.physicalSlot! - b.physicalSlot!)
        .flatMap((b) => [b.vx, reflect ? -b.vy : b.vy]);
    };
    const coarse = run(2e-6),
      nominal = run(1e-6),
      fine = run(0.5e-6);
    expect(Math.max(...nominal.map((v, i) => Math.abs(v - fine[i]!) / 8793.99))).toBeLessThan(
      0.001,
    );
    expect(Math.max(...coarse.map((v, i) => Math.abs(v - nominal[i]!) / 8793.99))).toBeLessThan(
      0.002,
    );
    for (const control of [run(1e-6), run(1e-6, 202), run(1e-6, 101, true, true)])
      expect(Math.max(...nominal.map((v, i) => Math.abs(v - control[i]!) / 8793.99))).toBeLessThan(
        1e-8,
      );
  }, 15000);
});
