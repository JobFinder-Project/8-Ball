import type { Pocket, TableGeometry, Vec2 } from '@sinuca/core';
import { RingGeometry } from 'three';
import { POCKET_SEGMENTS, pocketLayout } from './layout';

const clamp = (t: number) => Math.max(0, Math.min(1, t));
const relativeAngle = (angle: number, axis: number) =>
  Math.atan2(Math.sin(angle - axis), Math.cos(angle - axis));

/** Inclui a espessura do bisel na folga dos extremos do arco. */
function nearCushion(point: Vec2, shape: readonly Vec2[], clearance: number): boolean {
  let inside = false;
  for (let i = 0, j = shape.length - 1; i < shape.length; j = i++) {
    const a = shape[j]!,
      b = shape[i]!;
    if (
      a.y > point.y !== b.y > point.y &&
      point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x
    )
      inside = !inside;
    const dx = b.x - a.x,
      dy = b.y - a.y;
    const t = clamp(((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy || 1));
    if (Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy) < clearance) return true;
  }
  return inside;
}

export interface PocketProfile {
  pocket: Pocket;
  /** Extremidades livres das duas tabelas que delimitam esta boca. */
  jaws: readonly Vec2[];
  arcStart: number;
  arcSweep: number;
  heightAt(angle: number): number;
}

/** Um único perfil para interior, acabamento e seleção. O arco não fecha a boca. */
export function createPocketProfile(p: Pocket, table: TableGeometry): PocketProfile {
  const ends = new Map<string, { point: Vec2; count: number }>();
  for (const segment of table.cushions) {
    for (const point of [
      { x: segment.x1, y: segment.y1 },
      { x: segment.x2, y: segment.y2 },
    ]) {
      const key = `${point.x.toFixed(5)},${point.y.toFixed(5)}`;
      const existing = ends.get(key);
      if (existing) existing.count++;
      else ends.set(key, { point, count: 1 });
    }
  }
  const jaws = [...ends.values()]
    .filter(({ count }) => count === 1)
    .map(({ point }) => point)
    .sort(
      (a, b) =>
        Math.hypot(a.x - p.center.x, a.y - p.center.y) -
        Math.hypot(b.x - p.center.x, b.y - p.center.y),
    )
    .slice(0, 2);
  if (jaws.length !== 2) throw new Error(`Caçapa ${p.id} sem duas extremidades de tabela`);
  const axis = Math.atan2(p.axis.y, p.axis.x);
  const angles = jaws
    .map((jaw) => relativeAngle(Math.atan2(jaw.y - p.center.y, jaw.x - p.center.x), axis))
    .sort((a, b) => a - b);
  const min = angles[0]!,
    max = angles[1]!;
  // Pequeno respiro nos extremos: nem o couro nem o destaque atravessam os bicos.
  let trim = 3 / p.radius;
  const layout = pocketLayout(p);
  const blocked = (angle: number) => {
    // A faixa é mais larga que o couro: sua borda externa define o limite seguro.
    const radius = layout.selectionOuterRadius;
    const point = {
      x: p.center.x + radius * Math.cos(angle),
      y: p.center.y + radius * Math.sin(angle),
    };
    return table.cushionShapes.some((shape) => nearCushion(point, shape, 2.5));
  };
  const limit = (max - min) / 2 - 0.25;
  while (trim < limit && (blocked(axis + min + trim) || blocked(axis + max - trim)))
    trim += 1 / p.radius;
  const heightAt = () => layout.top;
  return { pocket: p, jaws, arcStart: axis + min + trim, arcSweep: max - min - 2 * trim, heightAt };
}

/** Couro e seleção usam o mesmo arco circular, sem deformação em altura. */
function pocketArc(
  profile: PocketProfile,
  inner: number,
  outer: number,
  lift: number,
): RingGeometry {
  const geometry = new RingGeometry(
    inner,
    outer,
    POCKET_SEGMENTS,
    1,
    -(profile.arcStart + profile.arcSweep),
    profile.arcSweep,
  ).rotateX(-Math.PI / 2);
  const positions = geometry.getAttribute('position');
  for (let i = 0; i < positions.count; i++) {
    const angle = Math.atan2(positions.getZ(i), positions.getX(i));
    positions.setY(i, profile.heightAt(angle) + lift);
  }
  positions.needsUpdate = true;
  geometry.computeVertexNormals();
  return geometry;
}

export function createPocketRim(profile: PocketProfile): RingGeometry {
  return pocketArc(profile, profile.pocket.radius + 0.1, profile.pocket.radius + 2.5, 0.1);
}

/** Faixa de seleção sobre o mesmo arco aberto do couro, não sobre um círculo completo. */
export function createPocketSelection(profile: PocketProfile): RingGeometry {
  const layout = pocketLayout(profile.pocket);
  return pocketArc(
    profile,
    layout.selectionInnerRadius,
    layout.selectionOuterRadius,
    layout.selectionLift,
  );
}
