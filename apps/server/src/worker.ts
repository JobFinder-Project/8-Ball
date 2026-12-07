import { parentPort } from 'node:worker_threads';
import { computeTimeline, type TimelineInput } from '../../../packages/game/src/timeline';
parentPort!.on('message', ({ id, input }: { id: string; input: TimelineInput }) => {
  try {
    const result = computeTimeline(input, (chunk) => parentPort!.postMessage({ id, chunk }));
    parentPort!.postMessage({ id, result });
  } catch (error) {
    parentPort!.postMessage({ id, error: String(error) });
  }
});
