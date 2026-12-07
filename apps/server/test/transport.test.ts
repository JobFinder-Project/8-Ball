import { afterEach, describe, it, expect } from 'vitest';
import { WebSocket } from 'ws';
import { startServer } from '../src/server';
import { computeTimeline } from '../../../packages/game/src/timeline';
import { parseServerMessage, type ServerMessage } from '../../../packages/protocol/src';
const cleanups: (() => Promise<void>)[] = [];
let connectionSequence = 0;
afterEach(async () => {
  for (const close of cleanups.splice(0)) await close();
});
async function socket(port: number) {
  const prefix = 'socket' + ++connectionSequence + '-';
  const ws = new WebSocket(`ws://127.0.0.1:${port}/multiplayer`),
    messages: ServerMessage[] = [];
  ws.on('message', (raw) => {
    const message = parseServerMessage(JSON.parse(raw.toString()));
    if (!message) throw Error('Invalid server payload');
    messages.push(message);
  });
  ws.on('error', () => {});
  await new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', reject);
  });
  let id = 0;
  const send = (body: Record<string, unknown>) => {
    const command = { v: 1, id: prefix + ++id, ...body };
    ws.send(JSON.stringify(command));
    return command.id;
  };
  const wait = async (predicate: (m: ServerMessage) => boolean, ms = 3000) => {
    const until = performance.now() + ms;
    while (performance.now() < until) {
      const found = messages.find(predicate);
      if (found) return found;
      await new Promise((r) => setTimeout(r, 5));
    }
    throw Error('Network test timeout');
  };
  return { ws, messages, send, wait };
}
async function application() {
  const app = await startServer({
    port: 0,
    executor: { run: async (_id, input) => computeTimeline(input) },
  });
  cleanups.push(() => app.close());
  return app;
}
describe('WebSocket real e estados do servidor', () => {
  it('rejeita configurações que desativariam trabalhadores ou relógios', async () => {
    await expect(startServer({ workerCount: 0 })).rejects.toThrow('workerCount');
    await expect(startServer({ graceMs: NaN })).rejects.toThrow('graceMs');
    await expect(startServer({ port: -1 })).rejects.toThrow('port');
    await expect(startServer({ production: true, origins: ['http://localhost'] })).rejects.toThrow(
      'HTTPS',
    );
  });
  it('estabelece dois convidados, fila real, preparação, rejeição e reconexão', async () => {
    const app = await application(),
      a = await socket(app.port),
      b = await socket(app.port);
    a.send({ type: 'hello' });
    b.send({ type: 'hello' });
    const welcomeA = (await a.wait((m) => m.type === 'welcome')) as Extract<
      ServerMessage,
      { type: 'welcome' }
    >;
    await b.wait((m) => m.type === 'welcome');
    a.send({ type: 'queue', tableId: '7ft' });
    b.send({ type: 'queue', tableId: '7ft' });
    const state = (await a.wait((m) => m.type === 'state')) as Extract<
        ServerMessage,
        { type: 'state' }
      >,
      guard = { roomId: state.snapshot.roomId, turnId: state.snapshot.turnId };
    a.send({ type: 'ready', ...guard });
    b.send({ type: 'ready', ...guard });
    await a.wait((m) => m.type === 'state' && m.snapshot.status === 'active');
    const bad = b.send({ type: 'shoot', ...guard, angle: 0, power: 1, spin: { x: 0, y: 0 } });
    const ack = (await b.wait((m) => m.type === 'ack' && m.commandId === bad)) as Extract<
      ServerMessage,
      { type: 'ack' }
    >;
    expect(ack.code).toBe('NOT_YOUR_TURN');
    a.ws.terminate();
    await new Promise((r) => setTimeout(r, 50));
    const c = await socket(app.port);
    c.send({ type: 'hello', token: welcomeA.token });
    const resumed = (await c.wait((m) => m.type === 'state')) as Extract<
      ServerMessage,
      { type: 'state' }
    >;
    expect(resumed.snapshot.roomId).toBe(guard.roomId);
    expect(app.manager.rooms.size).toBe(1);
    expect(app.manager.metrics.reconnections).toBe(1);
    const resign = c.send({ type: 'resign', ...guard });
    await c.wait((m) => m.type === 'ack' && m.commandId === resign);
    expect(app.manager.rooms.get(guard.roomId)!.result).toEqual({ winner: 1, reason: 'resign' });
    c.ws.close();
    b.ws.close();
  });
  it('rejeita estado físico e limites inválidos sem executar uma tacada', async () => {
    const app = await application(),
      a = await socket(app.port);
    a.send({ type: 'hello' });
    await a.wait((m) => m.type === 'welcome');
    a.send({
      type: 'shoot',
      roomId: 'fake',
      turnId: 1,
      angle: 0,
      power: 1,
      spin: { x: 0, y: 0 },
      balls: [],
    });
    const error = (await a.wait((m) => m.type === 'error')) as Extract<
      ServerMessage,
      { type: 'error' }
    >;
    expect(error.code).toBe('INVALID_PROTOCOL');
    expect(app.manager.metrics.shots).toBe(0);
    a.ws.close();
  });
  it('não aplica resultados normais ou derrotas ao interromper o servidor', async () => {
    const app = await application(),
      a = await socket(app.port),
      b = await socket(app.port);
    a.send({ type: 'hello' });
    b.send({ type: 'hello' });
    await a.wait((m) => m.type === 'welcome');
    await b.wait((m) => m.type === 'welcome');
    a.send({ type: 'queue', tableId: '9ft' });
    b.send({ type: 'queue', tableId: '9ft' });
    const state = (await a.wait((m) => m.type === 'state')) as Extract<
      ServerMessage,
      { type: 'state' }
    >;
    a.send({ type: 'ready', roomId: state.snapshot.roomId, turnId: 1 });
    b.send({ type: 'ready', roomId: state.snapshot.roomId, turnId: 1 });
    await a.wait((m) => m.type === 'state' && m.snapshot.status === 'active');
    app.manager.shutdown();
    const ended = (await a.wait(
      (m) => m.type === 'state' && m.snapshot.status === 'ended',
    )) as Extract<ServerMessage, { type: 'state' }>;
    expect(ended.snapshot.result).toEqual({ winner: null, reason: 'server_shutdown' });
    a.ws.close();
    b.ws.close();
  });
});
