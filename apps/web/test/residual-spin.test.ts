import { describe, expect, it } from 'vitest';
import { createRandom, DEFAULT_PHYSICS } from '@sinuca/core';
import { GameController } from '../src/game/GameController';

describe('giro residual no controlador', () => {
  it('aguarda o giro terminar antes de liberar a próxima tacada', () => {
    const game = new GameController(undefined, createRandom(31));
    game.balls.forEach((b) => {
      b.active = b.id === 0;
    });
    game.setPower(0.1);
    expect(game.shoot()).toBe(true);
    // Estado após uma parada da translação: apenas giro vertical restante.
    const cue = game.cueBall;
    Object.assign(cue, { vx: 0, vy: 0, ux: 0, uy: 0, side: 750 });
    delete cue.pendingEffect;
    const position = [cue.x, cue.y];
    const orientation = [...cue.orientation];
    game.tick(0.01);
    expect(game.phase).toBe('rolling');
    expect(game.canAct).toBe(false);
    expect(game.shoot()).toBe(false);
    expect([cue.x, cue.y]).toEqual(position);
    expect(cue.orientation).not.toEqual(orientation);
    const { sideSpinDecay: a, sideSpinDamping: k } = DEFAULT_PHYSICS;
    const stopFrames = Math.ceil(Math.log1p((k * 750) / a) / k / 0.01) + 2;
    expect(stopFrames).toBeLessThan(200);
    for (let i = 0; i < stopFrames; i++) game.tick(0.01);
    expect(cue.side).toBe(0);
    expect(game.phase).toBe('aiming');
    expect(game.canAct).toBe(true);
  });
});
