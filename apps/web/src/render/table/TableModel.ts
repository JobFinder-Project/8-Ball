import {
  CircleGeometry,
  ExtrudeGeometry,
  Group,
  Mesh,
  PlaneGeometry,
  ShapeGeometry,
  type BufferGeometry,
  type Material,
  type Shape,
} from 'three';
import type { TableGeometry } from '@sinuca/core';
import type { Materials } from '../materials';
import { roundedRect, shapeFrom } from '../shapes';
import { cutPocketOpening } from './pocketContours';
import { HEIGHTS, pocketLayout } from './layout';
import { buildPocketModel } from './PocketModel';
import { createPocketProfile } from './pocketProfile';
import { completeCornerCushionOutline } from './cushionOutline';
export { HEIGHTS } from './layout';

function extrude(
  shape: Shape,
  bottom: number,
  top: number,
  bevel: number,
  curveSegments = 24,
): BufferGeometry {
  const depth = Math.max(1, top - bottom - bevel * 2);
  const g = new ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel * 0.8,
    bevelSegments: 4,
    curveSegments,
  });
  g.rotateX(-Math.PI / 2);
  g.translate(0, bottom + bevel, 0);
  return g;
}

function flat(shapeGeometry: BufferGeometry, y: number): BufferGeometry {
  shapeGeometry.rotateX(-Math.PI / 2);
  shapeGeometry.translate(0, y, 0);
  return shapeGeometry;
}

function mesh(geometry: BufferGeometry, material: Material, cast = false, receive = true): Mesh {
  const m = new Mesh(geometry, material);
  m.castShadow = cast;
  m.receiveShadow = receive;
  m.renderOrder = -2;
  return m;
}

/** Monta a mesa completa (feltro, borrachas, trilhos, caçapas e marcações) em coordenadas do núcleo. */
export function buildTableModel(table: TableGeometry, mat: Materials): Group {
  const group = new Group();
  group.name = 'table';
  const { length: L, width: W, railWidth: rw, cushionWidth: cw } = table.spec;

  // Leito contínuo sob as gargantas: os vazios antigos expunham triângulos da base preta.
  const bedOutline = (margin: number) => [
    { x: -margin, y: -margin },
    { x: L + margin, y: -margin },
    { x: L + margin, y: W + margin },
    { x: -margin, y: W + margin },
  ];
  // Sobreposição oculta sob a madeira evita frestas de paralaxe entre os dois planos.
  const felt = mesh(flat(new ShapeGeometry(shapeFrom(bedOutline(cw + 20))), 0), mat.felt);
  felt.name = 'felt-bed';
  group.add(felt);

  // Borrachas com feltro.
  for (const outline of table.cushionShapes) {
    // Recorta também o corpo e o bisel: as pontas não podem invadir a abertura.
    const cut = table.pockets.reduce(
      (points, pocket) => cutPocketOpening(points, pocket.center, pocketLayout(pocket).cutRadius),
      completeCornerCushionOutline(outline, table),
    );
    const cushion = mesh(
      extrude(shapeFrom(cut), 0, HEIGHTS.cushionTop, 2.5, 8),
      mat.cushion,
      true,
      true,
    );
    cushion.name = 'cushion';
    group.add(cushion);
  }

  // Trilho de madeira; a abertura circular é composta depois da mesa.
  const outer = roundedRect(-rw, -rw, L + rw * 2, W + rw * 2, 70, 12);
  // Uma abertura circular em plano comum, sem duplicar recortes em alturas diferentes.
  const inner = bedOutline(cw);
  group.add(
    mesh(
      extrude(shapeFrom(outer, [inner]), HEIGHTS.railBottom, HEIGHTS.railTop, 7, 12),
      mat.rail,
      true,
      true,
    ),
  );

  for (const p of table.pockets) group.add(buildPocketModel(createPocketProfile(p, table), mat));

  // Diamantes (marcadores de mira) embutidos no trilho.
  const diamond = shapeFrom([
    { x: -11, y: 0 },
    { x: 0, y: -6 },
    { x: 11, y: 0 },
    { x: 0, y: 6 },
  ]);
  const railMid = -(cw + rw) / 2 - 4;
  const addDiamond = (x: number, y: number, rotate: boolean) => {
    const d = mesh(flat(new ShapeGeometry(diamond), HEIGHTS.railTop + 0.8), mat.pearl, false, true);
    d.position.set(x, 0, y);
    if (rotate) d.rotation.y = Math.PI / 2;
    group.add(d);
  };
  for (let k = 1; k < 8; k++) {
    if (k === 4) continue;
    addDiamond((L * k) / 8, railMid, false);
    addDiamond((L * k) / 8, W - railMid, false);
  }
  for (let k = 1; k < 4; k++) {
    addDiamond(railMid, (W * k) / 4, true);
    addDiamond(L - railMid, (W * k) / 4, true);
  }

  // Marcas: cabeça, centro e pé da mesa.
  for (const s of [table.headSpot, table.centerSpot, table.footSpot]) {
    const spot = mesh(flat(new CircleGeometry(9, 24), 0.25), mat.spot);
    spot.position.set(s.x, 0, s.y);
    group.add(spot);
  }

  // Base escura sob a mesa.
  const slate = mesh(
    new PlaneGeometry(L + rw * 2, W + rw * 2).rotateX(-Math.PI / 2),
    mat.slate,
    false,
    false,
  );
  slate.position.set(L / 2, -HEIGHTS.pocketDepth - 5, W / 2);
  group.add(slate);

  return group;
}
