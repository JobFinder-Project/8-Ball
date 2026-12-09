import fs from 'node:fs';
import { gzipSync } from 'node:zlib';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { randomUUID } from 'node:crypto';
import { startServer } from '../../apps/server/src/server';
import { ShotPool } from '../../apps/server/src/pool';
import type { TimelineInput, ShotTimeline } from '../../packages/game/src/timeline';
import type { ServerMessage, RoomSnapshot } from '../../packages/protocol/src';
import { isBreakProfile } from '../../packages/game/src/breakProfiles';
import { canonical, hash } from '../sbp3/identity';

const [profile = 'LAB-LN-SUPPORT', count = '32', workers = '2', tableId = '7ft'] =
  process.argv.slice(2);
if (tableId !== '7ft' && tableId !== '9ft') throw Error('Unknown table');
if (!isBreakProfile(profile)) throw Error('Unknown server-selected profile');
const n = Number(count),
  size = Number(workers);
if (!Number.isInteger(n) || n < 1 || n > 32 || !Number.isInteger(size) || size < 1 || size > 4)
  throw Error('Bounded test only');
const walk = (dir: string): string[] =>
  fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((e) =>
      e.isDirectory()
        ? walk(`${dir}/${e.name}`)
        : e.name.endsWith('.ts')
          ? [`${dir}/${e.name}`]
          : [],
    );
const sources = [
  'packages/core/src',
  'packages/game/src',
  'packages/protocol/src',
  'apps/server/src',
]
  .flatMap(walk)
  .concat('scripts/break-integration/online.ts')
  .sort()
  .map((file) => ({ file, sha256: hash(fs.readFileSync(file)) }));
