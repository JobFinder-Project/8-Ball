import { describe, expect, it } from 'vitest';
import {
  BALL_DIAMETER,
  BALL_RADIUS,
  createTableGeometry,
  TABLE_7FT,
  TABLE_8FT,
  TABLE_9FT,
} from '@sinuca/core';
import { GameController } from '../src/game/GameController';

describe('mesa inicial de 7 pés', () => {
  it('usa a configuração de 7 pés também ao iniciar outra partida', () => {
    const game = new GameController();
    expect(game.table.spec).toEqual(TABLE_7FT);
    game.newGame();
    expect(game.table.spec).toEqual(TABLE_7FT);
    expect(game.table.headSpot).toEqual({ x: 1981 / 4, y: 991 / 2 });
    expect(game.table.footSpot).toEqual({ x: (1981 * 3) / 4, y: 991 / 2 });
    expect(game.table.centerSpot).toEqual({ x: 1981 / 2, y: 991 / 2 });
  });

  it('mantém o tamanho das bolas e um rack sem sobreposição dentro da área jogável', () => {
    const game = new GameController();
    expect(BALL_DIAMETER).toBe(57.15);
    expect(game.balls).toHaveLength(16);
    for (const [i, ball] of game.balls.entries()) {
      expect(ball.x).toBeGreaterThanOrEqual(BALL_RADIUS);
      expect(ball.x).toBeLessThanOrEqual(TABLE_7FT.length - BALL_RADIUS);
      expect(ball.y).toBeGreaterThanOrEqual(BALL_RADIUS);
      expect(ball.y).toBeLessThanOrEqual(TABLE_7FT.width - BALL_RADIUS);
      for (const other of game.balls.slice(i + 1))
        expect(Math.hypot(ball.x - other.x, ball.y - other.y)).toBeGreaterThanOrEqual(
          BALL_DIAMETER - 1e-8,
        );
    }
    expect({ x: game.balls[1]!.x, y: game.balls[1]!.y }).toEqual(game.table.footSpot);
  });

  it('a colocação inicial acompanha a nova linha de saída e os limites laterais', () => {
    const game = new GameController();
    expect(game.placementArea).toEqual({ minX: BALL_RADIUS, maxX: TABLE_7FT.length / 4 });
    expect(game.placeCue({ x: 2000, y: 2000 })).toBe(true);
    expect(game.cueBall.x).toBe(TABLE_7FT.length / 4);
    expect(game.cueBall.y).toBe(TABLE_7FT.width - BALL_RADIUS);
    game.match.ballInHandKitchenOnly = false;
    expect(game.placementArea.maxX).toBe(TABLE_7FT.length - BALL_RADIUS);
  });

  it('estreita só a madeira, sem mudar a área jogável, marcações ou a geometria de contato', () => {
    const current = new GameController().table;
    const previous = createTableGeometry({ ...TABLE_7FT, railWidth: 170 });
    expect(current.spec.railWidth).toBe(115);
    expect(current.spec.railWidth - current.spec.cushionWidth).toBe(75);
    expect({ ...previous, spec: current.spec }).toEqual(current);
    expect(TABLE_8FT.railWidth).toBe(170);
    expect(TABLE_9FT.railWidth).toBe(170);
  });

  it('afina a faixa verde sem aumentar a madeira ou mudar a área e os contatos de jogo', () => {
    const current = new GameController().table;
    const previous = createTableGeometry({ ...TABLE_7FT, cushionWidth: 64, railWidth: 140 });
    expect(current.spec.cushionWidth).toBe(40);
    expect(current.spec.railWidth - current.spec.cushionWidth).toBe(75);
    expect(current.spec.length).toBe(previous.spec.length);
    expect(current.spec.width).toBe(previous.spec.width);
    expect(current.cushions).toEqual(previous.cushions);
    expect(current.playfield).toEqual(previous.playfield);
    expect(current.pockets).toEqual(previous.pockets);
    expect(current.headSpot).toEqual(previous.headSpot);
    expect(current.footSpot).toEqual(previous.footSpot);
    expect(TABLE_8FT.cushionWidth).toBe(64);
    expect(TABLE_9FT.cushionWidth).toBe(64);
  });

  it('preserva medidas e recuos das bocas e bicos aprovados', () => {
    const current = new GameController().table;
    const previous = createTableGeometry(TABLE_9FT);
    for (const key of ['cornerJaw', 'sideMouth', 'sideThroat', 'jawDepth'] as const)
      expect(current.spec[key]).toBe(previous.spec[key]);
    for (const [i, pocket] of current.pockets.entries()) {
      const before = previous.pockets[i]!;
      const anchor = (length: number, width: number) => ({
        x: [0, length / 2, length, 0, length / 2, length][i]!,
        y: i < 3 ? 0 : width,
      });
      const a = anchor(current.spec.length, current.spec.width);
      const b = anchor(previous.spec.length, previous.spec.width);
      expect(pocket.radius).toBe(before.radius);
      expect(pocket.axis).toEqual(before.axis);
      expect(pocket.kind).toBe(before.kind);
      expect(pocket.center.x - a.x).toBeCloseTo(before.center.x - b.x, 10);
      expect(pocket.center.y - a.y).toBeCloseTo(before.center.y - b.y, 10);
      expect(pocket.throat.x - a.x).toBeCloseTo(before.throat.x - b.x, 10);
      expect(pocket.throat.y - a.y).toBeCloseTo(before.throat.y - b.y, 10);
    }
  });
});
