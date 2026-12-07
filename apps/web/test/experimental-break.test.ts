import { expect, it } from 'vitest';
import {
  createRandom,
  BALL_DIAMETER,
  createPerfectRack,
  createTableGeometry,
  TABLE_7FT,
} from '@sinuca/core';
import { createDiagnosticGame } from '../src/game/experimentalBreak';
import { GameController } from '../src/game/GameController';
it('laboratório prepara um rack real alinhado e descarta o contexto antes da próxima tacada', () => {
  let calls = 0;
  const game = createDiagnosticGame(undefined, createRandom(7), () =>
    (++calls).toString(16).padStart(64, '0'),
  );
  const perfect = createPerfectRack(createTableGeometry(TABLE_7FT), createRandom(7));
  expect(calls).toBe(1);
  expect(game.balls[1]!.x).toBe(perfect[1]!.x);
  expect(game.balls[1]!.y).toBe(perfect[1]!.y);
  for (let a = 1; a < 16; a++)
    for (let b = a + 1; b < 16; b++)
      expect(
        Math.hypot(game.balls[a]!.x - game.balls[b]!.x, game.balls[a]!.y - game.balls[b]!.y),
      ).toBeGreaterThanOrEqual(BALL_DIAMETER - 1e-9);
  game.setPower(0.01);
  expect(game.shoot()).toBe(false);
  expect(calls).toBe(1);
  game.setPower(1);
  expect(game.shoot()).toBe(true);
  for (let i = 0; i < 2000 && game.phase === 'rolling'; i++) game.tick(0.01);
  expect(game.phase).toBe('aiming');
  expect(game.match.isBreak).toBe(false);
  const sim = (game as unknown as { sim: { breakPhysics?: unknown } }).sim;
  expect(sim.breakPhysics).toBeUndefined();
  game.newGame();
  expect(calls).toBe(2);
  const conventional = new GameController(undefined, createRandom(7));
  expect(conventional.balls.map((b) => [b.x, b.y])).not.toEqual(game.balls.map((b) => [b.x, b.y]));
});
