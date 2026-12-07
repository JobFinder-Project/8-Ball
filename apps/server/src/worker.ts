import { parentPort } from 'node:worker_threads';
import { computeTimeline, type TimelineInput } from '../../../packages/game/src/timeline';
parentPort!.on('message', ({ id, input }: { id: string; input: TimelineInput }) => {
  try {
    parentPort!.postMessage({ id, result: computeTimeline(input) });
  } catch (error) {
    parentPort!.postMessage({ id, error: String(error) });
  }
});
