import { describe, expect, it } from 'vitest';
import { createCipheriv } from 'node:crypto';
import {
  BALL_DIAMETER,
  BALL_RADIUS,
  BreakPhysicsContext,
  createBall,
  createPerfectRack as createRack,
  createRandom,
  createSimulation,
  DEFAULT_PHYSICS,
  isMoving,
  step,
  applyCueStrike,
  createTableGeometry,
  TABLE_7FT,
} from '../src';
import { breakNormal, breakRandomBlock } from '../src/physics/breakRandom';
import { resolveBallCluster } from '../src/physics/cluster';
import { resolveBallContact } from '../src/physics/collisions';
import {
  createSimulation as baselineSimulation,
  step as baselineStep,
} from '../../../scripts/fixtures/simulation-v0';
import { energy, matchingDistance, spatialMetrics } from '../../../scripts/lib/break-metrics';

const seed = '0123456789abcdef'.repeat(4);
const table = createTableGeometry(TABLE_7FT);
const state = (balls: ReturnType<typeof createRack>) =>
  balls.map((b) => [b.x, b.y, b.vx, b.vy, b.ux, b.uy, b.side, b.active]);

describe('gerador SBP separado por domínio e par físico', () => {
  it('implementa o vetor do RFC 8439 e coincide com ChaCha20 do Node', () => {
    const key = Buffer.from(Array.from({ length: 32 }, (_, i) => i));
    const iv = Buffer.from('01000000000000090000004a00000000', 'hex');
    const words = breakRandomBlock(
      Array.from({ length: 8 }, (_, i) => key.readUInt32LE(i * 4)),
      [0x09000000, 0x4a000000, 0],
      1,
    );
    expect(Array.from(words.slice(0, 4))).toEqual([0xe4e7f110, 0x15593bd1, 0x1fdd0f50, 0xc47120a3]);
    const actual = Buffer.alloc(64);
    words.forEach((x, i) => actual.writeUInt32LE(x, i * 4));
    expect(actual).toEqual(createCipheriv('chacha20', key, iv).update(Buffer.alloc(64)));
  });
  it('deriva os mesmos valores em qualquer ordem e sob troca do par', () => {
    const expected = breakNormal(seed, 'restitution', 2, 7);
    for (let i = 0; i < 30; i++) breakNormal(seed, 'friction', i % 16, (i * 7) % 16);
    expect(breakNormal(seed, 'restitution', 7, 2)).toBe(expected);
    expect(breakNormal(seed, 'friction', 2, 7)).not.toBe(expected);
    for (let i = 0; i < 64; i++) {
      const s = seed.slice(0, i) + (seed[i] === '0' ? '1' : '0') + seed.slice(i + 1);
      expect(breakNormal(s, 'restitution', 2, 7)).not.toBe(expected);
    }
  });
  it('normal condicionada é limitada, centrada e não acumula amostras nos limites', () => {
    const values = Array.from({ length: 4000 }, (_, i) =>
      breakNormal(i.toString(16).padStart(64, '0'), 'friction', 1, 2),
    );
    expect(values.every((v) => Math.abs(v) < 3)).toBe(true);
    expect(Math.abs(values.reduce((a, b) => a + b, 0) / values.length)).toBeLessThan(0.05);
    expect(values.reduce((s, x) => s + x * x, 0) / values.length).toBeGreaterThan(0.9);
    expect(values.reduce((s, x) => s + x * x, 0) / values.length).toBeLessThan(1.1);
  });
  it('valida seed e parâmetros em vez de usar sorteio alternativo', () => {
    const balls = createRack(table, createRandom(1));
    expect(() => new BreakPhysicsContext(balls, '1')).toThrow();
    expect(() => new BreakPhysicsContext(balls, seed, { speedVariation: 0.01 })).toThrow();
    expect(() => new BreakPhysicsContext(balls, seed, { ballFriction: -1 })).toThrow();
  });
  it.each([0, 0.01, 0.94, 0.99, 1])('reduz amplitude simetricamente junto ao limite %s', (e) => {
    const balls = createRack(table, createRandom(3));
    const ctx = new BreakPhysicsContext(
      balls,
      seed,
      {},
      { ...DEFAULT_PHYSICS, ballRestitution: e },
    );
    for (const a of balls)
      for (const b of balls) {
        const pair = ctx.contact(a, b);
        expect(pair.restitution).toBeGreaterThanOrEqual(0);
        expect(pair.restitution).toBeLessThanOrEqual(1);
        expect(Math.abs(pair.restitution - e)).toBeLessThanOrEqual(
          Math.min(0.03, e, 1 - e) + 1e-12,
        );
        expect(ctx.contact(b, a)).toEqual(pair);
        expect(ctx.contact(a, b)).toBe(pair);
      }
  });
});

