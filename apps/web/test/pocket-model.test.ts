import { describe, expect, it } from 'vitest';
import { createTableGeometry, TABLE_7FT, TABLE_8FT, TABLE_9FT } from '@sinuca/core';
import {
  AlwaysDepth,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Raycaster,
  RingGeometry,
  Vector3,
} from 'three';
import { createPocketOpeningMaterial, type Materials } from '../src/render/materials';
import { AimGuide } from '../src/render/AimGuide';
import { GameController } from '../src/game/GameController';
import { buildTableModel } from '../src/render/table/TableModel';
import { buildPocketModel } from '../src/render/table/PocketModel';
import { HEIGHTS, pocketLayout } from '../src/render/table/layout';
import { createPocketProfile, createPocketRim } from '../src/render/table/pocketProfile';

const table = createTableGeometry(TABLE_9FT);
// Os testes conferem malhas, sem criar texturas de canvas ou contexto WebGL.
const materials = Object.fromEntries(
  ['felt', 'cushion', 'rail', 'pocketOpening', 'pocketRim', 'pearl', 'spot', 'slate'].map((key) => [
    key,
    new MeshBasicMaterial(),
  ]),
) as unknown as Materials;
materials.pocketOpening = createPocketOpeningMaterial();

type Point = { x: number; y: number };
function triangleDistanceSq(point: Point, a: Point, b: Point, c: Point): number {
  const cross = (u: Point, v: Point) =>
    (v.x - u.x) * (point.y - u.y) - (v.y - u.y) * (point.x - u.x);
  const signs = [cross(a, b), cross(b, c), cross(c, a)];
  const area = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  if (Math.abs(area) > 1e-8 && (signs.every((s) => s >= 0) || signs.every((s) => s <= 0))) return 0;
  const edge = (u: Point, v: Point) => {
    const dx = v.x - u.x,
      dy = v.y - u.y;
    const t = Math.max(
      0,
      Math.min(1, ((point.x - u.x) * dx + (point.y - u.y) * dy) / (dx * dx + dy * dy || 1)),
    );
    return (u.x + t * dx - point.x) ** 2 + (u.y + t * dy - point.y) ** 2;
  };
  return Math.min(edge(a, b), edge(b, c), edge(c, a));
}

