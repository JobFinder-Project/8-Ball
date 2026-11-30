import { describe, expect, it } from 'vitest';
import {
  BALL_RADIUS,
  createSimulation,
  createTableGeometry,
  detectPocket,
  step,
  TABLE_7FT,
  TABLE_8FT,
  TABLE_9FT,
} from '../src';
import { layout, table } from './helpers';

describe('perfil das caçapas', () => {
  it.each([TABLE_7FT, TABLE_8FT, TABLE_9FT])(
    'separa o poço central da boca e preserva os quatro cantos (mesa $length)',
    (spec) => {
      const geometry = createTableGeometry(spec);
      for (const p of geometry.pockets) {
        const anchor = {
          x: p.kind === 'side' ? spec.length / 2 : p.axis.x < 0 ? 0 : spec.length,
          y: p.axis.y < 0 ? 0 : spec.width,
        };
        if (p.kind === 'corner') {
          expect(p.radius).toBe(58);
          expect(Math.abs(p.center.x - anchor.x)).toBe(40);
          expect(Math.abs(p.center.y - anchor.y)).toBe(40);
          expect(Math.abs(p.throat.x - anchor.x)).toBe(7);
          expect(Math.abs(p.throat.y - anchor.y)).toBe(7);
        } else {
          expect(p.radius / 58).toBeCloseTo(0.82, 10);
          const offset = Math.abs(p.center.y - anchor.y);
          expect(offset + p.radius).toBeCloseTo(40 + 58, 10);
          expect(offset - p.radius).toBeGreaterThan(0);
          // Boca central mais larga que a dos cantos, conforme as cotas da planta.
          expect((spec.sideMouth * 2) / (spec.cornerJaw * Math.SQRT2)).toBeCloseTo(13 / 11.55, 2);
          const ends = geometry.cushionShapes.flatMap((shape) => [shape[0]!, shape[9]!]);
          const jaws = ends.filter((v) => Math.hypot(v.x - p.center.x, v.y - p.center.y) < 60);
          expect(jaws).toHaveLength(2);
          for (const jaw of jaws)
            expect(Math.hypot(jaw.x - p.center.x, jaw.y - p.center.y)).toBeCloseTo(p.radius, 9);
          // Captura usa o novo poço, não o raio antigo de 56 mm.
          const ball = layout({ 0: [p.center.x + p.radius + 1, p.center.y] })[0]!;
          expect(detectPocket(ball, { ...geometry, pockets: [p] })).toBeNull();
          ball.x = p.center.x + p.radius - 1;
          expect(detectPocket(ball, geometry)?.id).toBe(p.id);
        }
      }
    },
  );

  it('preserva ponto a ponto as curvas físicas dos oito bicos de canto aprovados', () => {
    const geometry = createTableGeometry(TABLE_7FT);
    for (const p of geometry.pockets.filter((p) => p.kind === 'corner')) {
      const sx = -Math.sign(p.axis.x),
        sy = -Math.sign(p.axis.y);
      const origin = { x: sx > 0 ? 0 : TABLE_7FT.length, y: sy > 0 ? 0 : TABLE_7FT.width };
      for (const [a, b] of [
        [
          { x: 28, y: -42 },
          { x: 88, y: 0 },
        ],
        [
          { x: 0, y: 88 },
          { x: -42, y: 28 },
        ],
      ]) {
        const middle = { x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 };
        const distance = Math.hypot(-40 - middle.x, -40 - middle.y);
        const control = {
          x: middle.x + (4 * (-40 - middle.x)) / distance,
          y: middle.y + (4 * (-40 - middle.y)) / distance,
        };
        for (let i = 0; i <= 4; i++) {
          const t = i / 4,
            u = 1 - t;
          const x = origin.x + sx * (u * u * a!.x + 2 * u * t * control.x + t * t * b!.x);
          const y = origin.y + sy * (u * u * a!.y + 2 * u * t * control.y + t * t * b!.y);
          expect(
            geometry.cushions.some(
              (s) => Math.hypot(s.x1 - x, s.y1 - y) < 1e-9 || Math.hypot(s.x2 - x, s.y2 - y) < 1e-9,
            ),
          ).toBe(true);
        }
      }
    }
  });

  it('todas as faces visíveis dos bicos têm segmentos físicos coincidentes', () => {
    expect(table.cushionShapes).toHaveLength(6);
    for (const shape of table.cushionShapes) {
      // Cinco pontos em cada curva, mais a face reta e dois pontos do fundo.
      expect(shape).toHaveLength(12);
      for (let i = 0; i < 9; i++) {
        const a = shape[i]!,
          b = shape[i + 1]!;
        expect(
          table.cushions.some((s) => s.x1 === a.x && s.y1 === a.y && s.x2 === b.x && s.y2 === b.y),
        ).toBe(true);
      }
    }
  });

  it.each([0, 1, 2, 3, 4, 5])(
    'abertura %s aceita entrada central e não captura lateral distante',
    (id) => {
      const p = table.pockets[id]!;
      const ball = layout({ 0: [p.throat.x - p.axis.x * 400, p.throat.y - p.axis.y * 400] })[0]!;
      ball.vx = p.axis.x * 1500;
      ball.vy = p.axis.y * 1500;
      const sim = createSimulation(table, [ball]);
      let captured = -1;
      for (let i = 0; i < 2000 && ball.active; i++)
        step(sim, 0.001, { onPocket: (_b, pocket) => (captured = pocket.id) });
      expect(captured).toBe(id);
      const far = layout({
        0: [
          p.throat.x + p.axis.x * 2 - p.axis.y * (p.radius + BALL_RADIUS),
          p.throat.y + p.axis.y * 2 + p.axis.x * (p.radius + BALL_RADIUS),
        ],
      })[0]!;
      expect(detectPocket(far, { ...table, pockets: [p] })).toBeNull();
    },
  );

  it.each([0, 1, 2, 3, 4, 5])('bico próximo da caçapa %s bloqueia a bola', (id) => {
    const pocket = table.pockets[id]!;
    const jaw = table.cushions
      .filter(
        (s) =>
          s.lengthSq < 4000 &&
          Math.hypot((s.x1 + s.x2) / 2 - pocket.center.x, (s.y1 + s.y2) / 2 - pocket.center.y) <
            160,
      )
      .reduce((best, s) => {
        const distance = (v: typeof s) =>
          Math.hypot((v.x1 + v.x2) / 2 - pocket.center.x, (v.y1 + v.y2) / 2 - pocket.center.y);
        return distance(s) > distance(best) ? s : best;
      });
    const x = (jaw.x1 + jaw.x2) / 2,
      y = (jaw.y1 + jaw.y2) / 2;
    const length = Math.sqrt(jaw.lengthSq);
    let nx = -jaw.dy / length,
      ny = jaw.dx / length;
    if (nx * (table.centerSpot.x - x) + ny * (table.centerSpot.y - y) < 0) {
      nx = -nx;
      ny = -ny;
    }
    const ball = layout({ 0: [x + nx * (BALL_RADIUS + 8), y + ny * (BALL_RADIUS + 8)] })[0]!;
    ball.vx = -nx * 800;
    ball.vy = -ny * 800;
    const sim = createSimulation(table, [ball]);
    let contacts = 0;
    for (let i = 0; i < 100 && !contacts && ball.active; i++)
      step(sim, 0.001, { onCushionContact: () => contacts++ });
    expect(contacts).toBeGreaterThan(0);
    expect(ball.active).toBe(true);
    expect(ball.vx * nx + ball.vy * ny).toBeGreaterThan(0);
  });
});
