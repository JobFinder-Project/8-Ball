import type { Ball } from './ball';
import { BALL_DIAMETER as D } from './constants';
import { createPerfectRack } from './perfectRack';
import { breakUniform } from './physics/breakRandom';
import type { TableGeometry } from './table/types';

export interface TopologyRackOptions {
  /** Total longitudinal row-block opening budget, mm. */
  opening: number;
  /** Maximum admissible ray length per center, mm. */
  jitter: number;
}
export const DEFAULT_TOPOLOGY_RACK: Readonly<TopologyRackOptions> = Object.freeze({
  opening: 0.025,
  jitter: 0.025,
});

/** Geometrically admissible laboratory assembly, not the production rack.
 * One sample before the shot; no outcome selection or relaxation impulses.
 */
export function createTopologyRack(
  table: TableGeometry,
  random: () => number,
  seed: string,
  options: Readonly<TopologyRackOptions> = DEFAULT_TOPOLOGY_RACK,
) {
  if (
    !Number.isFinite(options.opening) ||
    !Number.isFinite(options.jitter) ||
    options.opening < 0 ||
    options.jitter < 0 ||
    options.opening + options.jitter > 0.05
  )
    throw Error('Invalid microscopic rack budget');
  const balls = createPerfectRack(table, random);
  const objects = balls.filter((ball) => ball.id !== 0).sort((a, b) => a.x - b.x || a.y - b.y);
  const nominal = objects.map((ball) => ({ x: ball.x, y: ball.y }));
  balls[0]!.physicalSlot = 0;
  objects.forEach((ball, i) => (ball.physicalSlot = i + 1));
  const rowOpenings = [0, 0, 0, 0, 0];
  let offset = 0,
    slot = 0;
  for (let row = 0; row < 5; row++) {
    if (row >= 2) {
      const draw = breakUniform(seed, 'rack-row', 0, row);
      rowOpenings[row] = draw < 0.5 ? 0 : ((draw - 0.5) * 2 * options.opening) / 3;
      offset += rowOpenings[row]!;
    }
    for (let col = 0; col <= row; col++) objects[slot++]!.x += offset;
  }
  const rays = [];
  const mirrorOrder = breakUniform(seed, 'rack-order', 0, 0) < 0.5;
  const order = Array.from({ length: 12 }, (_, i) => i + 3);
  // Randomize only the mirror ordering of coordinates, never IDs or outcomes.
  if (mirrorOrder)
    for (let start = 0, row = 2; row < 5; row++) {
      const count = row + 1;
      order.splice(start, count, ...order.slice(start, start + count).reverse());
      start += count;
    }
  for (const i of order) {
    const ball = objects[i]!,
      angle = 2 * Math.PI * breakUniform(seed, 'rack-angle', 0, i + 1);
    const ux = Math.cos(angle),
      uy = Math.sin(angle);
    const requested = options.jitter * breakUniform(seed, 'rack-length', 0, i + 1);
    let realized = requested;
    for (let j = 0; j < objects.length; j++) {
      if (i === j) continue;
      const other = objects[j]!,
        dx = ball.x - other.x,
        dy = ball.y - other.y,
        distance = Math.hypot(dx, dy);
      if (distance < D - 1e-9) throw Error('Infeasible microscopic rack');
      const projection = ux * dx + uy * dy,
        clearance = Math.max(0, (distance - D) * (distance + D));
      const discriminant = projection * projection - clearance;
      if (projection < 0 && discriminant > 0) {
        // Stable first root; never jump across the forbidden interval.
        const first = clearance / (-projection + Math.sqrt(discriminant));
        realized = Math.min(realized, Math.max(0, first));
      }
    }
    ball.x += realized * ux;
    ball.y += realized * uy;
    rays.push({ slot: i + 1, requested, realized, angle });
  }
  for (let i = 0; i < objects.length; i++)
    for (let j = 0; j < i; j++)
      if (Math.hypot(objects[i]!.x - objects[j]!.x, objects[i]!.y - objects[j]!.y) < D - 1e-9)
        throw Error('Overlapping microscopic rack');
  const gaps: { a: number; b: number; gap: number; nominalNeighbor: boolean }[] = [];
  for (let i = 0; i < objects.length; i++)
    for (let j = i + 1; j < objects.length; j++)
      gaps.push({
        a: i + 1,
        b: j + 1,
        gap: Math.hypot(objects[i]!.x - objects[j]!.x, objects[i]!.y - objects[j]!.y) - D,
        nominalNeighbor:
          Math.abs(Math.hypot(nominal[i]!.x - nominal[j]!.x, nominal[i]!.y - nominal[j]!.y) - D) <
          1e-8,
      });
  return {
    balls,
    geometry: {
      seed,
      options: { ...options },
      rowOpenings,
      mirrorOrder,
      rays,
      gaps,
      slots: objects.map((ball, i) => ({
        slot: i + 1,
        id: ball.id,
        x: ball.x,
        y: ball.y,
        dx: ball.x - nominal[i]!.x,
        dy: ball.y - nominal[i]!.y,
      })),
      exactEdges: gaps.filter((pair) => Math.abs(pair.gap) <= 1e-9).map(({ a, b }) => [a, b]),
      proximity: [1e-8, 0.001, 0.01].map((tolerance) => ({
        tolerance,
        edges: gaps.filter((pair) => pair.gap <= tolerance).map(({ a, b }) => [a, b]),
      })),
    },
  };
}

/** Explicit metadata survives JSON/replays; sort by x after jitter would be wrong. */
export const physicalSlotOf = (ball: Ball) => ball.physicalSlot;
