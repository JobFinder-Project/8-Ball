import type { TableGeometry, Vec2 } from '@sinuca/core';

const same = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y) < 1e-5;

/** Fecha os pequenos vãos atrás dos bicos de canto, sem alterar a face de colisão.
 * O prolongamento entra no poço e depois recebe o mesmo recorte circular da tabela.
 */
export function completeCornerCushionOutline(
  outline: readonly Vec2[],
  table: TableGeometry,
): Vec2[] {
  const { length, width, cushionWidth: cw } = table.spec;
  const isJawEnd = (point: Vec2) =>
    table.cushions.filter(
      (s) => same(point, { x: s.x1, y: s.y1 }) || same(point, { x: s.x2, y: s.y2 }),
    ).length === 1;
  const seamAt = (back: Vec2, center: Vec2): Vec2 | null => {
    if (Math.abs(back.x + cw) < 1e-5 || Math.abs(back.x - length - cw) < 1e-5)
      return { x: back.x, y: center.y };
    if (Math.abs(back.y + cw) < 1e-5 || Math.abs(back.y - width - cw) < 1e-5)
      return { x: center.x, y: back.y };
    return null;
  };
  const result: Vec2[] = [];
  for (const [i, a] of outline.entries()) {
    const b = outline[(i + 1) % outline.length]!;
    result.push(a);
    const forward = isJawEnd(a);
    const jaw = forward ? a : b;
    const back = forward ? b : a;
    if (!isJawEnd(jaw)) continue;
    const pocket = table.pockets.find(
      (p) =>
        p.kind === 'corner' && Math.hypot(jaw.x - p.center.x, jaw.y - p.center.y) < p.radius * 1.3,
    );
    if (!pocket) continue;
    const seam = seamAt(back, pocket.center);
    if (!seam) continue;
    result.push(...(forward ? [pocket.center, seam] : [seam, pocket.center]));
  }
  return result;
}
