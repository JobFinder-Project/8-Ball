import { describe, expect, it } from 'vitest';
import {
  BALL_DIAMETER,
  BALL_RADIUS,
  createBall,
  createSimulation,
  applyClothFriction,
  DEFAULT_CUE,
  DEFAULT_PHYSICS,
  identity,
  isMoving,
  resolveBallContact,
  rotateInPlace,
  step,
} from '../src';
import { table } from './helpers';

const isolated = { ...table, cushions: [], pockets: [] };
const { sideSpinDecay: a, sideSpinDamping: k } = DEFAULT_PHYSICS;
const spinAt = (initial: number, t: number) =>
  Math.max(0, (Math.abs(initial) + a / k) * Math.exp(-k * t) - a / k);
const stopTime = (initial: number) => Math.log1p((k * Math.abs(initial)) / a) / k;

describe('giro residual sem deslocamento', () => {
  const maxCueSpin = DEFAULT_CUE.maxSpeed * DEFAULT_CUE.maxTipOffset * 2.5;
  it.each([1e-12, -1e-12, 0.1, -0.1, 1000, -1000, maxCueSpin, -maxCueSpin])(
    'giro %s termina em tempo finito, sem inverter sinal nem reiniciar',
    (initial) => {
      const ball = createBall(0, 500, 500);
      ball.side = initial;
      const sim = createSimulation(isolated, [ball]);
      const dt = 0.001;
      const limit = Math.ceil(stopTime(initial) / dt) + 2;
      let previous = Math.abs(initial),
        steps = 0;
      while (isMoving([ball]) && steps < limit) {
        step(sim, dt);
        steps++;
        // Sem choque ou nova tacada não existe fonte para repor a energia do giro.
        expect(Math.abs(ball.side)).toBeLessThanOrEqual(previous);
        expect(ball.side * Math.sign(initial)).toBeGreaterThanOrEqual(0);
        previous = Math.abs(ball.side);
      }
      expect(ball.side).toBe(0);
      expect(isMoving([ball])).toBe(false);
      expect(steps * dt).toBeLessThanOrEqual(stopTime(initial) + 2 * dt);
      for (let i = 0; i < 100; i++) step(sim, dt);
      expect([ball.vx, ball.vy, ball.ux, ball.uy, ball.side]).toEqual([0, 0, 0, 0, 0]);
      expect(isMoving([ball])).toBe(false);
    },
  );

  it.each([-1, 1])(
    'gira em torno do eixo vertical e dissipa sem deslocar o centro, sinal %s',
    (sign) => {
      const ball = createBall(0, 500, 500);
      ball.orientation = identity();
      ball.side = sign * 1000;
      const sim = createSimulation(isolated, [ball]);
      const dt = 0.001;
      for (let i = 0; i < 100; i++) step(sim, dt);
      expect([ball.x, ball.y]).toEqual([500, 500]);
      expect([ball.vx, ball.vy, ball.ux, ball.uy]).toEqual([0, 0, 0, 0]);
      expect(ball.side).toBeCloseTo(sign * spinAt(1000, 0.1), 8);
      let angle = 0;
      for (let i = 1; i <= 100; i++) angle += (sign * spinAt(1000, i * dt) * dt) / BALL_RADIUS;
      const expected = identity();
      rotateInPlace(expected, 0, 0, 1, angle);
      for (let i = 0; i < 9; i++) expect(ball.orientation[i]).toBeCloseTo(expected[i]!, 8);
      expect(isMoving([ball])).toBe(true);
      const stopSteps = Math.ceil(stopTime(1000) / dt) + 2;
      for (let i = 0; i < stopSteps; i++) step(sim, dt);
      expect([ball.x, ball.y]).toEqual([500, 500]);
      expect(ball.side).toBe(0);
      expect(isMoving([ball])).toBe(false);
      const stopped = [...ball.orientation];
      step(sim);
      expect(ball.orientation).toEqual(stopped);
    },
  );

  it('uma colisão frontal pode parar o centro sem apagar o giro vertical', () => {
    const cue = createBall(0, 500, 500);
    const target = createBall(1, 500 + BALL_DIAMETER, 500);
    cue.vx = 1000;
    cue.side = 1000;
    // Colisão normal ideal isolada: a restituição real não é alterada no jogo.
    const params = { ...DEFAULT_PHYSICS, ballRestitution: 1 };
    resolveBallContact(cue, target, params);
    expect(cue.vx).toBe(0);
    expect(cue.side).toBe(1000);
    expect(target.vx).toBe(1000);
    const before = [...cue.orientation];
    const sim = createSimulation(isolated, [cue, target], params);
    for (let i = 0; i < 100; i++) step(sim);
    expect([cue.x, cue.y]).toEqual([500, 500]);
    expect(cue.side).toBeGreaterThan(0);
    expect(cue.orientation).not.toEqual(before);
    expect(target.x).toBeGreaterThan(500 + BALL_DIAMETER);
  });

  it('giro horizontal com centro parado não fica artificialmente girando no lugar', () => {
    const ball = createBall(0, 500, 500);
    ball.ux = 1000;
    const sim = createSimulation(isolated, [ball]);
    step(sim);
    expect(ball.vx).toBeGreaterThan(0);
    expect(ball.x).toBeGreaterThan(500);
    expect(ball.ux).toBeLessThan(1000);
  });

  it('a calibração revisada permite parar a translação mantendo giro residual', () => {
    const ball = createBall(0, 500, 500);
    Object.assign(ball, { vx: 150, ux: 150, side: 1000 });
    const sim = createSimulation(isolated, [ball]);
    let steps = 0;
    while (ball.vx !== 0 && steps++ < 10000) step(sim);
    expect(steps).toBeLessThan(10000);
    expect(ball.vx).toBe(0);
    expect(ball.side).toBeGreaterThan(0);
    const position = [ball.x, ball.y];
    const orientation = [...ball.orientation];
    for (let i = 0; i < 100; i++) step(sim);
    expect([ball.x, ball.y]).toEqual(position);
    expect(ball.orientation).not.toEqual(orientation);
    expect(ball.side).toBeGreaterThan(0);
  });

  it('não prolonga o giro forte e conserva término exato sem depender do passo', () => {
    expect(stopTime(1000)).toBeGreaterThan(1);
    expect(stopTime(1000)).toBeLessThan(2);
    expect(stopTime(maxCueSpin)).toBeLessThan(4.3);
    for (const dt of [0.001, 0.01, 0.04]) {
      const ball = createBall(0, 500, 500);
      ball.side = 1000;
      for (let i = 0; i < Math.round(0.4 / dt); i++) applyClothFriction(ball, dt, DEFAULT_PHYSICS);
      expect(ball.side).toBeCloseTo(spinAt(1000, 0.4), 8);
      applyClothFriction(ball, stopTime(1000), DEFAULT_PHYSICS);
      expect(ball.side).toBe(0);
    }
  });

  it.each([0, Math.PI / 2, Math.PI, -Math.PI / 2])(
    'um giro misto produz pequeno deslocamento na direção do deslize, sem sorteio (%s rad)',
    (angle) => {
      const run = () => {
        const ball = createBall(0, 500, 500, () => 0.5);
        Object.assign(ball, { ux: 200 * Math.cos(angle), uy: 200 * Math.sin(angle), side: 1000 });
        const sim = createSimulation(isolated, [ball]);
        for (let i = 0; i < 1000; i++) step(sim);
        return ball;
      };
      const ball = run();
      const dx = ball.x - 500,
        dy = ball.y - 500;
      expect(Math.hypot(dx, dy)).toBeGreaterThan(1);
      expect(Math.hypot(dx, dy)).toBeLessThan(BALL_RADIUS);
      expect(dx * Math.cos(angle) + dy * Math.sin(angle)).toBeGreaterThan(0);
      expect(dx * -Math.sin(angle) + dy * Math.cos(angle)).toBeCloseTo(0, 8);
      expect(ball.vx).toBe(0);
      expect(ball.vy).toBe(0);
      expect(ball.side).toBeGreaterThan(0);
      expect(run()).toEqual(ball);
    },
  );
});
