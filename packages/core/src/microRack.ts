import { createPerfectRack } from './perfectRack';
import type { TableGeometry } from './table/types';
import { breakNormal } from './physics/breakRandom';

/** Monotone expansion of x/y lattice coordinates. Every distance is nondecreasing.
 * Real and rendered positions coincide; apex and global orientation stay fixed.
 * Neighbor gaps are bounded by gapMax, not independent pair constraints.
 */
export function createMicroRack(
  table: TableGeometry,
  random: () => number,
  seed: string,
  gapMax: number,
) {
  if (!(gapMax >= 0 && gapMax <= 0.1)) throw Error('Invalid physical microgap');
  const balls = createPerfectRack(table, random);
  const objects = balls.filter((b) => b.id !== 0).sort((a, b) => a.x - b.x || a.y - b.y);
  const xExtra = [0];
  for (let row = 1; row <= 4; row++)
    xExtra.push(xExtra[row - 1]! + (gapMax * (breakNormal(seed, 'gap-x', 0, row) + 3)) / 12);
  const yExtra = new Map<number, number>([[0, 0]]);
  for (const sign of [-1, 1])
    for (let j = 1; j <= 4; j++) {
      const extra = (gapMax * (breakNormal(seed, 'gap-y', 0, sign < 0 ? j : j + 4) + 3)) / 24;
      yExtra.set(sign * j, yExtra.get(sign * (j - 1))! + sign * extra);
    }
  let slot = 0;
  for (let row = 0; row <= 4; row++)
    for (let col = 0; col <= row; col++) {
      const ball = objects[slot++]!;
      ball.x += xExtra[row]!;
      ball.y += yExtra.get(2 * col - row)!;
    }
  return balls;
}