describe('contatos SBP passivos', () => {
  it.each([-9000, -1000, 0, 1000, 9000])('impulso tangencial analítico com giro %s', (side) => {
    const a = createBall(0, 300, 400),
      b = createBall(1, 300 + BALL_DIAMETER, 400);
    Object.assign(a, { vx: 1000, vy: 250, side });
    Object.assign(b, { vx: -200, vy: -100, side: 400 });
    const balls = [a, b],
      ctx = new BreakPhysicsContext(balls, seed, { ballFriction: 0.05 });
    const c = ctx.contact(a, b),
      j = ((1 + c.restitution) * 1200) / 2;
    const g = b.vy - a.vy - a.side - b.side,
      jt = Math.max(-c.friction * j, Math.min(c.friction * j, -g / 7));
    const before = energy(balls),
      px = a.vx + b.vx,
      py = a.vy + b.vy;
    const angular = () =>
      balls.reduce((s, b) => s + b.x * b.vy - b.y * b.vx + 0.4 * BALL_RADIUS * b.side, 0);
    const l = angular(),
      sa = a.side,
      sb = b.side;
    resolveBallContact(a, b, DEFAULT_PHYSICS, ctx);
    expect(a.vx).toBeCloseTo(1000 - j, 10);
    expect(a.vy).toBeCloseTo(250 - jt, 10);
    expect(a.side).toBeCloseTo(sa - 2.5 * jt, 10);
    expect(b.side).toBeCloseTo(sb - 2.5 * jt, 10);
    expect(a.vx + b.vx).toBeCloseTo(px, 10);
    expect(a.vy + b.vy).toBeCloseTo(py, 10);
    expect(angular()).toBeCloseTo(l, 7);
    expect(energy(balls)).toBeLessThanOrEqual(before + 1e-6);
    expect(resolveBallContact(a, b, DEFAULT_PHYSICS, ctx)).toBe(0);
  });
  it.each([false, true])(
    'grupos passivos conservam momento e energia, propagação %s',
    (propagatedRestitution) => {
      const random = createRandom(721);
      for (let sample = 0; sample < 100; sample++) {
        const balls = Array.from({ length: 3 }, (_, i) =>
          createBall(i, 300 + i * BALL_DIAMETER, 400),
        );
        for (const b of balls) {
          b.vx = (random() - 0.5) * 9000;
          b.vy = (random() - 0.5) * 9000;
          b.side = (random() - 0.5) * 9000;
        }
        const ctx = new BreakPhysicsContext(balls, seed, {
          ballFriction: 0.05,
          propagatedRestitution,
        });
        const before = energy(balls),
          px = balls.reduce((s, b) => s + b.vx, 0),
          py = balls.reduce((s, b) => s + b.vy, 0);
        const angular = () =>
          balls.reduce((s, b) => s + b.x * b.vy - b.y * b.vx + 0.4 * BALL_RADIUS * b.side, 0);
        const l = angular();
        resolveBallCluster(balls, [balls[0]!, balls[1]!], DEFAULT_PHYSICS, {}, ctx);
        expect(energy(balls)).toBeLessThanOrEqual(before + 1e-4);
        expect(balls.reduce((s, b) => s + b.vx, 0)).toBeCloseTo(px, 7);
        expect(balls.reduce((s, b) => s + b.vy, 0)).toBeCloseTo(py, 7);
        expect(angular()).toBeCloseTo(l, 6);
        for (let i = 1; i < 3; i++) expect(balls[i]!.vx - balls[i - 1]!.vx).toBeGreaterThan(-1e-5);
      }
    },
  );
});

