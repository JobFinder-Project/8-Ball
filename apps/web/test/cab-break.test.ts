import { describe, it, expect } from 'vitest';
import { createRandom, createTopologyRack, createTableGeometry, TABLE_7FT } from '@sinuca/core';
import { createCabGame } from '../src/game/cabBreak';
import { GameController } from '../src/game/GameController';
import { physicalSeed } from '../../../scripts/sbp2/run';
describe('CAB web — seleção explícita sem promoção', () => {
  it('prepara uma seed por montagem; cancelamento não remonta nem aplica o contexto', () => {
    let calls = 0;
    const game = createCabGame('CAB-LN-B2', undefined, createRandom(7), () =>
      physicalSeed(++calls),
    );
    const expected = createTopologyRack(
      createTableGeometry(TABLE_7FT),
      createRandom(7),
      physicalSeed(1),
    );
    expect(game.balls).toEqual(expected.balls);
    expect(game.laboratory.seed).toBe(physicalSeed(1));
    game.setPower(0.01);
    expect(game.shoot()).toBe(false);
    expect(calls).toBe(1);
    game.newGame();
    expect(calls).toBe(2);
    const standard = new GameController(undefined, createRandom(7));
    expect(standard.balls.every((b) => b.physicalSlot === undefined)).toBe(true);
  });
  it('LN usa os controles/regras existentes e não vaza após repouso', () => {
    const game = createCabGame('CAB-LN-B2', undefined, createRandom(101), () => physicalSeed(1));
    game.setPower(1);
    expect(game.shoot()).toBe(true);
    const sim = (
      game as unknown as { sim: { breakPhysics?: { contactOptions: { damping: string } } } }
    ).sim;
    expect(sim.breakPhysics?.contactOptions.damping).toBe('ln-energy');
    for (let i = 0; i < 2000 && game.phase === 'rolling'; i++) game.tick(0.01);
    expect(game.phase).toBe('aiming');
    expect(game.match.isBreak).toBe(false);
    expect(sim.breakPhysics).toBeUndefined();
  });
});
