import { afterEach, describe, expect, it, vi } from 'vitest';
import { OnlineClient } from '../../web/src/network/OnlineClient';
import { startServer } from '../src/server';
import { computeTimeline } from '../../../packages/game/src/timeline';
import { WebSocketServer } from 'ws';

const clients: OnlineClient[] = [];
const peers: WebSocketServer[] = [];
let app: Awaited<ReturnType<typeof startServer>> | undefined;
afterEach(async () => {
  for (const client of clients.splice(0)) client.stop();
  await app?.close();
  for (const peer of peers.splice(0)) {
    for (const socket of peer.clients) socket.terminate();
    await new Promise<void>((resolve) => peer.close(() => resolve()));
  }
  app = undefined;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function guestStorage(values: [string, string][] = []) {
  const valuesByKey = new Map(values);
  return {
    values: valuesByKey,
    getItem: (key: string) => valuesByKey.get(key) ?? null,
    setItem: (key: string, value: string) => {
      valuesByKey.set(key, value);
    },
    removeItem: (key: string) => {
      valuesByKey.delete(key);
    },
  };
}

describe('sessão de convidado expirada', () => {
  it('descarta a busca anterior ao limpar a sessão, sem reenfileirar comandos antigos', async () => {
    vi.stubGlobal('location', { protocol: 'http:' });
    app = await startServer({
      port: 0,
      executor: { run: async (_id, input) => computeTimeline(input) },
    });
    const storage = guestStorage([['sinuca.guest.v1', 'ab'.repeat(32)]]);
    const a = new OnlineClient(`ws://127.0.0.1:${app.port}/multiplayer`, storage);
    clients.push(a);
    a.connect('9ft');
    await vi.waitFor(() => expect(a.getView().queue).toBe('9ft'), { timeout: 4000 });
    const oldSession = a.sessionId;
    a.clearSession();
    expect(storage.getItem('sinuca.active.v1')).toBeNull();
    a.connect();
    await vi.waitFor(() => expect(a.getView().connection).toBe('online'), { timeout: 4000 });
    expect(a.sessionId).not.toBe(oldSession);
    expect(a.getView().queue).toBeNull();
    const b = new OnlineClient(a.url, guestStorage());
    clients.push(b);
    b.connect('9ft');
    await vi.waitFor(() => expect(b.getView().queue).toBe('9ft'), { timeout: 4000 });
    expect(app.manager.metrics.matched).toBe(0);
    expect(a.getView().room).toBeNull();
  });
  it.each(['7ft', '9ft'] as const)(
    'renova a credencial inválida ao retomar uma busca na mesa %s e inicia sem intervenção',
    async (tableId) => {
      vi.stubGlobal('location', { protocol: 'http:' });
      vi.stubGlobal('document', { visibilityState: 'visible' });
      app = await startServer({
        port: 0,
        executor: { run: async (_id, input) => computeTimeline(input) },
      });
      const oldToken = 'ab'.repeat(32);
      const storage = guestStorage([
        ['sinuca.guest.v1', oldToken],
        ['sinuca.active.v1', JSON.stringify({ searching: true, tableId })],
      ]);
      const a = new OnlineClient(`ws://127.0.0.1:${app.port}/multiplayer`, storage);
      clients.push(a);
      a.resume();
      await vi.waitFor(() => expect(a.getView().queue).toBe(tableId), { timeout: 4000 });
      expect(a.getView().connection).toBe('online');
      expect(a.getView().error).toBeNull();
      expect(storage.getItem('sinuca.guest.v1')).not.toBe(oldToken);
      expect(app.metrics.acceptedConnections).toBe(2); // expired hello + fresh guest
      expect(app.manager.sessions.size).toBe(1);
      const b = new OnlineClient(a.url, guestStorage());
      clients.push(b);
      b.connect(tableId);
      await vi.waitFor(() => expect(a.getView().room?.status).toBe('active'), { timeout: 4000 });
      expect(a.getView().room!.tableId).toBe(tableId);
      expect(app.manager.metrics.matched).toBe(1);
      expect(a.getView().error).toBeNull();
      expect(JSON.parse(storage.getItem('sinuca.active.v1')!).searching).toBe(false);
    },
  );

  it('não substitui uma partida ativa por uma nova busca quando a sessão é perdida', async () => {
    vi.stubGlobal('location', { protocol: 'http:' });
    vi.stubGlobal('document', { visibilityState: 'visible' });
    app = await startServer({
      port: 0,
      executor: { run: async (_id, input) => computeTimeline(input) },
    });
    for (let i = 0; i < 2; i++) {
      const client = new OnlineClient(`ws://127.0.0.1:${app.port}/multiplayer`, guestStorage());
      clients.push(client);
      client.connect('7ft');
    }
    await vi.waitFor(
      () => expect(clients.every((c) => c.getView().room?.status === 'active')).toBe(true),
      { timeout: 4000 },
    );
    const a = clients[0]!;
    const roomId = a.getView().room!.roomId;
    a.stop();
    // Reproduce the server rejecting an old credential, without expiring a
    // reconnect grace period or inventing a game outcome in the client.
    app.manager.sessions.delete(a.sessionId!);
    a.connect();
    await vi.waitFor(() => expect(a.getView().connection).toBe('error'), { timeout: 4000 });
    expect(a.getView().room!.roomId).toBe(roomId);
    expect(a.getView().error).toContain('A partida anterior');
    expect(a.game!.canAct).toBe(false);
    expect(app.manager.metrics.matched).toBe(1);
    expect(app.manager.sessions.size).toBe(1); // no replacement guest was created
    expect(app.manager.rooms.get(roomId)!.result).toBeNull();
  });

  it('não inicia busca automaticamente ao tentar recuperar uma partida salva que desapareceu', async () => {
    vi.stubGlobal('location', { protocol: 'http:' });
    app = await startServer({
      port: 0,
      executor: { run: async (_id, input) => computeTimeline(input) },
    });
    const storage = guestStorage([
      ['sinuca.guest.v1', 'ab'.repeat(32)],
      ['sinuca.active.v1', JSON.stringify({ searching: false, tableId: '7ft' })],
    ]);
    const a = new OnlineClient(`ws://127.0.0.1:${app.port}/multiplayer`, storage);
    clients.push(a);
    a.resume();
    await vi.waitFor(() => expect(a.getView().connection).toBe('error'), { timeout: 4000 });
    expect(a.getView().error).toContain('A partida anterior');
    expect(app.metrics.acceptedConnections).toBe(1);
    expect(app.manager.sessions.size).toBe(0);
    expect(app.manager.rooms.size).toBe(0);
  });

  it('limita a renovação a uma vez e não repete credenciais ou comandos antigos na nova conexão', async () => {
    vi.stubGlobal('location', { protocol: 'http:' });
    const peer = new WebSocketServer({ port: 0, host: '127.0.0.1' });
    peers.push(peer);
    await new Promise<void>((resolve) => peer.once('listening', resolve));
    const address = peer.address();
    if (!address || typeof address === 'string') throw Error('Missing test port');
    const commands: Record<string, unknown>[] = [];
    peer.on('connection', (socket) =>
      socket.on('message', (raw) => {
        commands.push(JSON.parse(raw.toString()));
        socket.send(JSON.stringify({ v: 1, type: 'error', code: 'SESSION_EXPIRED' }));
        socket.close(4003, 'Session expired');
      }),
    );
    const a = new OnlineClient(
      `ws://127.0.0.1:${address.port}/multiplayer`,
      guestStorage([['sinuca.guest.v1', 'ab'.repeat(32)]]),
    );
    clients.push(a);
    a.connect('7ft');
    await vi.waitFor(() => expect(a.getView().connection).toBe('error'), { timeout: 4000 });
    expect(a.getView().error).toContain('Não foi possível renovar');
    expect(commands).toHaveLength(2);
    expect(commands.map((c) => c.type)).toEqual(['hello', 'hello']);
    expect(commands[0]!.token).toBe('ab'.repeat(32));
    expect(commands[1]).not.toHaveProperty('token');
    a.sync();
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(commands).toHaveLength(2);
  });
});

describe('dois clientes reais no fluxo automático', () => {
  it.each(['fire', 'request'] as const)(
    'recupera a troca de vez silenciosamente, sem repetir o comando rejeitado (%s)',
    async (mode) => {
      vi.stubGlobal('location', { protocol: 'http:' });
      vi.stubGlobal('document', { visibilityState: 'visible' });
      let now = 0;
      app = await startServer({
        port: 0,
        now: () => now,
        executor: { run: async (_id, input) => computeTimeline(input) },
      });
      for (let i = 0; i < 2; i++) {
        const client = new OnlineClient(`ws://127.0.0.1:${app.port}/multiplayer`, guestStorage());
        clients.push(client);
        client.connect('7ft');
      }
      await vi.waitFor(
        () => expect(clients.every((c) => c.getView().room?.status === 'active')).toBe(true),
        { timeout: 4000 },
      );
      const a = clients[0]!;
      const before = a.getView().room!;
      const errors: string[] = [];
      a.subscribe(() => {
        if (a.getView().error) errors.push(a.getView().error!);
      });
      const fire = vi.spyOn(a, 'fire');
      const sync = vi.spyOn(app.manager, 'sync');
      // The clock turns while an input with the old guard is already in flight.
      now = 31000;
      const guard = { roomId: before.roomId, turnId: before.turnId };
      if (mode === 'fire') a.fire({ type: 'aim', ...guard, angle: 1.1, spin: { x: 0, y: 0 } });
      else
        await expect(a.request({ type: 'resign', ...guard })).rejects.toMatchObject({
          code: 'STALE_TURN',
        });
      await vi.waitFor(
        () =>
          expect(
            sync.mock.calls.some(([session, reset]) => session.id === a.sessionId && reset),
          ).toBe(true),
        { timeout: 4000 },
      );
      await vi.waitFor(() => expect(a.getView().room!.turnId).toBe(before.turnId + 1), {
        timeout: 4000,
      });
      expect(errors).toEqual([]); // not even a transient sticky banner
      expect(fire.mock.calls.filter(([body]) => body.type === 'sync')).toHaveLength(1);
      expect(a.getView().error).toBeNull();
      expect(a.game!.official!.turnId).toBe(before.turnId + 1);
      const room = app.manager.rooms.get(before.roomId)!;
      expect(room.status).toBe('active');
      expect(room.result).toBeNull(); // a stale resignation did not become a success
      expect(app.manager.metrics.shots).toBe(0);
      expect(
        room.commandLog.filter((c) => c.command.type === (mode === 'fire' ? 'aim' : 'resign')),
      ).toHaveLength(1);
      if (mode === 'request') {
        await vi.waitFor(() =>
          expect(clients.every((c) => c.getView().room!.turnId === room.turnId)).toBe(true),
        );
        const inactive = clients.find((c) => c.getView().self !== room.game.match.turn)!;
        inactive.fire({
          type: 'aim',
          roomId: room.id,
          turnId: room.turnId,
          angle: 1.1,
          spin: { x: 0, y: 0 },
        });
        await vi.waitFor(() => expect(inactive.getView().error).toBe('Aguarde sua vez.'), {
          timeout: 4000,
        });
        inactive.dismissError();
        expect(inactive.getView().error).toBeNull();
      }
    },
  );
  it('entra sem botão pronto, mantém mira remota e recupera a mesma partida após reconectar', async () => {
    vi.stubGlobal('location', { protocol: 'http:' });
    vi.stubGlobal('document', { visibilityState: 'visible' });
    app = await startServer({
      port: 0,
      executor: { run: async (_id, input) => computeTimeline(input) },
    });
    for (let i = 0; i < 2; i++) {
      const map = new Map<string, string>();
      const client = new OnlineClient(`ws://127.0.0.1:${app.port}/multiplayer`, {
        getItem: (k) => map.get(k) ?? null,
        setItem: (k, v) => {
          map.set(k, v);
        },
        removeItem: (k) => {
          map.delete(k);
        },
      });
      clients.push(client);
      client.connect('7ft');
    }
    await vi.waitFor(
      () => expect(clients.every((c) => c.getView().room?.status === 'active')).toBe(true),
      { timeout: 4000 },
    );
    const [a, b] = (clients[0]!.game!.canAct ? clients : [...clients].reverse()) as [
      OnlineClient,
      OnlineClient,
    ];
    const roomId = a.getView().room!.roomId;
    expect(b.getView().room!.roomId).toBe(roomId);
    const room = app.manager.rooms.get(roomId)!;
    expect(room.commandLog.filter((c) => c.command.type === 'ready')).toHaveLength(2);
    a.game!.setAim(0.5);
    a.game!.setPower(0.8);
    a.game!.setSpin({ x: 0.3, y: 0 });
    await vi.waitFor(() => expect(b.game!.aim).toBeCloseTo(0.5));
    await vi.waitFor(() => expect(b.game!.power).toBeCloseTo(0.8));
    expect(b.game!.canAct).toBe(false);
    expect(b.game!.showAim).toBe(true);
    const health = await (await fetch(`http://127.0.0.1:${app.port}/healthz`)).json();
    expect(health).toMatchObject({ connections: 2, activeRooms: 1 });
    a.stop();
    await vi.waitFor(() => expect(room.disconnectedAt[a.getView().self!]).not.toBeNull());
    a.connect();
    await vi.waitFor(() => expect(app!.manager.metrics.reconnections).toBe(1));
    expect(a.getView().room!.roomId).toBe(roomId);
    expect(room.commandLog.filter((c) => c.command.type === 'ready')).toHaveLength(2);
  });
});
