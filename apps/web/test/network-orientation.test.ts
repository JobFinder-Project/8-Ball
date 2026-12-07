import { describe, expect, it } from 'vitest';
import { Quaternion } from 'three';
import { rotateInPlace } from '@sinuca/core';
import { GameController } from '../src/game/GameController';
import { BallOrientation } from '../src/render/BallOrientation';

describe('orientação visual após reconexão', () => {
  it('reconstrói a rotação a partir da orientação original do rack', () => {
    const game = new GameController();
    const ball = game.balls[8]!;
    const initial = [...ball.orientation];
    const before = new BallOrientation();
    before.quaternion(ball, true, false, new Quaternion());
    rotateInPlace(ball.orientation, 0, 1, 0, 1.2);
    const expected = before.quaternion(ball, false, false, new Quaternion());
    const reconnected = new BallOrientation().quaternion(
      ball,
      false,
      false,
      new Quaternion(),
      initial,
    );
    expect(reconnected.angleTo(expected)).toBeLessThan(1e-7);
  });
});
