import { Worker } from 'node:worker_threads';
import type {
  TimelineInput,
  ShotTimeline,
  TimelineChunk,
} from '../../../packages/game/src/timeline';
export interface ShotExecutor {
  run(
    id: string,
    input: TimelineInput,
    progress?: (chunk: TimelineChunk) => void,
  ): Promise<ShotTimeline>;
  cancel?(id: string): void;
  close?(): Promise<void>;
}
type Task = {
  id: string;
  input: TimelineInput;
  resolve: (v: ShotTimeline) => void;
  reject: (error: Error) => void;
  progress?: (chunk: TimelineChunk) => void;
};
type Slot = {
  worker: Worker;
  task: Task | null;
  timer: ReturnType<typeof setTimeout> | null;
  dead: boolean;
};
/** Bounded pool. Slow shots never run on the socket/matchmaking event loop. */
export class ShotPool implements ShotExecutor {
  private queue: Task[] = [];
  private slots: Slot[] = [];
  private closed = false;
  constructor(
    readonly size = 4,
    private readonly filename = new URL('./worker.js', import.meta.url),
    private readonly maxQueued = 100,
  ) {
    for (let i = 0; i < size; i++) this.spawn();
  }
  get pending() {
    return this.queue.length;
  }
  get active() {
    return this.slots.filter((s) => s.task).length;
  }
  private spawn() {
    if (this.closed) return;
    const slot: Slot = { worker: new Worker(this.filename), task: null, timer: null, dead: false };
    this.slots.push(slot);
    slot.worker.on(
      'message',
      (message: { id: string; result?: ShotTimeline; chunk?: TimelineChunk; error?: string }) => {
        const task = slot.task;
        if (!task || task.id !== message.id) return;
        if (message.chunk) {
          task.progress?.(message.chunk);
          return;
        }
        if (slot.timer) clearTimeout(slot.timer);
        slot.timer = null;
        slot.task = null;
        if (message.error || !message.result)
          task.reject(Error(message.error ?? 'Empty worker result'));
        else task.resolve(message.result);
        this.dispatch();
      },
    );
    const failed = (error: Error) => {
      slot.dead = true;
      if (slot.timer) clearTimeout(slot.timer);
      slot.task?.reject(error);
      slot.task = null;
    };
    slot.worker.on('error', failed);
    slot.worker.on('exit', () => {
      failed(Error('Worker exited'));
      this.slots = this.slots.filter((s) => s !== slot);
      if (!this.closed) {
        this.spawn();
        this.dispatch();
      }
    });
  }
  run(
    id: string,
    input: TimelineInput,
    progress?: (chunk: TimelineChunk) => void,
  ): Promise<ShotTimeline> {
    if (this.closed || this.queue.length >= this.maxQueued)
      return Promise.reject(Error('Simulation capacity reached'));
    return new Promise((resolve, reject) => {
      this.queue.push({ id, input: structuredClone(input), resolve, reject, progress });
      this.dispatch();
    });
  }
  private dispatch() {
    for (const slot of this.slots) {
      if (slot.dead || slot.task || !this.queue.length) continue;
      slot.task = this.queue.shift()!;
      slot.timer = setTimeout(() => {
        slot.task?.reject(Error('Worker time budget exceeded'));
        slot.dead = true;
        void slot.worker.terminate();
      }, 15000);
      slot.worker.postMessage({ id: slot.task.id, input: slot.task.input });
    }
  }
  cancel(id: string): void {
    const task = this.queue.find((t) => t.id === id);
    this.queue = this.queue.filter((t) => t.id !== id);
    task?.reject(Error('Cancelled before simulation'));
  }
  async close(): Promise<void> {
    this.closed = true;
    for (const t of this.queue) t.reject(Error('Server stopped'));
    this.queue = [];
    for (const s of this.slots) {
      if (s.timer) clearTimeout(s.timer);
      s.task?.reject(Error('Server stopped'));
    }
    await Promise.all(this.slots.map((s) => s.worker.terminate()));
    this.slots = [];
  }
}
