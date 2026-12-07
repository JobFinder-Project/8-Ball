import { describe, expect, it } from 'vitest';
import {
  createRandom,
  createRack,
  createSimulation,
  createTableGeometry,
  TABLE_7FT,
  applyCueStrike,
  step,
} from '../src';
import { detectPocket } from '../src/physics/pockets';
import { explainCapture } from '../src/physics/pocketAudit';
import { geometricSlots } from '../../../scripts/sbp2/run';

describe('instrumentação SBP2 somente leitura', () => {
  it('não muda uma abertura convencional e captura antes de zerar as velocidades', () => {
    const table = createTableGeometry(TABLE_7FT);
    const plain = createSimulation(table, createRack(table, createRandom(1)));
    const traced = createSimulation(table, createRack(table, createRandom(1)));
    for (const sim of [plain, traced])
      applyCueStrike(sim.balls[0]!, { angle: 0, power: 1, spin: { x: 0, y: 0 } });
    let contacts = 0,
      captures = 0;
    for (let i = 0; i < 7000; i++) {
      step(plain);
      step(traced, 0.001, {
        onContactTrace: (c) => {
          expect(c.time).toBeGreaterThan(0);
          expect(c.iterations).toBeGreaterThan(0);
          contacts++;
        },
        onCaptureTrace: (b) => {
          expect(b.active).toBe(true);
          expect(Math.hypot(b.vx, b.vy)).toBeGreaterThan(0);
          captures++;
        },
      });
    }
    expect(traced.balls).toEqual(plain.balls);
    expect(contacts).toBeGreaterThan(30);
    expect(captures).toBeGreaterThan(0);
  });
  it('slots resistem a rotação, cores, ordem pública e movimento posterior', () => {
    const table = createTableGeometry(TABLE_7FT);
    for (let seed = 1; seed <= 40; seed++) {
      const balls = createRack(table, createRandom(seed)),
        slots = geometricSlots(balls);
      expect(slots.get(balls[1]!)).toBe(1);
      expect(slots.get(balls[8]!)).toBe(5);
      expect(new Set(slots.values()).size).toBe(16);
      expect(
        [...geometricSlots([...balls].reverse())].map(([b, slot]) => [b.id, slot]).sort(),
      ).toEqual([...slots].map(([b, slot]) => [b.id, slot]).sort());
      const saved = [...slots.entries()];
      balls.forEach((b) => {
        b.x = 0;
        b.y = 0;
      });
      expect([...slots]).toEqual(saved);
    }
  });
  it('explica todos os critérios de captura sem alterar detectPocket', () => {
    const table = createTableGeometry(TABLE_7FT),
      ball = createRack(table, createRandom(2))[0]!;
    for (let x = -200; x < table.spec.length + 200; x += 17)
      for (let y = -200; y < table.spec.width + 200; y += 19) {
        ball.x = x;
        ball.y = y;
        const pocket = detectPocket(ball, table);
        if (pocket) {
          const audit = explainCapture(ball, pocket, table);
          expect(
            audit.escape
              ? audit.outsideEscape
              : (audit.along > 0 && audit.throatMargin > 0) || audit.radialMargin > 0,
          ).toBe(true);
        }
      }
  });
});