describe('replay, repouso e isolamento', () => {
  it('mil seeds preservam exatamente a rede regular de 30 contatos e as regras do rack', () => {
    let reference: string | undefined;
    const identities = new Set<string>();
    for (let seed = 1; seed <= 1000; seed++) {
      const balls = createRack(table, createRandom(seed));
      const sorted = balls.slice(1).sort((a, b) => a.x - b.x || a.y - b.y);
      const geometry = JSON.stringify(sorted.map((b) => [b.x, b.y]));
      reference ??= geometry;
      expect(geometry).toBe(reference);
      identities.add(sorted.map((b) => b.id).join(','));
      expect([balls[1]!.x, balls[1]!.y]).toEqual([table.footSpot.x, table.footSpot.y]);
      expect(sorted[4]!.id).toBe(8);
      expect(sorted[10]!.id < 8).not.toBe(sorted[14]!.id < 8);
      let contacts = 0;
      for (let i = 0; i < 15; i++)
        for (let j = 0; j < i; j++) {
          const d = Math.hypot(sorted[i]!.x - sorted[j]!.x, sorted[i]!.y - sorted[j]!.y);
          expect(d).toBeGreaterThanOrEqual(BALL_DIAMETER - 1e-9);
          if (Math.abs(d - BALL_DIAMETER) < 1e-9) contacts++;
        }
      expect(contacts).toBe(30);
    }
    expect(identities.size).toBeGreaterThan(990);
  });
  it.each([0, 0.7, -0.9])(
    'sem contexto mantém a baseline congelada, efeito vertical %s',
    (effect) => {
      const a = createRack(table, createRandom(8)),
        b = structuredClone(a);
      const current = createSimulation(table, a),
        baseline = baselineSimulation(table, b);
      for (const balls of [a, b])
        applyCueStrike(balls[0]!, { angle: 0, power: 1, spin: { x: 0.3, y: effect } });
      for (let i = 0; i < 3000; i++) {
        step(current);
        baselineStep(baseline);
      }
      for (let i = 0; i < a.length; i++)
        for (const key of ['x', 'y', 'vx', 'vy', 'ux', 'uy', 'side'] as const)
          expect(a[i]![key]).toBeCloseTo(b[i]![key], 8);
      expect(a.map((b) => b.active)).toEqual(b.map((b) => b.active));
    },
  );
  it('instrumentação fecha o balanço sem contar duas vezes o efeito casual', () => {
    const balls = createRack(table, createRandom(1)),
      sim = createSimulation(table, balls);
    sim.breakPhysics = new BreakPhysicsContext(balls, seed, { ballFriction: 0.05 });
    applyCueStrike(balls[0]!, { angle: 0, power: 1, spin: { x: 0.6, y: -0.5 } });
    const initial = energy(balls),
      ledger = { cloth: 0, ball: 0, cushion: 0, pocket: 0, 'cue-effect': 0 };
    for (let i = 0; i < 2000; i++)
      step(sim, 0.001, { onEnergyChange: (source, delta) => (ledger[source] += delta) });
    const sum = ledger.cloth + ledger.ball + ledger.cushion + ledger.pocket;
    expect(energy(balls) - initial).toBeCloseTo(sum, 3);
    expect(ledger['cue-effect']).toBeGreaterThan(0);
    expect(sum - ledger['cue-effect']).toBeLessThan(0);
  });
  it('um rack perfeito fica imóvel antes da tacada, inclusive com contexto', () => {
    const balls = createRack(table, createRandom(2)),
      sim = createSimulation(table, balls);
    sim.breakPhysics = new BreakPhysicsContext(balls, seed);
    const initial = state(balls);
    for (let i = 0; i < 100; i++) step(sim);
    expect(isMoving(balls)).toBe(false);
    for (let i = 0; i < balls.length; i++)
      expect(balls[i]!.x).toBeCloseTo(Number(initial[i]![0]), 10);
    expect(sim.breakPhysics).toBeUndefined();
  });
  it('reproduz a mesma seed física apesar de números, cores e ordem pública diferentes', () => {
    const run = (shuffleSeed: number, reverse: boolean) => {
      const balls = createRack(table, createRandom(shuffleSeed));
      const sim = createSimulation(table, reverse ? [...balls].reverse() : balls);
      sim.breakPhysics = new BreakPhysicsContext(balls, seed, {
        ballFriction: 0.05,
        propagatedRestitution: true,
      });
      applyCueStrike(balls[0]!, { angle: 0, power: 1, spin: { x: 0, y: 0 } });
      for (let i = 0; i < 1500; i++) step(sim);
      return balls
        .map((b) => [b.x, b.y, b.vx, b.vy, b.ux, b.uy, b.side])
        .sort((a, b) => a[0]! - b[0]! || a[1]! - b[1]!);
    };
    expect(run(2, false)).toEqual(run(2, false));
    expect(run(9, true)).toEqual(run(2, false));
  });
  it('lançamento experimental é neutro por padrão e limitado quando solicitado offline', () => {
    const balls = createRack(table),
      input = { angle: 0.4, power: 1, spin: { x: 1, y: 0 } };
    expect(new BreakPhysicsContext(balls, seed).experimentalLaunch(input, 9000)).toEqual({
      speed: 9000,
      angle: 0.4,
    });
    const launch = new BreakPhysicsContext(balls, seed, {
      speedVariation: 0.005,
      angleVariation: (0.15 * Math.PI) / 180,
    }).experimentalLaunch(input, 9000);
    expect(Math.abs(launch.speed / 9000 - 1)).toBeLessThan(0.005);
    expect(Math.abs(launch.angle - input.angle)).toBeLessThan((0.15 * Math.PI) / 180);
  });
  it('métricas tratam regiões vazias, capturas e permutações corretamente', () => {
    const points = [
      { x: 0, y: 0 },
      { x: 100, y: 100 },
    ];
    expect(matchingDistance(points, [...points].reverse())).toBe(0);
    expect(() => matchingDistance(points, [])).toThrow();
    const balls = createRack(table);
    balls.forEach((b) => (b.active = false));
    expect(spatialMetrics(balls, table).entropy).toBe(0);
    balls[1]!.active = true;
    const m = spatialMetrics(balls, table);
    expect(m.entropy).toBe(0);
    expect(m.maxEntropy).toBe(0);
    expect(m.meanDistance).toBe(0);
  });
});