describe('acabamento e seleção das caçapas', () => {
  it('limita o avanço dos seis poços sobre o feltro sem alargar as bocas', () => {
    for (const p of table.pockets) {
      if (p.kind === 'side') {
        expect(p.center.x).toBe(table.spec.length / 2);
        const distance = Math.min(Math.abs(p.center.y), Math.abs(p.center.y - table.spec.width));
        expect(distance - p.radius).toBeGreaterThan(0);
        expect(p.radius / table.pockets[0]!.radius).toBeCloseTo(0.82, 8);
      } else {
        const corner = {
          x: p.axis.x < 0 ? 0 : table.spec.length,
          y: p.axis.y < 0 ? 0 : table.spec.width,
        };
        const advance =
          -(p.center.x - corner.x) * p.axis.x - (p.center.y - corner.y) * p.axis.y + p.radius;
        expect(advance).toBeLessThanOrEqual(2);
      }
    }
  });

  it.each(table.pockets)('a boca $id tem acabamento aberto ligado aos bicos', (p) => {
    const profile = createPocketProfile(p, table);
    const group = buildPocketModel(profile, materials);
    const layout = pocketLayout(p);
    const aperture = group.getObjectByName('pocket-aperture') as Mesh<RingGeometry>;
    expect(aperture.position.toArray()).toEqual([p.center.x, layout.top, p.center.y]);
    expect(aperture.geometry.parameters.innerRadius).toBe(0);
    expect(aperture.geometry.parameters.outerRadius).toBe(p.radius);
    expect(aperture.renderOrder).toBe(-1);
    const material = aperture.material as MeshBasicMaterial;
    expect(material.depthTest).toBe(true);
    expect(material.depthFunc).toBe(AlwaysDepth);
    expect(material.depthWrite).toBe(true);
    const lip = group.getObjectByName('pocket-lip') as Mesh<RingGeometry>;
    expect(lip.position.toArray()).toEqual([p.center.x, 0, p.center.y]);
    expect(lip.geometry.parameters.thetaLength).toBeCloseTo(profile.arcSweep, 6);
    expect(lip.renderOrder).toBeGreaterThan(aperture.renderOrder);
    expect(lip.renderOrder).toBeLessThan(0);
    expect(profile.arcSweep).toBeGreaterThan(Math.PI * 0.75);
    expect(profile.arcSweep).toBeLessThan(Math.PI * 2);
    expect(group.getObjectByName('pocket-apron')).toBeUndefined();
    expect(group.children.map((child) => child.name)).toEqual(['pocket-aperture', 'pocket-lip']);
  });

  it('o destaque aberto termina antes das tabelas e não desenha sobre os bicos', () => {
    const game = new GameController();
    const guide = new AimGuide(game.table);
    const contains = (polygon: readonly Point[], point: Point) => {
      let inside = false;
      for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const a = polygon[i]!,
          b = polygon[j]!;
        if (
          a.y > point.y !== b.y > point.y &&
          point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x
        )
          inside = !inside;
      }
      return inside;
    };
    for (const p of game.table.pockets) {
      const ring = guide.group.getObjectByName(`pocket-selection-${p.id}`) as Mesh;
      const vertices = ring.geometry.getAttribute('position');
      for (let i = 0; i < vertices.count; i++) {
        const x = vertices.getX(i),
          y = vertices.getZ(i);
        // A parte interna fica no recorte circular; o lado externo não pode tocar os bicos.
        if (Math.hypot(x, y) < pocketLayout(p).cutRadius) continue;
        for (const shape of game.table.cushionShapes)
          expect(contains(shape, { x: p.center.x + x, y: p.center.y + y })).toBe(false);
      }
    }
  });

  it.each([false, true])(
    'as seis aberturas projetam círculos sem deformação (retrato: %s)',
    (portrait) => {
      const width = portrait ? 600 : 1920;
      const height = portrait ? 900 : 1080;
      const camera = new PerspectiveCamera(30, width / height, 50, 8000);
      camera.position.set(0, 6000, 0);
      camera.up.set(portrait ? -1 : 0, 0, portrait ? 0 : -1);
      camera.lookAt(0, 0, 0);
      camera.updateMatrixWorld();
      for (const p of table.pockets) {
        const aperture = buildPocketModel(createPocketProfile(p, table), materials).getObjectByName(
          'pocket-aperture',
        ) as Mesh<RingGeometry>;
        const project = (x: number, y: number, z: number) =>
          new Vector3(x - table.spec.length / 2, y, z - table.spec.width / 2).project(camera);
        const center = project(p.center.x, aperture.position.y, p.center.y);
        const positions = aperture.geometry.getAttribute('position');
        const radii: number[] = [];
        for (let i = 0; i < positions.count; i++) {
          const x = positions.getX(i),
            z = positions.getZ(i);
          expect(positions.getY(i)).toBeCloseTo(0, 5);
          if (Math.hypot(x, z) < p.radius - 0.01) continue;
          const projected = project(p.center.x + x, aperture.position.y, p.center.y + z);
          radii.push(
            Math.hypot(
              ((projected.x - center.x) * width) / 2,
              ((projected.y - center.y) * height) / 2,
            ),
          );
        }
        expect(radii).toHaveLength(193);
        expect(Math.max(...radii) - Math.min(...radii)).toBeLessThan(0.001);
      }
    },
  );

  it.each([TABLE_7FT, TABLE_8FT, TABLE_9FT])(
    'o arco se abre para a mesa e usa os dois bicos (mesa $length)',
    (spec) => {
      const geometry = createTableGeometry(spec);
      for (const p of geometry.pockets) {
        const profile = createPocketProfile(p, geometry);
        expect(profile.jaws).toHaveLength(2);
        for (const jaw of profile.jaws)
          expect(Math.hypot(jaw.x - p.center.x, jaw.y - p.center.y)).toBeLessThan(p.radius * 1.2);
        const positions = createPocketRim(profile).getAttribute('position');
        const start = new Vector3().fromBufferAttribute(positions, 0),
          end = new Vector3().fromBufferAttribute(positions, 192),
          back = new Vector3().fromBufferAttribute(positions, 96);
        expect(start.distanceTo(end)).toBeGreaterThan(p.radius);
        expect(back.x * p.axis.x + back.z * p.axis.y).toBeCloseTo(p.radius + 0.1, 4);
        const reference = createPocketProfile(
          geometry.pockets.find((other) => other.kind === p.kind)!,
          geometry,
        );
        expect(profile.arcSweep).toBeCloseTo(reference.arcSweep, 6);
      }
    },
  );

  it.each([TABLE_7FT, TABLE_9FT])(
    'nenhum vértice dos bicos invade as aberturas (mesa $length)',
    (spec) => {
      const table = createTableGeometry(spec);
      const model = buildTableModel(table, materials);
      const cushions = model.children.filter((child) => child.name === 'cushion') as Mesh[];
      expect(cushions).toHaveLength(6);
      for (const cushion of cushions) {
        const vertices = cushion.geometry.getAttribute('position');
        for (let i = 0; i < vertices.count; i++)
          for (const p of table.pockets)
            expect(
              Math.hypot(vertices.getX(i) - p.center.x, vertices.getZ(i) - p.center.y),
            ).toBeGreaterThanOrEqual(p.radius - 0.01);
      }
    },
  );

  it.each([TABLE_7FT, TABLE_8FT, TABLE_9FT])(
    'as duas tabelas chegam à borda de cada canto, sem pontinhas faltando (mesa $length)',
    (spec) => {
      const geometry = createTableGeometry(spec);
      const original = JSON.stringify(geometry);
      const model = buildTableModel(geometry, materials);
      model.updateMatrixWorld(true);
      const cushions = model.children.filter((child) => child.name === 'cushion');
      for (const p of geometry.pockets.filter((p) => p.kind === 'corner')) {
        const sx = Math.sign(p.axis.x),
          sy = Math.sign(p.axis.y);
        const inset = Math.min(Math.abs(p.center.x), Math.abs(p.center.x - spec.length));
        const back = inset + geometry.cushionShapes[4]!.at(-1)!.x;
        // Os dois pequenos vãos ficavam entre a parte traseira de cada bico e a madeira.
        // Os pontos acompanham o apoio real, inclusive quando ele fica sob a madeira.
        for (const [across, along] of [
          [back + 6, 62],
          [back + 2, 65],
          [back + 6, 68],
        ]) {
          for (const swap of [false, true]) {
            const x = p.center.x - sx * (swap ? along! : across!);
            const z = p.center.y - sy * (swap ? across! : along!);
            const ray = new Raycaster(new Vector3(x, 100, z), new Vector3(0, -1, 0));
            const hit = ray.intersectObjects(cushions)[0];
            expect(hit, `caçapa ${p.id}, ponto ${x}, ${z}`).toBeDefined();
            expect(hit!.point.y).toBeGreaterThan(HEIGHTS.cushionTop - 3);
          }
        }
      }
      expect(JSON.stringify(geometry)).toBe(original);
    },
  );

  it.each([TABLE_7FT, TABLE_9FT])(
    'nenhuma face ou aresta invade a abertura (mesa $length)',
    (spec) => {
      const table = createTableGeometry(spec);
      const model = buildTableModel(table, materials);
      const cushions = model.children.filter((child) => child.name === 'cushion') as Mesh[];
      const closest = table.pockets.map(() => Infinity);
      for (const cushion of cushions) {
        const positions = cushion.geometry.getAttribute('position');
        const index = cushion.geometry.getIndex();
        const count = index?.count ?? positions.count;
        for (let i = 0; i < count; i += 3) {
          const points = [0, 1, 2].map((offset) => {
            const id = index ? index.getX(i + offset) : i + offset;
            return { x: positions.getX(id), y: positions.getZ(id) };
          });
          for (const [id, p] of table.pockets.entries()) {
            if (
              Math.max(...points.map((v) => v.x)) < p.center.x - p.radius ||
              Math.min(...points.map((v) => v.x)) > p.center.x + p.radius ||
              Math.max(...points.map((v) => v.y)) < p.center.y - p.radius ||
              Math.min(...points.map((v) => v.y)) > p.center.y + p.radius
            )
              continue;
            closest[id] = Math.min(
              closest[id]!,
              triangleDistanceSq(p.center, points[0]!, points[1]!, points[2]!),
            );
          }
        }
      }
      for (const [id, p] of table.pockets.entries())
        expect(closest[id]).toBeGreaterThanOrEqual((p.radius - 0.05) ** 2);
    },
  );

  it('mantém a madeira visível nos quatro cantos, sem placa sobreposta', () => {
    const model = buildTableModel(table, materials);
    model.updateMatrixWorld(true);
    for (const p of table.pockets.filter((p) => p.kind === 'corner')) {
      for (const distance of [100, 120, 145]) {
        const ray = new Raycaster(
          new Vector3(p.center.x + p.axis.x * distance, 200, p.center.y + p.axis.y * distance),
          new Vector3(0, -1, 0),
        );
        const hit = ray.intersectObject(model, true)[0]!;
        expect(hit).toBeDefined();
        expect((hit.object as Mesh).material).toBe(materials.rail);
        expect(hit.point.y).toBeCloseTo(HEIGHTS.railTop, 5);
      }
    }
  });

  it('a moldura de 54 + 76 mm mantém madeira atrás das seis caçapas e sob os diamantes', () => {
    const geometry = createTableGeometry({ ...TABLE_7FT, cushionWidth: 54, railWidth: 130 });
    const model = buildTableModel(geometry, materials);
    model.updateMatrixWorld(true);
    const wood = model.children.filter((child) => (child as Mesh).material === materials.rail);
    const woodAt = (x: number, z: number) =>
      new Raycaster(new Vector3(x, 100, z), new Vector3(0, -1, 0)).intersectObjects(wood)[0];
    for (const p of geometry.pockets) {
      for (const angle of [-Math.PI / 6, 0, Math.PI / 6]) {
        const cos = Math.cos(angle),
          sin = Math.sin(angle);
        const distance = p.radius + 6;
        const hit = woodAt(
          p.center.x + (p.axis.x * cos - p.axis.y * sin) * distance,
          p.center.y + (p.axis.x * sin + p.axis.y * cos) * distance,
        );
        expect(hit, `apoio traseiro da caçapa ${p.id}`).toBeDefined();
        expect(hit!.point.y).toBeCloseTo(HEIGHTS.railTop, 5);
      }
    }
    const diamonds = model.children.filter((child) => (child as Mesh).material === materials.pearl);
    expect(diamonds).toHaveLength(18);
    for (const diamond of diamonds) {
      const hit = woodAt(diamond.position.x, diamond.position.z);
      expect(hit).toBeDefined();
      expect(hit!.point.y).toBeCloseTo(HEIGHTS.railTop, 5);
    }
  });

  it.each([32, 40, 45, 54, 64])(
    'a faixa de %s mm não se inverte nem projeta triângulos sobre o feltro',
    (cushionWidth) => {
      const geometry = createTableGeometry({
        ...TABLE_7FT,
        cushionWidth,
        railWidth: cushionWidth + 70,
      });
      const reference = createTableGeometry({ ...TABLE_7FT, cushionWidth: 64 });
      expect(geometry.cushions).toEqual(reference.cushions);
      expect(geometry.pockets).toEqual(reference.pockets);
      expect(geometry.playfield).toEqual(reference.playfield);
      const cross = (a: Point, b: Point, p: Point) =>
        (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
      for (const shape of geometry.cushionShapes) {
        for (let i = 0; i < shape.length; i++) {
          for (let j = i + 2; j < shape.length; j++) {
            if (i === 0 && j === shape.length - 1) continue;
            const a = shape[i]!,
              b = shape[(i + 1) % shape.length]!;
            const c = shape[j]!,
              d = shape[(j + 1) % shape.length]!;
            const crossing =
              cross(a, b, c) * cross(a, b, d) < -1e-8 && cross(c, d, a) * cross(c, d, b) < -1e-8;
            expect(crossing, `arestas ${i}/${j} não podem se cruzar`).toBe(false);
          }
        }
      }
      const model = buildTableModel(geometry, materials);
      model.updateMatrixWorld(true);
      const cushions = model.children.filter((child) => child.name === 'cushion') as Mesh[];
      const { length, width } = geometry.spec;
      const staysAtEdge = (x: number, z: number) => {
        expect(Number.isFinite(x) && Number.isFinite(z)).toBe(true);
        expect(x).toBeGreaterThan(-150);
        expect(x).toBeLessThan(length + 150);
        expect(z).toBeGreaterThan(-150);
        expect(z).toBeLessThan(width + 150);
        if (x > 0 && x < length && z > 0 && z < width)
          expect(Math.min(x, length - x, z, width - z)).toBeLessThan(6);
      };
      for (const cushion of cushions) {
        const positions = cushion.geometry.getAttribute('position');
        const index = cushion.geometry.getIndex();
        for (let i = 0; i < positions.count; i++) staysAtEdge(positions.getX(i), positions.getZ(i));
        const count = index?.count ?? positions.count;
        for (let i = 0; i < count; i += 3) {
          const ids = [0, 1, 2].map((offset) => (index ? index.getX(i + offset) : i + offset));
          staysAtEdge(
            ids.reduce((sum, id) => sum + positions.getX(id), 0) / 3,
            ids.reduce((sum, id) => sum + positions.getZ(id), 0) / 3,
          );
        }
      }
      for (const [x, z] of [
        [length / 4, -cushionWidth / 2],
        [(length * 3) / 4, width + cushionWidth / 2],
        [-cushionWidth / 2, width / 2],
        [length + cushionWidth / 2, width / 2],
      ]) {
        const hit = new Raycaster(new Vector3(x!, 100, z!), new Vector3(0, -1, 0)).intersectObjects(
          cushions,
        )[0];
        expect(hit).toBeDefined();
        expect(hit!.point.y).toBeCloseTo(HEIGHTS.cushionTop, 5);
      }
    },
  );

  it('o feltro cobre as gargantas e continua sob a madeira, sem expor a base preta', () => {
    const model = buildTableModel(table, materials);
    model.updateMatrixWorld(true);
    const felt = model.getObjectByName('felt-bed') as Mesh;
    expect(felt.renderOrder).toBeLessThan(-1);
    const { length, width, cushionWidth } = table.spec;
    // Região fora do antigo leito: a perspectiva da madeira mais alta não pode expor a base.
    for (const x of [-cushionWidth - 10, length + cushionWidth + 10]) {
      for (const z of [-cushionWidth - 10, width + cushionWidth + 10]) {
        const ray = new Raycaster(new Vector3(x, 100, z), new Vector3(0, -1, 0));
        expect(ray.intersectObject(felt)).toHaveLength(1);
      }
    }
  });

  it.each([false, true])(
    'o destaque acompanha a abertura em perspectiva (retrato: %s)',
    (portrait) => {
      const game = new GameController();
      game.match.ballInHand = false;
      game.match.calledPocket = 0;
      const guide = new AimGuide(game.table);
      guide.update(game, 0, false);
      const camera = new PerspectiveCamera(30, portrait ? 0.66 : 1.8, 50, 8000);
      camera.position.set(0, 6000, 0);
      camera.up.set(portrait ? -1 : 0, 0, portrait ? 0 : -1);
      camera.lookAt(0, 0, 0);
      camera.updateMatrixWorld();
      for (const p of game.table.pockets) {
        const layout = pocketLayout(p);
        const ring = guide.group.getObjectByName(`pocket-selection-${p.id}`) as Mesh<RingGeometry>;
        const profile = createPocketProfile(p, game.table);
        expect(ring.position.toArray()).toEqual([p.center.x, 0, p.center.y]);
        expect(ring.geometry.parameters.innerRadius).toBe(layout.selectionInnerRadius);
        expect(ring.geometry.parameters.outerRadius).toBe(layout.selectionOuterRadius);
        expect(ring.geometry.parameters.thetaLength).toBeCloseTo(profile.arcSweep, 6);
        expect(ring.geometry.parameters.thetaLength).toBeLessThan(Math.PI * 2);
        expect((ring.material as MeshBasicMaterial).depthTest).toBe(false);
        const project = (x: number, y: number, z: number) =>
          new Vector3(
            p.center.x + x - game.table.spec.length / 2,
            y,
            p.center.y + z - game.table.spec.width / 2,
          ).project(camera);
        const positions = ring.geometry.getAttribute('position');
        for (let i = 0; i < positions.count; i++) {
          const x = positions.getX(i),
            z = positions.getZ(i);
          const height = profile.heightAt(Math.atan2(z, x));
          // Nenhum ponto do destaque cruza o setor de entrada, nem por um segmento de fechamento.
          expect((x * p.axis.x + z * p.axis.y) / Math.hypot(x, z)).toBeGreaterThanOrEqual(
            Math.cos(profile.arcSweep / 2) - 1e-5,
          );
          const actualY = positions.getY(i) + ring.position.y;
          expect(actualY).toBeCloseTo(height + layout.selectionLift, 4);
          expect(
            (project(x, actualY, z).distanceTo(project(x, height, z)) * 1920) / 2,
          ).toBeLessThan(0.5);
        }
      }
      expect(guide.group.getObjectByName('pocket-selection-0')!.visible).toBe(true);
      expect(guide.group.getObjectByName('pocket-selection-1')!.visible).toBe(false);
    },
  );
});
