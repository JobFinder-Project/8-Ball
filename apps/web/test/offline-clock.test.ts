import { describe, it, expect } from 'vitest';
import { createRandom } from '@sinuca/core';
import { GameController } from '../src/game/GameController';
import { OfflineClock } from '../src/game/OfflineClock';
describe('relógio offline independente do desenho', () => {
  it('recupera uma tacada sem passo gigante ou perda de colisões', () => {
    const a = new GameController(undefined, createRandom(33)),
      b = new GameController(undefined, createRandom(33));
    for (const g of [a, b]) {
      g.setPower(1);
      g.shoot();
    }
    let now = 0;
    const clock = new OfflineClock(a, () => now);
    now = 2500;
    clock.drain(100000);
    for (let i = 0; i < 2500; i++) b.tick(0.001);
    expect(a.balls).toEqual(b.balls);
    expect(a.match).toEqual(b.match);
    expect(clock.pendingSeconds).toBeLessThan(0.001);
  });
  it('avança vários turnos enquanto a página não executou, preservando a saída', () => {
    const g = new GameController();
    let now = 0;
    const clock = new OfflineClock(g, () => now);
    now = 65000;
    clock.drain();
    expect(g.match.turn).toBe(0);
    expect(g.clock).toBeCloseTo(25);
    expect(g.match.isBreak).toBe(true);
    expect(g.match.ballInHandKitchenOnly).toBe(true);
  });
  it('preserva a pausa de efeitos local e descarta dívida apenas ao reiniciar explicitamente', () => {
    const g = new GameController();
    let now = 0;
    const clock = new OfflineClock(g, () => now);
    g.setPaused(true);
    now = 40000;
    clock.drain();
    expect(g.clock).toBe(30);
    g.setPaused(false);
    g.newGame();
    now = 50000;
    clock.drain();
    expect(g.clock).toBe(30);
  });
});
