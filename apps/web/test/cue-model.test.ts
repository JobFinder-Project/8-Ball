import { describe, expect, it } from 'vitest';
import {
  BALL_DIAMETER,
  BALL_RADIUS,
  createBall,
  createTableGeometry,
  TABLE_9FT,
} from '@sinuca/core';
import { Mesh, MeshBasicMaterial, Vector3 } from 'three';
import { CUE_LENGTH, CueModel, cueElevation } from '../src/render/CueModel';
import type { Materials } from '../src/render/materials';
import { HEIGHTS } from '../src/render/table/layout';

describe('taco acima da madeira e das tabelas', () => {
  const table = createTableGeometry(TABLE_9FT);
  const mat = new MeshBasicMaterial();
  const materials = Object.fromEntries(
    ['tip', 'ferrule', 'shaft', 'ring', 'butt', 'wrap', 'bumper'].map((key) => [key, mat]),
  ) as unknown as Materials;

  it('mantém a inclinação habitual quando o taco já passa acima da madeira', () => {
    expect(cueElevation(1270, 635, 0, 0, { x: 0, y: 0 }, [], table)).toBe(0.075);
  });

  it.each([
    [60, 80, 0.25],
    [60, 1190, -0.25],
    [2480, 80, Math.PI - 0.25],
    [2480, 1190, Math.PI + 0.25],
    [BALL_RADIUS, 635, 0],
    [1270, BALL_RADIUS, Math.PI / 2],
    [2540 - BALL_RADIUS, 635, Math.PI],
    [1270, 1270 - BALL_RADIUS, -Math.PI / 2],
  ])('a malha inteira fica acima da borda junto de (%s, %s), direção %s', (x, y, angle) => {
    const cue = new CueModel(materials);
    const original = JSON.stringify(table);
    const position = new Vector3();
    for (const spin of [
      { x: 0, y: 0 },
      { x: 0, y: -1 },
      { x: 0, y: 1 },
      { x: -1, y: 0 },
      { x: 1, y: 0 },
    ]) {
      for (const pull of [0, 120, 240]) {
        cue.update(x, y, angle, pull, spin, true, [], table);
        cue.root.updateMatrixWorld(true);
        let lowest = Infinity;
        cue.root.traverse((object) => {
          if (!(object instanceof Mesh)) return;
          const vertices = object.geometry.getAttribute('position');
          for (let i = 0; i < vertices.count; i++) {
            position.fromBufferAttribute(vertices, i).applyMatrix4(object.matrixWorld);
            const insideOuter =
              position.x >= -170 && position.x <= 2710 && position.z >= -170 && position.z <= 1440;
            const outsideFelt =
              position.x <= 0 || position.x >= 2540 || position.z <= 0 || position.z >= 1270;
            if (insideOuter && outsideFelt) lowest = Math.min(lowest, position.y);
          }
        });
        // Se o taco não chega à borda (recuado/quase vertical), não há interseção a verificar.
        expect(lowest).toBeGreaterThanOrEqual(HEIGHTS.railTop + 0.1);
      }
    }
    expect(JSON.stringify(table)).toBe(original);
  });
});

describe('taco acima das bolas próximas', () => {
  it('mantém a inclinação habitual com espaço livre e ignora bolas encaçapadas', () => {
    const behind = createBall(1, 700 - BALL_DIAMETER, 600);
    behind.active = false;
    expect(cueElevation(700, 600, 0, 0, { x: 0, y: 0 }, [behind])).toBe(0.075);
  });

  it.each([
    0,
    Math.PI / 4,
    Math.PI / 2,
    (3 * Math.PI) / 4,
    Math.PI,
    -Math.PI / 4,
    -Math.PI / 2,
    (-3 * Math.PI) / 4,
  ])('não atravessa as bolas ao redor da branca, direção %s', (angle) => {
    const balls = Array.from({ length: 6 }, (_, i) =>
      createBall(
        i + 1,
        700 + Math.cos((i * Math.PI) / 3) * BALL_DIAMETER,
        600 + Math.sin((i * Math.PI) / 3) * BALL_DIAMETER,
      ),
    );
    for (const spin of [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: -1, y: 0 },
      { x: 0, y: 1 },
      { x: 0, y: -1 },
    ])
      for (const pull of [0, 120, 240]) {
        const tilt = cueElevation(700, 600, angle, pull, spin, balls);
        expect(Number.isFinite(tilt)).toBe(true);
        expect(tilt).toBeGreaterThanOrEqual(0.075);
        expect(tilt).toBeLessThanOrEqual(Math.PI / 2);
        const before = structuredClone(balls);
        const start = BALL_RADIUS + 6 + pull;
        for (const b of balls) {
          const bx = -(b.x - 700) * Math.cos(angle) - (b.y - 600) * Math.sin(angle);
          const by = -spin.y * BALL_RADIUS * 0.45;
          const bz =
            (b.x - 700) * Math.sin(angle) -
            (b.y - 600) * Math.cos(angle) +
            spin.x * BALL_RADIUS * 0.45;
          for (let s = 0; s <= CUE_LENGTH; s += 8) {
            const radius = 6.6 + 8 * Math.min(1, s / (CUE_LENGTH - 30));
            const distance = Math.hypot(
              bx - (start + s) * Math.cos(tilt),
              by - (start + s) * Math.sin(tilt),
              bz,
            );
            expect(distance).toBeGreaterThan(BALL_RADIUS + radius);
          }
        }
        expect(balls).toEqual(before);
      }
  });
});
