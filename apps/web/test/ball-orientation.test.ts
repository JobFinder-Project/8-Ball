import { describe, expect, it } from 'vitest';
import { Quaternion, Vector3 } from 'three';
import { BALL_RADIUS, createRandom, integrateOrientation, rotateInPlace } from '@sinuca/core';
import { GameController } from '../src/game/GameController';
import { BallOrientation } from '../src/render/BallOrientation';
import { orientationToQuaternion } from '../src/render/coords';

describe('números voltados para cima no rack', () => {
  it.each([false, true])('o ponto da branca revela o giro vertical (retrato: %s)', (portrait) => {
    const game = new GameController();
    const cue = game.cueBall;
    const presentation = new BallOrientation();
    // A marca fica 18° fora do eixo: não parece imóvel no giro vertical puro.
    const mark = new Vector3(Math.cos(Math.PI / 10), -Math.sin(Math.PI / 10), 0);
    const initial = mark
      .clone()
      .applyQuaternion(presentation.quaternion(cue, true, portrait, new Quaternion()));
    cue.side = BALL_RADIUS * Math.PI;
    integrateOrientation(cue, 0.25);
    const rotated = mark
      .clone()
      .applyQuaternion(presentation.quaternion(cue, false, portrait, new Quaternion()));
    expect(rotated.y).toBeCloseTo(initial.y, 10);
    expect(rotated.distanceTo(initial)).toBeGreaterThan(0.2);
    expect(cue.vx).toBe(0);
    expect(cue.vy).toBe(0);
  });

  it.each([false, true])('alinha as 15 bolas sem mudar o núcleo (retrato: %s)', (portrait) => {
    const game = new GameController(undefined, createRandom(134));
    const before = structuredClone(game.balls);
    const presentation = new BallOrientation();
    for (const ball of game.balls.slice(1)) {
      const q = presentation.quaternion(ball, true, portrait, new Quaternion());
      expect(new Vector3(1, 0, 0).applyQuaternion(q).distanceTo(new Vector3(0, 1, 0))).toBeLessThan(
        1e-12,
      );
      const up = portrait ? new Vector3(-1, 0, 0) : new Vector3(0, 0, -1);
      expect(new Vector3(0, 1, 0).applyQuaternion(q).distanceTo(up)).toBeLessThan(1e-12);
    }
    expect(game.balls).toEqual(before);
  });

  it('adapta o topo dos números à orientação da tela antes da saída', () => {
    const game = new GameController();
    const presentation = new BallOrientation();
    const ball = game.balls[8]!;
    const q = new Quaternion();
    presentation.quaternion(ball, true, false, q);
    presentation.quaternion(ball, true, true, q);
    expect(new Vector3(0, 1, 0).applyQuaternion(q).distanceTo(new Vector3(-1, 0, 0))).toBeLessThan(
      1e-12,
    );
  });

  it('depois da saída mantém a rotação real, sem recolocar o número de frente', () => {
    const game = new GameController();
    const presentation = new BallOrientation();
    const ball = game.balls[12]!;
    const before = orientationToQuaternion(ball.orientation, new Quaternion());
    const initial = presentation.quaternion(ball, true, false, new Quaternion());
    rotateInPlace(ball.orientation, 1, 0, 0, 0.8);
    const after = orientationToQuaternion(ball.orientation, new Quaternion());
    const expected = after.clone().multiply(before.clone().invert()).multiply(initial);
    const actual = presentation.quaternion(ball, false, false, new Quaternion());
    expect(actual.angleTo(expected)).toBeLessThan(1e-7);
    expect(actual.angleTo(initial)).toBeCloseTo(0.8, 7);
    // Uma mudança de viewport durante a tacada também não reinicia a rotação.
    expect(
      presentation.quaternion(ball, false, true, new Quaternion()).angleTo(actual),
    ).toBeLessThan(1e-7);
  });

  it('uma nova partida não reutiliza o alinhamento das bolas anteriores', () => {
    const game = new GameController();
    const presentation = new BallOrientation();
    const old = game.balls[3]!;
    presentation.quaternion(old, true, false, new Quaternion());
    rotateInPlace(old.orientation, 0, 1, 0, 1);
    presentation.quaternion(old, false, false, new Quaternion());
    game.newGame();
    const q = presentation.quaternion(game.balls[3]!, true, false, new Quaternion());
    expect(new Vector3(1, 0, 0).applyQuaternion(q).distanceTo(new Vector3(0, 1, 0))).toBeLessThan(
      1e-12,
    );
    expect(new Vector3(0, 1, 0).applyQuaternion(q).distanceTo(new Vector3(0, 0, -1))).toBeLessThan(
      1e-12,
    );
  });
});
