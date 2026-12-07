import { describe, expect, it, vi } from 'vitest';
import { PerspectiveCamera, Plane, Raycaster, Vector2, Vector3 } from 'three';
import {
  createTableGeometry,
  TABLE_7FT,
  TABLE_9FT,
  BALL_RADIUS,
  type TableSpec,
} from '@sinuca/core';
import { SceneRenderer } from '../src/render/SceneRenderer';

/** Exercita câmera e picking reais sem criar um contexto WebGL. */
function scene(width: number, height: number, padding: number, spec: TableSpec) {
  const table = createTableGeometry(spec);
  const camera = new PerspectiveCamera(30, 1, 50, 8000);
  const size = new Vector2();
  const renderer = {
    setSize: vi.fn((w: number, h: number) => size.set(w, h)),
    getSize: (out: Vector2) => out.copy(size),
    domElement: {
      style: {},
      getBoundingClientRect: () => ({
        left: 100 - padding,
        top: 50,
        width: width + padding,
        height,
      }),
    },
  };
  const instance = Object.assign(Object.create(SceneRenderer.prototype), {
    camera,
    renderer,
    game: { table },
  }) as SceneRenderer;
  instance.resize(width, height, padding);
  const bounds = instance.screenBounds();
  return { instance, camera, bounds, size, table };
}

describe.each([TABLE_7FT, TABLE_9FT])('canvas do taco sobre a calha (mesa $length)', (spec) => {
  it.each([true, false])(
    'usa a orientação da interface sem desalinhar o toque (retrato: %s)',
    (portrait) => {
      const { instance, camera, table, size } = scene(520, 560, 0, spec);
      instance.resize(520, 560, 0, portrait);
      Object.assign(instance, {
        world: { position: new Vector3(-table.spec.length / 2, 0, -table.spec.width / 2) },
        raycaster: new Raycaster(),
        pickPlane: new Plane(new Vector3(0, 1, 0), -BALL_RADIUS),
      });
      instance.screenBounds(); // updates the camera world matrix
      const p = new Vector3(
        300 - table.spec.length / 2,
        BALL_RADIUS,
        200 - table.spec.width / 2,
      ).project(camera);
      const picked = instance.pick(100 + ((p.x + 1) * size.x) / 2, 50 + ((1 - p.y) * size.y) / 2)!;
      expect(picked.x).toBeCloseTo(300, 7);
      expect(picked.y).toBeCloseTo(200, 7);
      expect(camera.up.x).toBe(portrait ? -1 : 0);
    },
  );
  it.each([
    [1360, 710, 16],
    [1633, 910, 19],
    [568, 719, 0],
  ] as const)(
    'ampliar somente a margem não muda o enquadramento (%s × %s, margem %s)',
    (width, height, padding) => {
      const baseline = scene(width, height, 0, spec),
        expanded = scene(width, height, padding, spec);
      for (const key of ['left', 'right', 'top', 'bottom'] as const)
        expect(expanded.bounds[key]).toBeCloseTo(baseline.bounds[key], 8);
      for (const point of [
        new Vector3(0, 0, 0),
        new Vector3(-1200, 50, -500),
        new Vector3(800, 28, 300),
      ]) {
        const a = point.clone().project(baseline.camera),
          b = point.clone().project(expanded.camera);
        expect(((b.x + 1) * expanded.size.x) / 2 - padding).toBeCloseTo(((a.x + 1) * width) / 2, 8);
        expect(b.y).toBeCloseTo(a.y, 8);
      }
    },
  );
  it('a seleção de pontos continua alinhada com a mesa após ampliar a margem', () => {
    const { instance, camera, table, size } = scene(1633, 910, 19, spec);
    // Valores privados de picking criados normalmente no construtor WebGL.
    Object.assign(instance, {
      world: { position: new Vector3(-table.spec.length / 2, 0, -table.spec.width / 2) },
      raycaster: new Raycaster(),
      pickPlane: new Plane(new Vector3(0, 1, 0), -BALL_RADIUS),
    });
    const point = new Vector3(
      400 - table.spec.length / 2,
      BALL_RADIUS,
      300 - table.spec.width / 2,
    ).project(camera);
    const actual = instance.pick(
      81 + ((point.x + 1) * size.x) / 2,
      50 + ((1 - point.y) * size.y) / 2,
    )!;
    expect(actual.x).toBeCloseTo(400, 7);
    expect(actual.y).toBeCloseTo(300, 7);
  });
});
