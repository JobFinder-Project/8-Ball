import type { Ball, TableGeometry, Vec2 } from '../../packages/core/src';

/** Hungarian, custo linear ou quadrático. Nunca associa números/cores. */
export function matchingDistance(a: readonly Vec2[], b: readonly Vec2[], squared = false): number {
  if (a.length !== b.length) throw new Error('Comparar capturas distintas separadamente');
  const n = a.length;
  if (!n) return 0;
  const u = new Float64Array(n + 1),
    v = new Float64Array(n + 1);
  const p = new Int32Array(n + 1),
    way = new Int32Array(n + 1);
  for (let i = 1; i <= n; i++) {
    p[0] = i;
    let j0 = 0;
    const min = new Float64Array(n + 1).fill(Infinity),
      used = new Uint8Array(n + 1);
    do {
      used[j0] = 1;
      const i0 = p[j0]!;
      let delta = Infinity,
        j1 = 0;
      for (let j = 1; j <= n; j++)
        if (!used[j]) {
          const d = Math.hypot(a[i0 - 1]!.x - b[j - 1]!.x, a[i0 - 1]!.y - b[j - 1]!.y);
          const cost = (squared ? d * d : d) - u[i0]! - v[j]!;
          if (cost < min[j]!) {
            min[j] = cost;
            way[j] = j0;
          }
          if (min[j]! < delta) {
            delta = min[j]!;
            j1 = j;
          }
        }
      for (let j = 0; j <= n; j++) {
        if (used[j]) {
          u[p[j]!]! += delta;
          v[j]! -= delta;
        } else min[j]! -= delta;
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do {
      const j1 = way[j0]!;
      p[j0] = p[j1]!;
      j0 = j1;
    } while (j0);
  }
  const cost = Math.max(0, -v[0]!) / n;
  return squared ? Math.sqrt(cost) : cost;
}

export function spatialMetrics(balls: readonly Ball[], table: TableGeometry) {
  const objects = balls.filter((b) => b.active && b.id !== 0),
    n = objects.length;
  const { length, width } = table.spec;
  const regions = Array<number>(8).fill(0);
  for (const b of objects)
    regions[
      Math.min(3, Math.max(0, Math.floor((b.x / length) * 4))) +
        4 * Math.min(1, Math.max(0, Math.floor((b.y / width) * 2)))
    ]!++;
  const entropy =
    n > 1 ? -regions.reduce((s, c) => (c ? s + (c / n) * Math.log(c / n) : s), 0) / Math.log(8) : 0;
  // Máximo realmente atingível com n bolas discretas (não simplesmente ln(min(n,8))).
  const maxCounts = Array.from({ length: 8 }, (_, i) => Math.floor(n / 8) + (i < n % 8 ? 1 : 0));
  const maxEntropy =
    n > 1
      ? -maxCounts.reduce((s, c) => (c ? s + (c / n) * Math.log(c / n) : s), 0) / Math.log(8)
      : 0;
  let distances = 0;
  const clustered = new Set<Ball>();
  for (let i = 0; i < n; i++)
    for (let j = 0; j < i; j++) {
      const a = objects[i]!,
        b = objects[j]!,
        d = Math.hypot(a.x - b.x, a.y - b.y);
      distances += d;
      if (d < 2 * 57.15) {
        clustered.add(a);
        clustered.add(b);
      }
    }
  const rackHalf = objects.filter((b) => b.x >= length / 2).length;
  return {
    n,
    regions,
    entropy,
    maxEntropy,
    entropyAttainable: maxEntropy ? entropy / maxEntropy : 0,
    meanDistance: n > 1 ? (2 * distances) / (n * (n - 1) * Math.hypot(length, width)) : 0,
    concentration: n ? Math.abs(2 * rackHalf - n) / n : 0,
    rackHalf: n ? rackHalf / n : 0,
    nearFoot: objects.filter(
      (b) => Math.hypot(b.x - table.footSpot.x, b.y - table.footSpot.y) < 300,
    ).length,
    occupied: regions.filter((c) => c > 0).length,
    clustered: n ? clustered.size / n : 0,
  };
}

/** Sensibilidade a espelhamento e a alinhamentos globais pequenos (≤2°, ≤D). */
export function alignedMatching(
  a: readonly Vec2[],
  b: readonly Vec2[],
  table: TableGeometry,
): number {
  if (!a.length) return 0;
  const center = (ps: readonly Vec2[]) => ({
    x: ps.reduce((s, p) => s + p.x, 0) / ps.length,
    y: ps.reduce((s, p) => s + p.y, 0) / ps.length,
  });
  const ca = center(a),
    pivot = table.footSpot;
  let best = Infinity;
  for (const reflect of [false, true])
    for (const degrees of [-2, -1, 0, 1, 2]) {
      const angle = (degrees * Math.PI) / 180,
        c = Math.cos(angle),
        s = Math.sin(angle);
      const transformed = b.map((p) => {
        const x = p.x - pivot.x,
          y = (reflect ? table.spec.width - p.y : p.y) - pivot.y;
        return { x: pivot.x + x * c - y * s, y: pivot.y + x * s + y * c };
      });
      const cb = center(transformed),
        dx = ca.x - cb.x,
        dy = ca.y - cb.y;
      const k = Math.min(1, 57.15 / (Math.hypot(dx, dy) || 1));
      best = Math.min(
        best,
        matchingDistance(
          a,
          transformed.map((p) => ({ x: p.x + k * dx, y: p.y + k * dy })),
        ),
      );
    }
  return best;
}

export function energy(balls: readonly Ball[]) {
  return balls
    .filter((b) => b.active)
    .reduce(
      (s, b) =>
        s + 0.5 * (b.vx * b.vx + b.vy * b.vy) + 0.2 * (b.ux * b.ux + b.uy * b.uy + b.side * b.side),
      0,
    );
}