const fingerprint = hash(canonical(sources));
const dir = `docs/retomada-p0-03/online-${profile}-${Date.now()}-${randomUUID().slice(0, 6)}`;
fs.mkdirSync(dir, { recursive: true });
const atomic = (file: string, value: unknown) => {
  fs.writeFileSync(`${file}.pending`, gzipSync(JSON.stringify(value)));
  fs.renameSync(`${file}.pending`, file);
};
fs.writeFileSync(
  `${dir}/manifest.json`,
  JSON.stringify(
    {
      profile,
      n,
      size,
      sources,
      fingerprint,
      node: process.version,
      platform: process.platform,
      at: new Date().toISOString(),
    },
    null,
    2,
  ),
);
const pool = new ShotPool(size, new URL('../../apps/server/dist/worker.js', import.meta.url));
const jobs: {
  id: string;
  initial: TimelineInput;
  result: ShotTimeline;
  firstChunkMs: number;
  elapsedMs: number;
  bytes: number;
}[] = [];
const pending = new Set<Promise<unknown>>();
const failures: string[] = [];
const executor = {
  run(id: string, input: TimelineInput, progress?: Parameters<ShotPool['run']>[2]) {
    const began = performance.now();
    let firstChunkMs = NaN;
    const task = pool
      .run(id, input, (chunk) => {
        if (!Number.isFinite(firstChunkMs)) firstChunkMs = performance.now() - began;
        progress?.(chunk);
      })
      .then((result) => {
        const value = {
          id,
          initial: input,
          result,
          firstChunkMs,
          elapsedMs: performance.now() - began,
          bytes: JSON.stringify(result).length,
        };
        jobs.push(value);
        atomic(`${dir}/shot-${jobs.length}.json.gz`, value);
        console.log(
          JSON.stringify({
            completed: jobs.length,
            profile,
            elapsedMs: value.elapsedMs,
            computeMs: result.computeMs,
            solver: result.frames.at(-1)?.world.physicsExecution,
          }),
        );
        return result;
      });
    pending.add(task);
    void task.catch((error) => failures.push(String(error))).finally(() => pending.delete(task));
    return task;
  },
  cancel: (id: string) => pool.cancel(id),
  close: () => pool.close(),
};
const app = await startServer({ port: 0, executor, breakProfile: profile, maxRooms: 40 });
const delay = monitorEventLoopDelay({ resolution: 10 });
delay.enable();
const peers: Awaited<ReturnType<typeof connect>>[] = [];
let commands = 0;
async function waitFor<T>(fn: () => T | null | undefined | false, timeout = 45000): Promise<T> {
  const end = performance.now() + timeout;
  while (performance.now() < end) {
    const value = fn();
    if (value) return value;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw Error('Timed out waiting for local test');
}
async function connect(token?: string) {
  const socket = new WebSocket(`ws://127.0.0.1:${app.port}/multiplayer`);
  let welcome: Extract<ServerMessage, { type: 'welcome' }> | undefined;
  let room: RoomSnapshot | undefined;
  const acks = new Map<string, Extract<ServerMessage, { type: 'ack' }>>();
  socket.addEventListener('message', ({ data }) => {
    const message = JSON.parse(String(data)) as ServerMessage;
    if (message.type === 'welcome') welcome = message;
    if (message.type === 'state') room = message.snapshot;
    if (message.type === 'ack') acks.set(message.commandId, message);
  });
  await new Promise<void>((resolve, reject) => {
    socket.addEventListener('open', () => resolve(), { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  socket.send(
    JSON.stringify({ v: 1, id: `h${++commands}`, type: 'hello', ...(token ? { token } : {}) }),
  );
  await waitFor(() => welcome);
  return {
    socket,
    get welcome() {
      return welcome!;
    },
    get room() {
      return room;
    },
    async send(body: object) {
      const id = `c${++commands}`;
      socket.send(JSON.stringify({ ...body, v: 1, id }));
      const ack = await waitFor(() => acks.get(id));
      if (!ack.ok) throw Error(`Rejected local command: ${ack.code}`);
      return ack;
    },
  };
}
const rooms: {
  roomId: string;
  seed: string;
  physics: RoomSnapshot['world']['physics'];
  tableId: string;
  reconnectionPreserved: boolean;
  clientsAgree: boolean;
}[] = [];
const acknowledgements: number[] = [];
try {
  const pairs = [];
  for (let i = 0; i < n; i++) {
    const a = await connect(),
      b = await connect();
    peers.push(a, b);
    await a.send({ type: 'queue', tableId });
    await b.send({ type: 'queue', tableId });
    const before = await waitFor(() => a.room);
    await a.send({ type: 'ready', roomId: before.roomId, turnId: before.turnId });
    await b.send({ type: 'ready', roomId: before.roomId, turnId: before.turnId });
    await waitFor(() => a.room?.status === 'active');
    a.socket.close();
    const returning = await connect(a.welcome.token);
    peers.push(returning);
    const reconnected = await waitFor(() => returning.room);
    rooms.push({
      roomId: before.roomId,
      seed: before.seed,
      physics: before.world.physics,
      tableId: before.tableId,
      reconnectionPreserved:
        canonical(before.world.physics) === canonical(reconnected.world.physics),
      clientsAgree: canonical(reconnected.world.physics) === canonical(b.room!.world.physics),
    });
    pairs.push({ a: returning, b });
  }
  atomic(`${dir}/assemblies.json.gz`, rooms);
  const batchStart = performance.now();
  await Promise.all(
    pairs.map(async ({ a }) => {
      const began = performance.now();
      await a.send({
        type: 'shoot',
        roomId: a.room!.roomId,
        turnId: a.room!.turnId,
        angle: 0,
        power: 1,
        spin: { x: 0, y: 0 },
      });
      acknowledgements.push(performance.now() - began);
    }),
  );
  await waitFor(() => jobs.length + failures.length >= n, 120000);
  await Promise.allSettled([...pending]);
  const elapsedMs = performance.now() - batchStart;
  const distribution = (xs: number[]) => {
    const a = xs.filter(Number.isFinite).sort((a, b) => a - b);
    return {
      min: a[0],
      median: a[Math.floor(a.length / 2)],
      p95: a[Math.floor((a.length - 1) * 0.95)],
      max: a.at(-1),
    };
  };
  const summary = {
    dir,
    profile,
    n,
    workers: size,
    fingerprint,
    failures,
    elapsedMs,
    uniqueSeeds: new Set(rooms.map((r) => r.seed)).size,
    allReconnectionsPreserved: rooms.every((r) => r.reconnectionPreserved && r.clientsAgree),
    allExecuted: jobs.every((r) =>
      profile === 'standard'
        ? ['cluster', 'isolated'].includes(
            r.result.frames.at(-1)?.world.physicsExecution?.solver ?? '',
          )
        : r.result.frames.at(-1)?.world.physicsExecution?.solver === 'LN',
    ),
    acknowledgementsMs: distribution(acknowledgements),
    computeMs: distribution(jobs.map((r) => r.result.computeMs)),
    queueToFirstChunkMs: distribution(jobs.map((r) => r.firstChunkMs)),
    bytesPerTimeline: distribution(jobs.map((r) => r.bytes)),
    eventLoopP95Ms: delay.percentile(95) / 1e6,
    eventLoopMaxMs: delay.max / 1e6,
    memory: process.memoryUsage(),
  };
  fs.writeFileSync(`${dir}/summary.json`, JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary));
  if (
    failures.length ||
    !summary.allExecuted ||
    !summary.allReconnectionsPreserved ||
    summary.uniqueSeeds !== n
  )
    throw Error('Authoritative test failed; preserve evidence');
} finally {
  delay.disable();
  for (const peer of peers) peer.socket.close();
  await app.close();
}
