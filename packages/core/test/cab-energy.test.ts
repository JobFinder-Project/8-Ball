import { describe, expect, it } from 'vitest';
import {
  createBall,
  createSimulation,
  createTableGeometry,
  TABLE_7FT,
  DEFAULT_PHYSICS,
  BALL_DIAMETER as D,
  BALL_RADIUS as R,
  BreakPhysicsContext,
  step,
  applyCueStrike,
} from '../src';
import {
  advanceCompliant,
  createCompliantEpisode,
  compliantElasticEnergy,
} from '../src/physics/compliant';
import { kineticEnergy, type EnergyLedgerSample } from '../src/physics/energy';
import { baselineFixturesV2 } from './fixtures/cab-baseline';
import previous from './fixtures/cab-baseline-v2.json';
import { canonical, hash } from '../../../scripts/sbp3/identity';

const table = createTableGeometry(TABLE_7FT),
  seed = '0123456789abcdef'.repeat(4);
function episode(kind: string, h = 1e-6) {
  const balls = [createBall(0, 800, 500), createBall(1, 800 + D, 500), createBall(2, 400, 300)];
  balls[0]!.vx = 3000;
  balls[2]!.vx = -700;
  if (kind === 'new-contact') {
    balls[2]!.x = 800 + 2 * D + 0.1;
    balls[2]!.y = 500;
    balls[2]!.vx = 0;
  }
  if (kind === 'wall') {
    balls[2]!.x = R + 0.0001;
    balls[2]!.vx = -3000;
  }
  if (kind === 'compressed') {
    balls[1]!.x -= 0.01;
    balls[0]!.vx = balls[2]!.vx = 0;
  }
  if (kind === 'rest') balls.forEach((b) => (b.vx = 0));
  const context = new BreakPhysicsContext(balls, seed, {
    deformable: true,
    restitutionVariation: 0,
    ballFriction: 0.05,
    contactModel: { allowCushions: true },
  });
  const ep = createCompliantEpisode(balls, context, 0, 3000, {}, h);
  return { balls, ep };
}
describe('C — contabilidade, relógio e fronteira', () => {
  it('a correção observacional preserva todos os estados físicos do baseline salvo', () => {
    const current = baselineFixturesV2();
    expect(current.map((row) => row.kind)).toEqual(previous.map((row) => row.kind));
    current.forEach((row, i) =>
      row.states.forEach((state, j) =>
        expect(hash(canonical(state)), `${row.kind} frame${j}`).toEqual(previous[i]!.hashes[j]),
      ),
    );
    const wall = current.find((r) => r.kind === 'wall')!;
    expect(Object.values(wall.sums).reduce((a, b) => a + b, 0)).toBeCloseTo(wall.actualChange, 6);
    const old = previous.find((r) => r.kind === 'wall')!;
    const oldError =
      Object.values(old.sums as Record<string, number>).reduce((a, b) => a + b, 0) -
      old.actualChange;
    expect(oldError).toBeCloseTo(old.sums.cushion, 6);
    expect(old.sums.cushion).toBeLessThan(0);
  });
  it('fecha o fixture mínimo publicado de perda duplicada de 3.051.177,469 mm²/s²', () => {
    const balls = [
      createBall(0, 800, 500),
      createBall(1, 800 + D, 500),
      createBall(2, R + 0.00025, 300),
    ];
    balls[0]!.vx = balls[0]!.ux = 9000;
    balls[2]!.vx = balls[2]!.ux = -3000;
    const sim = createSimulation(table, balls),
      sums: Record<string, number> = {},
      initial = kineticEnergy(balls);
    sim.breakPhysics = new BreakPhysicsContext(balls, seed, {
      deformable: true,
      restitutionVariation: 0,
      contactModel: { allowCushions: true },
    });
    step(sim, 0.001, {
      onEnergyChange: (source, delta) => (sums[source] = (sums[source] ?? 0) + delta),
    });
    expect(sums.cushion).toBeCloseTo(-3051177.469278764, 6);
    expect(Object.values(sums).reduce((a, b) => a + b, 0)).toBeCloseTo(
      kineticEnergy(balls) - initial,
      6,
    );
  });
  it.each(['free', 'new-contact', 'wall', 'compressed', 'rest'])(
    'ledger completo e passividade: %s',
    (kind) => {
      const { balls, ep } = episode(kind);
      const initial = ep.initialEnergy;
      while (!ep.finished) advanceCompliant(ep, 0.00005, {}, { table, params: DEFAULT_PHYSICS });
      const final = kineticEnergy(balls) + compliantElasticEnergy(ep);
      const error =
        final -
        initial +
        ep.normalDissipation +
        ep.tangentialDissipation +
        ep.cushionDissipation -
        ep.correctionWork;
      expect(Math.abs(error) / Math.max(1, initial)).toBeLessThan(1e-6);
      expect(ep.normalDissipation).toBeGreaterThanOrEqual(0);
      expect(ep.tangentialDissipation).toBeGreaterThanOrEqual(0);
      expect(ep.handoverGeometricPenetration).toBeLessThan(1e-8);
      expect(ep.residualElastic).toBeLessThanOrEqual(Math.max(initial * 1e-14, 1e-24));
      if (kind === 'new-contact')
        expect(ep.pairs.filter((p) => p.j > 1e-7).length).toBeGreaterThanOrEqual(2);
      if (kind === 'compressed') expect(ep.initialElastic).toBeGreaterThan(0);
    },
  );
  it('todas as ativas avançam no mesmo relógio, inclusive uma bola independente', () => {
    const { balls, ep } = episode('free');
    while (!ep.finished) advanceCompliant(ep, 0.00002);
    expect(balls[2]!.x).toBeCloseTo(400 - 700 * ep.elapsed, 9);
    expect(ep.pairs.length).toBe(3);
  });
  it.each(['ball', 'wall'])('mede trabalho do efeito uma vez e não muda o estado: %s', (kind) => {
    const run = (observe: boolean) => {
      const random = () => 0.5;
      const balls = [createBall(0, kind === 'wall' ? R : 800, 500, random)];
      if (kind === 'ball') balls.push(createBall(1, 800 + D, 500, random));
      applyCueStrike(balls[0]!, {
        angle: kind === 'wall' ? Math.PI : 0,
        power: 0.6,
        spin: { x: 0.4, y: -0.5 },
      });
      const sim = createSimulation(table, balls),
        ledger: EnergyLedgerSample[] = [];
      if (kind === 'ball')
        sim.breakPhysics = new BreakPhysicsContext(balls, seed, {
          deformable: true,
          restitutionVariation: 0,
          contactModel: { allowCushions: true },
        });
      for (let i = 0; i < 20; i++)
        step(sim, 0.001, observe ? { onEnergyLedger: (r) => ledger.push(r) } : {});
      return { balls, ledger };
    };
    const observed = run(true),
      silent = run(false);
    expect(observed.balls).toEqual(silent.balls);
    expect(observed.ledger.filter((r) => r.cueEffectWork !== 0)).toHaveLength(1);
    const error = observed.ledger.reduce((s, r) => s + r.numericalResidual, 0);
    expect(Math.abs(error) / observed.ledger[0]!.before.total).toBeLessThan(1e-6);
  });
  it('retirada na caçapa registra fluxo de energia, não dissipação de contato', () => {
    const p = table.pockets[1]!,
      b = createBall(0, p.center.x, p.center.y);
    b.vx = 100;
    b.side = 300;
    const sim = createSimulation(table, [b]),
      samples: EnergyLedgerSample[] = [];
    step(sim, 0.001, { onEnergyLedger: (r) => samples.push(r) });
    expect(b.active).toBe(false);
    expect(samples[0]!.capturedEnergy).toBeGreaterThan(0);
    expect(samples[0]!.normalDissipation).toBe(0);
    expect(Math.abs(samples[0]!.numericalResidual)).toBeLessThan(1e-8);
  });
  it('falha experimental restaura estado completo, relógio, efeito e eventos', () => {
    const balls = [createBall(0, 800, 500), createBall(1, 800 + D / 4, 500)];
    applyCueStrike(balls[0]!, { angle: 0, power: 1, spin: { x: 0.5, y: -0.5 } });
    const before = structuredClone(balls),
      sim = createSimulation(table, balls);
    sim.breakPhysics = new BreakPhysicsContext(balls, seed, {
      deformable: true,
      contactModel: { transactional: true },
    });
    const context = sim.breakPhysics;
    let events = 0;
    expect(() =>
      step(sim, 0.001, {
        onEnergyChange: () => events++,
        onContactTrace: () => events++,
        onBallContact: () => events++,
      }),
    ).toThrow('Invalid microscopic');
    expect(balls).toEqual(before);
    expect(sim.time).toBe(0);
    expect(sim.steps).toBe(0);
    expect(sim.compliant).toBeUndefined();
    expect(sim.breakPhysics).toBe(context);
    expect(events).toBe(0);
  });
});
