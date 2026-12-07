import * as current from '../../src';
/** V1 omitted an explicit texture RNG. Preserve it; use the exact old source
 * snapshot with deterministic initial orientation for an integral comparison. */
export function baselineFixturesV2(core: typeof current = current) {
  const {
    createBall,
    createSimulation,
    createTableGeometry,
    TABLE_7FT,
    createRandom,
    BreakPhysicsContext,
    step,
    createPerfectRack,
    applyCueStrike,
    BALL_DIAMETER: D,
  } = core;
  const table = createTableGeometry(TABLE_7FT);
  return ['free', 'pair', 'wall', 'effect', 'capture', 'chain', 'rack', 'conventional'].map(
    (kind) => {
      const random = createRandom(7);
      const balls =
        kind === 'rack' || kind === 'conventional'
          ? createPerfectRack(table, random)
          : [
              createBall(0, 800, 500, random),
              createBall(1, 800 + D, 500, random),
              createBall(2, kind === 'wall' ? 28.57525 : 400, 300, random),
            ];
      balls[0]!.vx = 9000;
      if (kind === 'rack' || kind === 'conventional') balls[0]!.x = balls[1]!.x - D;
      else if (kind === 'free') balls[1]!.x += 100;
      else if (kind === 'effect')
        applyCueStrike(balls[0]!, { angle: 0, power: 1, spin: { x: 0.4, y: -0.5 } });
      else if (kind === 'capture') {
        balls[2]!.x = table.pockets[1]!.center.x;
        balls[2]!.y = table.pockets[1]!.center.y;
      } else if (kind === 'chain') {
        balls[2]!.x = 800 + 2 * D;
        balls[2]!.y = 500;
      }
      if (!['rack', 'conventional', 'capture', 'chain'].includes(kind)) balls[2]!.vx = -3000;
      const sim = createSimulation(table, balls);
      if (kind !== 'conventional')
        sim.breakPhysics = new BreakPhysicsContext(balls, '0123456789abcdef'.repeat(4), {
          deformable: true,
          restitutionVariation: 0,
          contactModel: { allowCushions: true },
        });
      const sums: Record<string, number> = {},
        initial = balls.reduce(
          (s, b) =>
            s +
            0.5 * (b.vx * b.vx + b.vy * b.vy) +
            0.2 * (b.ux * b.ux + b.uy * b.uy + b.side * b.side),
          0,
        );
      const states = [];
      for (let i = 0; i < 20; i++) {
        step(sim, 0.001, {
          onEnergyChange: (source, delta) => (sums[source] = (sums[source] ?? 0) + delta),
        });
        states.push(JSON.parse(JSON.stringify({ balls, time: sim.time, steps: sim.steps })));
      }
      const final = balls.reduce(
        (s, b) =>
          s +
          (b.active
            ? 0.5 * (b.vx * b.vx + b.vy * b.vy) +
              0.2 * (b.ux * b.ux + b.uy * b.uy + b.side * b.side)
            : 0),
        0,
      );
      return { kind, states, sums, actualChange: final - initial };
    },
  );
}
