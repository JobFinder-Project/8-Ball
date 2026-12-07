import { describe, expect, it, vi } from 'vitest';
import { createRandom, DEFAULT_PHYSICS, stopBall, type Simulation } from '@sinuca/core';
import { GameController, type GameAudio } from '../src/game/GameController';
import { secureBreakSeed } from '../src/game/breakSeed';

const fixedSeed = 'fa'.repeat(32);
const simulation = (game: GameController) => (game as unknown as { sim: Simulation }).sim;
const finish = (game: GameController) => {
  for (let i = 0; i < 1500 && game.phase === 'rolling'; i++) game.tick(0.01);
  expect(game.phase).toBe('aiming');
};
const create = (audio?: GameAudio) =>
  new GameController(audio, createRandom(31), () => fixedSeed, { ballFriction: 0.05 });

describe('ciclo de vida experimental SBP', () => {
  it.each([0, 8])('preserva reposição especial e coleta da bola %s na saída', (id) => {
    const game = create();
    game.setPower(0.1);
    expect(game.shoot()).toBe(true);
    game.balls.forEach(stopBall);
    const b = game.balls[id]!,
      pocket = game.table.pockets[0]!;
    b.x = pocket.center.x;
    b.y = pocket.center.y;
    game.tick(0.001);
    expect(b.active).toBe(false);
    finish(game);
    expect(b.active).toBe(true);
    expect(game.match.isBreak).toBe(false);
    expect(game.match.winner).toBeNull();
    expect(game.match.groups).toEqual([null, null]);
    expect(game.collection.balls.some((b) => b.ballId === id)).toBe(false);
    expect(simulation(game).breakPhysics).toBeUndefined();
  });
  it('fonte web usa 32 bytes seguros sem consumir Math.random', () => {
    const random = vi.spyOn(Math, 'random').mockImplementation(() => {
      throw new Error('domínio errado');
    });
    try {
      const a = secureBreakSeed(),
        b = secureBreakSeed();
      expect(a).toMatch(/^[\da-f]{64}$/);
      expect(b).not.toBe(a);
    } finally {
      random.mockRestore();
    }
  });
  it('produção preserva a saída anterior e não consome seeds SBP', () => {
    const seeds = vi.fn(() => fixedSeed),
      game = new GameController(undefined, createRandom(4), seeds);
    game.setPower(1);
    expect(game.shoot()).toBe(true);
    expect(seeds).not.toHaveBeenCalled();
    expect(simulation(game).breakPhysics).toBeUndefined();
  });
  it('cancela força mínima e preserva a saída após esgotar o relógio', () => {
    const seeds = vi.fn(() => fixedSeed),
      game = new GameController(undefined, createRandom(4), seeds, {});
    game.setPower(0.029);
    expect(game.shoot()).toBe(false);
    expect(seeds).not.toHaveBeenCalled();
    game.tick(31);
    expect(game.match.isBreak).toBe(true);
    expect(game.match.ballInHandKitchenOnly).toBe(true);
    expect(seeds).not.toHaveBeenCalled();
    game.setPower(0.04);
    expect(game.shoot()).toBe(true);
    const ctx = simulation(game).breakPhysics;
    expect(ctx?.seed).toBe(fixedSeed);
    expect(seeds).toHaveBeenCalledTimes(1);
    expect(game.shoot()).toBe(false);
    expect(simulation(game).breakPhysics).toBe(ctx);
    finish(game);
    expect(game.match.isBreak).toBe(false);
    expect(simulation(game).breakPhysics).toBeUndefined();
    expect(game.match.groups).toEqual([null, null]);
    game.setPower(0.2);
    game.shoot();
    expect(seeds).toHaveBeenCalledTimes(1);
    expect(simulation(game).breakPhysics).toBeUndefined();
  });
  it('não altera posição, velocidade, mira nem reserva de efeito antes do primeiro contato', () => {
    const games = [create(), create()];
    games[1]!.setSpin({ x: 0.8, y: -0.6 });
    for (const g of games) {
      g.setAim(0.1);
      g.setPower(0.5);
      g.shoot();
      for (let i = 0; i < 10; i++) g.tick(0.001);
    }
    for (const key of ['x', 'y', 'vx', 'vy', 'ux', 'uy', 'side'] as const)
      expect(games[0]!.cueBall[key]).toBe(games[1]!.cueBall[key]);
    expect(games[1]!.cueBall.pendingEffect).toEqual({ x: 0.8, y: -0.6, amount: 1.25 });
    expect(games[1]!.cueBall.vy / games[1]!.cueBall.vx).toBeCloseTo(Math.tan(0.1), 12);
  });
  it('áudio e embaralhamento não alteram a seed física nem a trajetória', () => {
    const a = create(),
      b = create({
        cue: () => Math.random(),
        ball: () => Math.random(),
        cushion: () => Math.random(),
        pocket: () => Math.random(),
      });
    const c = new GameController(undefined, createRandom(99), () => fixedSeed, {
      ballFriction: 0.05,
    });
    for (const g of [a, b, c]) {
      g.setPower(1);
      g.shoot();
      for (let i = 0; i < 150; i++) g.tick(0.01);
    }
    const points = (g: GameController) =>
      g.balls
        .map((b) => [b.x, b.y, b.vx, b.vy, b.side])
        .sort((a, b) => a[0]! - b[0]! || a[1]! - b[1]!);
    expect(points(a)).toEqual(points(b));
    expect(points(a)).toEqual(points(c));
  });
  it.each([30, 60, 120])('mantém passos e trajetória em %s fps', (fps) => {
    const a = create(),
      b = create();
    for (const g of [a, b]) {
      g.setPower(1);
      g.shoot();
    }
    for (let i = 0; i < fps; i++) a.tick(1 / fps);
    for (let i = 0; i < 1000; i++) b.tick(0.001);
    expect(simulation(a).steps).toBe(1000);
    for (let i = 0; i < a.balls.length; i++)
      for (const key of ['x', 'y', 'vx', 'vy', 'side'] as const)
        expect(a.balls[i]![key]).toBe(b.balls[i]![key]);
  });
  it('reinício descarta contexto e a coleta; giro residual continua bloqueando a vez', () => {
    const game = create();
    game.setPower(1);
    game.shoot();
    expect(simulation(game).breakPhysics).toBeDefined();
    game.newGame();
    expect(simulation(game).breakPhysics).toBeUndefined();
    expect(game.collection.balls).toHaveLength(0);
    game.setPower(0.1);
    game.shoot();
    game.balls.forEach(stopBall);
    game.cueBall.side = 750;
    game.tick(0.01);
    expect(game.canAct).toBe(false);
    expect(simulation(game).breakPhysics).toBeDefined();
    finish(game);
    expect(game.cueBall.side).toBe(0);
    expect(simulation(game).params.sideSpinDecay).toBe(DEFAULT_PHYSICS.sideSpinDecay);
    expect(simulation(game).params.sideSpinDamping).toBe(DEFAULT_PHYSICS.sideSpinDamping);
  });
});
