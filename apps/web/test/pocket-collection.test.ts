import { describe, expect, it, vi } from 'vitest';
import { createRandom } from '@sinuca/core';
import { GameController } from '../src/game/GameController';
import {
  PocketCollection,
  POCKET_FALL_DURATION,
  COLLECTION_TRAVEL_DURATION,
} from '../src/game/PocketCollection';

describe('ordem e ciclo de vida da coleta', () => {
  it('registra a ordem real, ignora duplicatas e reserva a branca para o retorno', () => {
    const collection = new PocketCollection();
    for (const id of [11, 3, 0, 8, 11]) collection.capture(id, id % 6);
    expect(collection.history.map((b) => b.ballId)).toEqual([11, 3, 0, 8]);
    expect(collection.balls.map((b) => b.ballId)).toEqual([11, 3, 8]);
    expect(collection.balls.map((b) => b.sequence)).toEqual([1, 2, 4]);
    expect(collection.balls[0]!.arrival).toBe(POCKET_FALL_DURATION + COLLECTION_TRAVEL_DURATION);
    expect(collection.balls[1]!.arrival).toBeGreaterThan(collection.balls[0]!.arrival);
  });

  it('não anuncia contato antes da chegada e anuncia cada chegada apenas uma vez', () => {
    const collection = new PocketCollection();
    collection.capture(5, 0);
    collection.capture(2, 1);
    expect(collection.tick(0.45)).toHaveLength(0);
    expect(collection.tick(0.7)).toHaveLength(0);
    expect(collection.tick(0.1).map((b) => b.ballId)).toEqual([5]);
    expect(collection.tick(1).map((b) => b.ballId)).toEqual([2]);
    expect(collection.tick(10)).toHaveLength(0);
    expect(collection.balls.every((b) => b.settled)).toBe(true);
  });

  it('remove bolas devolvidas, preserva o histórico e aceita um novo encaçapamento', () => {
    const collection = new PocketCollection();
    collection.capture(8, 0);
    collection.capture(2, 1);
    collection.capture(0, 2);
    collection.returnBall(8);
    collection.returnBall(0);
    expect(collection.balls.map((b) => b.ballId)).toEqual([2]);
    expect(collection.history.map((b) => b.returned)).toEqual([true, false, true]);
    collection.capture(8, 3);
    expect(collection.balls.map((b) => b.ballId)).toEqual([2, 8]);
    expect(collection.tick(10).map((b) => b.ballId)).toEqual([2, 8]);
  });

  it('limpa tudo e cancela chegadas pendentes ao reiniciar', () => {
    const collection = new PocketCollection();
    collection.capture(1, 0);
    collection.tick(0.5);
    collection.reset();
    expect(collection.time).toBe(0);
    expect(collection.history).toEqual([]);
    expect(collection.balls).toEqual([]);
    expect(collection.tick(10)).toEqual([]);
    collection.capture(4, 1);
    expect(collection.balls[0]!.sequence).toBe(1);
  });

  it('acomoda todas as 15 coloridas sem perder a ordem em capturas simultâneas', () => {
    const collection = new PocketCollection();
    const order = [15, 1, 12, 2, 14, 3, 10, 4, 13, 5, 11, 6, 9, 7, 8];
    order.forEach((id) => collection.capture(id, id % 6));
    expect(collection.tick(10).map((b) => b.ballId)).toEqual(order);
    expect(new Set(collection.balls.map((b) => b.sequence)).size).toBe(15);
  });

  it('ignora intervalos inválidos e não modifica o relógio', () => {
    const collection = new PocketCollection();
    collection.capture(2, 0);
    for (const dt of [0, -1, Infinity, NaN]) expect(collection.tick(dt)).toEqual([]);
    expect(collection.time).toBe(0);
  });
});

function pocketShot(ids: number[], isBreak = true) {
  const audio = {
    cue: vi.fn(),
    ball: vi.fn(),
    cushion: vi.fn(),
    pocket: vi.fn(),
    drop: vi.fn(),
    collection: vi.fn(),
  };
  const game = new GameController(audio, createRandom(123));
  const pocket = game.table.pockets[0]!;
  game.balls.forEach((b) => {
    b.active = b.id === 0 || ids.includes(b.id);
  });
  for (const id of ids) {
    const ball = game.balls[id]!;
    ball.x = pocket.throat.x + pocket.axis.x * 10;
    ball.y = pocket.throat.y + pocket.axis.y * 10;
  }
  game.match.isBreak = isBreak;
  game.setPower(0.1);
  game.shoot();
  // Para testar apenas coleta/regras, a branca para antes de atingir as outras bolas.
  const cue = game.cueBall;
  cue.vx = cue.vy = cue.ux = cue.uy = cue.side = 0;
  return { game, audio };
}

describe('coleta integrada ao controlador e às regras', () => {
  it('liga entrada, queda e acomodação aos respectivos instantes', () => {
    const { game, audio } = pocketShot([3]);
    game.tick(0.01);
    expect(game.collection.balls.map((b) => b.ballId)).toEqual([3]);
    expect(game.getView().collected.map((b) => b.ballId)).toEqual([3]);
    expect(audio.pocket).toHaveBeenCalledOnce();
    expect(audio.drop).not.toHaveBeenCalled();
    expect(audio.collection).not.toHaveBeenCalled();
    for (let i = 0; i < 30; i++) game.tick(0.01);
    expect(audio.drop).toHaveBeenCalledOnce();
    for (let i = 0; i < 130; i++) game.tick(0.01);
    expect(audio.collection).toHaveBeenCalledOnce();
    expect(audio.collection).toHaveBeenCalledWith(false);
    expect(game.falling).toEqual([]);
    game.tick(1);
    expect(audio.collection).toHaveBeenCalledOnce();
  });

  it('a 8 encaçapada na saída volta à mesa e não permanece na calha', () => {
    const { game, audio } = pocketShot([8]);
    for (let i = 0; i < 160; i++) game.tick(0.01);
    expect(game.balls[8]!.active).toBe(true);
    expect(game.collection.balls).toEqual([]);
    expect(game.collection.history[0]).toMatchObject({ ballId: 8, returned: true });
    expect(game.getView().collected).toEqual([]);
    expect(audio.collection).not.toHaveBeenCalled();
  });

  it('a branca retorna sem ocupar um lugar na bandeja', () => {
    const { game } = pocketShot([0]);
    for (let i = 0; i < 160; i++) game.tick(0.01);
    expect(game.cueBall.active).toBe(true);
    expect(game.collection.history[0]).toMatchObject({ ballId: 0, returned: true });
    expect(game.collection.balls).toEqual([]);
    expect(game.match.ballInHand).toBe(true);
  });

  it('reiniciar durante a queda cancela a animação e seus sons futuros', () => {
    const { game, audio } = pocketShot([4]);
    game.tick(0.01);
    game.newGame();
    for (let i = 0; i < 160; i++) game.tick(0.01);
    expect(game.collection.balls).toEqual([]);
    expect(game.collection.history).toEqual([]);
    expect(game.falling).toEqual([]);
    expect(audio.drop).not.toHaveBeenCalled();
    expect(audio.collection).not.toHaveBeenCalled();
    expect(game.balls.every((b) => b.active)).toBe(true);
  });
});
