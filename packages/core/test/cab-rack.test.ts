import { describe, expect, it } from 'vitest';
import {
  createTopologyRack,
  createPerfectRack,
  createRandom,
  createTableGeometry,
  TABLE_7FT,
  BALL_DIAMETER as D,
  BreakPhysicsContext,
} from '../src';
import { physicalSeed } from '../../../scripts/sbp2/run';
const table = createTableGeometry(TABLE_7FT);
describe('B — blocos e raios admissíveis, sem seleção de resultados', () => {
  it('mil montagens preservam cunha, ápice, diâmetro, orçamento e repouso', () => {
    const coordinates = new Set<string>(),
      topologies = new Set<string>();
    let zeros = 0,
      total = 0;
    for (let seed = 1; seed <= 1000; seed++) {
      const { balls, geometry } = createTopologyRack(table, createRandom(seed), physicalSeed(seed));
      const perfect = createPerfectRack(table, createRandom(seed));
      const bySlot = [...balls].sort((a, b) => a.physicalSlot! - b.physicalSlot!);
      const nominal = perfect.filter((b) => b.id !== 0).sort((a, b) => a.x - b.x || a.y - b.y);
      expect(balls[0]!.x).toBe(perfect[0]!.x);
      expect(balls[0]!.y).toBe(perfect[0]!.y);
      for (let i = 0; i < 3; i++) {
        expect(bySlot[i + 1]!.x).toBe(nominal[i]!.x);
        expect(bySlot[i + 1]!.y).toBe(nominal[i]!.y);
      }
      expect(geometry.gaps.every((p) => p.gap >= -1e-9)).toBe(true);
      expect(geometry.gaps.filter((p) => p.nominalNeighbor).every((p) => p.gap <= 0.1 + 1e-9)).toBe(
        true,
      );
      expect(geometry.slots.every((p) => Math.hypot(p.dx, p.dy) <= 0.05 + 1e-9)).toBe(true);
      expect(
        balls.every((b) => b.vx === 0 && b.vy === 0 && b.ux === 0 && b.uy === 0 && b.side === 0),
      ).toBe(true);
      expect(geometry.slots.find((p) => p.id === 8)!.slot).toBe(5);
      expect(bySlot[11]!.id < 8 !== bySlot[15]!.id < 8).toBe(true);
      coordinates.add(JSON.stringify(geometry.slots.map((p) => [p.x, p.y])));
      topologies.add(JSON.stringify(geometry.exactEdges));
      zeros += geometry.rays.filter((r) => r.realized < 1e-12).length;
      total += geometry.rays.length;
    }
    // Duplicate configurations are allowed by the specification. Count them in
    // the experiment; this invariant tests variability, not an invented 99% quota.
    expect(coordinates.size).toBeGreaterThan(1);
    expect(topologies.size).toBeGreaterThan(1);
    expect(zeros).toBeLessThan(total);
  });
  it('zero orçamento é a malha perfeita, replay é exato e identidades não mudam centros', () => {
    const seed = physicalSeed(19);
    const a = createTopologyRack(table, createRandom(1), seed),
      b = createTopologyRack(table, createRandom(1), seed),
      c = createTopologyRack(table, createRandom(2), seed);
    expect(a).toEqual(b);
    expect(a.geometry.slots.map(({ slot, x, y }) => [slot, x, y])).toEqual(
      c.geometry.slots.map(({ slot, x, y }) => [slot, x, y]),
    );
    const zero = createTopologyRack(table, createRandom(1), seed, { opening: 0, jitter: 0 }),
      perfect = createPerfectRack(table, createRandom(1));
    expect(zero.balls.map(({ x, y }) => [x, y])).toEqual(perfect.map(({ x, y }) => [x, y]));
    expect(zero.geometry.exactEdges).toHaveLength(30);
    expect(
      zero.geometry.gaps.filter((p) => p.nominalNeighbor).every((p) => Math.abs(p.gap) < 1e-9),
    ).toBe(true);
  });
  it('parâmetros físicos seguem slots explícitos, não a ordem em x do jitter', () => {
    const seed = physicalSeed(18),
      a = createTopologyRack(table, createRandom(1), seed),
      b = createTopologyRack(table, createRandom(2), seed);
    const ca = new BreakPhysicsContext(a.balls, seed),
      cb = new BreakPhysicsContext([...b.balls].reverse(), seed);
    for (const p of a.balls)
      for (const q of a.balls) {
        const pp = b.balls.find((r) => r.physicalSlot === p.physicalSlot)!,
          qq = b.balls.find((r) => r.physicalSlot === q.physicalSlot)!;
        expect(ca.contact(p, q)).toEqual(cb.contact(pp, qq));
      }
    const malformed = structuredClone(a.balls);
    malformed[1]!.physicalSlot = 0;
    expect(() => new BreakPhysicsContext(malformed, seed)).toThrow('physical slots');
    expect(D).toBe(57.15);
  });
});
