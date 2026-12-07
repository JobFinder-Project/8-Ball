import { afterEach, describe, expect, it, vi } from 'vitest';
import { OnlineClient } from '../../web/src/network/OnlineClient';
import { startServer } from '../src/server';
import { computeTimeline } from '../../../packages/game/src/timeline';

const clients: OnlineClient[] = [];
let app: Awaited<ReturnType<typeof startServer>> | undefined;
afterEach(async () => {
  for (const client of clients.splice(0)) client.stop();
  await app?.close();
  app = undefined;
  vi.unstubAllGlobals();
});

describe('dois clientes reais no fluxo automático', () => {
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
