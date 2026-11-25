import { COLLECTION_SETTLE_DURATION, type PocketCollection } from '../game/PocketCollection';

export interface CollectionPose {
  ballId: number;
  x: number;
  y: number;
  radius: number;
  roll: number;
}

/** Posições independentes de WebGL, com capacidade para todas as 15 coloridas. */
export function collectionLayout(
  collection: PocketCollection,
  width: number,
  height: number,
  horizontal: boolean,
  reducedMotion: boolean,
): CollectionPose[] {
  const length = horizontal ? width : height;
  const breadth = horizontal ? height : width;
  const padding = Math.min(5, length / 4, breadth / 8);
  const cell = Math.max(0.01, Math.min(breadth - padding * 2, (length - padding * 2) / 15));
  const radius = cell * 0.46;
  const poses: CollectionPose[] = [];
  let previous = -Infinity;
  for (const [slot, entry] of collection.balls.entries()) {
    const time = collection.time;
    if (time < (reducedMotion ? entry.arrival : entry.travelStart)) continue;
    const progress = Math.max(
      0,
      Math.min(1, (time - entry.travelStart) / (entry.arrival - entry.travelStart)),
    );
    const ease = 1 - (1 - progress) ** 3;
    const target = padding + cell * (slot + 0.5);
    const start = length + radius;
    const settling = Math.max(0, (time - entry.arrival) / COLLECTION_SETTLE_DURATION);
    const bounce =
      !reducedMotion && entry.settled && settling < 1
        ? Math.sin(settling * Math.PI) * radius * 0.12
        : 0;
    // Capturas simultâneas formam fila na entrada, sem uma bola atravessar a outra.
    const along = Math.max(
      previous + cell,
      reducedMotion ? target : start + (target - start) * ease + bounce,
    );
    previous = along;
    poses.push({
      ballId: entry.ballId,
      x: horizontal ? along : width / 2,
      y: horizontal ? height / 2 : along,
      radius,
      roll: reducedMotion ? 0 : (1 - progress) * Math.PI * 6,
    });
  }
  return poses;
}
