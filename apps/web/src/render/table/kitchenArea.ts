import { Path, ShapeGeometry } from 'three';
import type { TableGeometry } from '@sinuca/core';
import { shapeFrom } from '../shapes';
import { POCKET_SEGMENTS, pocketLayout } from './layout';

/** Destaque sobre o leito, recortado pelos mesmos círculos das caçapas.
 * A parte sob madeira/tabelas é escondida pelo teste de profundidade do material.
 */
export function createKitchenArea(table: TableGeometry): ShapeGeometry {
  const { width, cushionWidth } = table.spec;
  const pockets = table.pockets.filter((p) => p.center.x + p.radius < table.headStringX);
  // Abrange os círculos inteiros sem alcançar os cantos externos arredondados da madeira.
  const margin =
    Math.max(
      cushionWidth + 20,
      ...pockets.map((p) => p.radius + Math.max(-p.center.x, -p.center.y, p.center.y - width)),
    ) + 1;
  const shape = shapeFrom([
    { x: -margin, y: -margin },
    { x: table.headStringX, y: -margin },
    { x: table.headStringX, y: width + margin },
    { x: -margin, y: width + margin },
  ]);
  for (const pocket of pockets) {
    const { center, radius } = pocketLayout(pocket);
    shape.holes.push(new Path().absarc(center.x, -center.y, radius, 0, Math.PI * 2, true));
  }
  return new ShapeGeometry(shape, POCKET_SEGMENTS / 2).rotateX(-Math.PI / 2);
}
