import { BALL_DIAMETER as D } from './constants';
import { createPerfectRack } from './perfectRack';
import { breakUniform } from './physics/breakRandom';
import type { TableGeometry } from './table/types';

/** Experimental supported assembly, without global rotation or outcome-dependent retries.
 * Row widths and offsets are sampled BEFORE the shot. Every posterior ball is
 * placed against its most restrictive existing support. The initial wedge stays fixed.
 * `spread` bounds each row's extra span, not a gap assigned independently to every pair.
 */
export function createSupportRack(
  table: TableGeometry,
  random: () => number,
  seed: string,
  spread = 0.15,
) {
  if (!Number.isFinite(spread) || spread < 0 || spread > 0.25)
    throw Error('Invalid experimental support spread');
  const balls = createPerfectRack(table, random);
  const objects = balls.filter((b) => b.id !== 0).sort((a, b) => a.x - b.x || a.y - b.y);
  const nominal = objects.map(({ x, y }) => ({ x, y }));
  balls[0]!.physicalSlot = 0;
  let slot = 0;
  const rows = [];
  for (let row = 0; row < 5; row++) {
    const offset = row < 2 ? 0 : spread * (breakUniform(seed, 'gap-y', row, row) - 0.5);
    const gaps = Array.from({ length: row }, (_, col) =>
      row < 2 ? 0 : (spread / row) * breakUniform(seed, 'gap-y', row, slot + col + 2),
    );
    // Extra width is centered, so opening a row does not translate it to one side.
    let y = table.footSpot.y - (row * D) / 2 + offset - gaps.reduce((s, g) => s + g, 0) / 2;
    for (let col = 0; col <= row; col++) {
      const i = slot++;
      if (row < 2) {
        // Preserve the nominal wedge bit-for-bit on both table dimensions.
        objects[i]!.physicalSlot = i + 1;
        continue;
      }
      if (col) {
        const gap = gaps[col - 1]!;
        y += D + gap;
      }
      let x = table.footSpot.x;
      // Same-row y separations are >= D by construction. Excluding that row
      // avoids treating a roundoff-sized D deficit as a fictitious x support.
      for (let j = 0; j < i - col; j++) {
        const support = objects[j]!;
        const dy = y - support.y;
        if (Math.abs(dy) < D) x = Math.max(x, support.x + Math.sqrt(D * D - dy * dy));
      }
      Object.assign(objects[i]!, { x, y, physicalSlot: i + 1 });
    }
    rows.push({ row, offset, gaps });
  }
  const gaps = objects.flatMap((a, i) =>
    objects.slice(i + 1).map((b, j) => ({
      a: i + 1,
      b: i + j + 2,
      gap: Math.hypot(a.x - b.x, a.y - b.y) - D,
      nominalNeighbor:
        Math.abs(
          Math.hypot(nominal[i]!.x - nominal[i + j + 1]!.x, nominal[i]!.y - nominal[i + j + 1]!.y) -
            D,
        ) < 1e-8,
    })),
  );
  if (gaps.some((p) => p.gap < -1e-9)) throw Error('Overlapping supported rack');
  return {
    balls,
    geometry: {
      seed,
      spread,
      rows,
      gaps,
      options: { opening: 0, jitter: spread },
      rowOpenings: [0, 0, 0, 0, 0],
      mirrorOrder: false,
      rays: [] as { slot: number; requested: number; realized: number; angle: number }[],
      slots: objects.map((b, i) => ({
        slot: i + 1,
        id: b.id,
        x: b.x,
        y: b.y,
        dx: b.x - nominal[i]!.x,
        dy: b.y - nominal[i]!.y,
      })),
      exactEdges: gaps.filter((p) => Math.abs(p.gap) <= 1e-9).map(({ a, b }) => [a, b]),
      proximity: [1e-8, 0.001, 0.01].map((tolerance) => ({
        tolerance,
        edges: gaps.filter((p) => p.gap <= tolerance).map(({ a, b }) => [a, b]),
      })),
    },
  };
}
