import { describe, expect, it } from 'vitest';
import { RoomManager, type Connection } from '../src/manager';
import {
  parseClientMessage,
  type ClientBody,
  type ServerMessage,
} from '../../../packages/protocol/src';
import { computeTimeline } from '../../../packages/game/src/timeline';

describe('perfil físico autoritativo da sala', () => {
  it('32 salas recebem seeds próprias, preservadas na reconexão; URL/comandos não escolhem física', () => {
    const options = { breakProfile: 'LAB-LN-SUPPORT' as const };
    const manager = new RoomManager({ run: async (_id, input) => computeTimeline(input) }, options);
    let id = 0;
    const guest = (token?: string) => {
      const messages: ServerMessage[] = [];
      const connection: Connection = {
        id: String(++id),
        eventCursor: 0,
        send: (message) => {
          messages.push(message);
          return true;
        },
        close: () => {},
      };
      const session = manager.hello(connection, token)!;
      const send = (body: ClientBody) =>
        manager.handle(session.id, connection, { v: 1, id: String(++id), ...body });
      return { session, connection, messages, send };
    };
    const seeds = new Set<string>();
    for (let i = 0; i < 32; i++) {
      const a = guest(),
        b = guest();
      const tableId = i % 2 ? '9ft' : '7ft';
      a.send({ type: 'queue', tableId });
      b.send({ type: 'queue', tableId });
      const room = manager.rooms.get(a.session.roomId!)!;
      const before = manager.snapshot(room).world.physics;
      expect(before!.profile).toBe('LAB-LN-SUPPORT');
      seeds.add(before!.seed);
      expect(before!.seed).toBe(room.seed);
      const welcome = a.messages.find((m) => m.type === 'welcome')! as Extract<
        ServerMessage,
        { type: 'welcome' }
      >;
      manager.disconnect(a.session.id, a.connection);
      const returning = guest(welcome.token);
      expect(returning.session.roomId).toBe(room.id);
      expect(manager.snapshot(room).world.physics).toEqual(before);
      room.game.balls[1]!.x += 1;
      expect(
        [...manager.rooms.values()]
          .filter((r) => r.id !== room.id)
          .every((r) => r.seed !== room.seed),
      ).toBe(true);
    }
    expect(seeds.size).toBe(32);
    expect(
      parseClientMessage({
        v: 1,
        id: 'x',
        type: 'queue',
        tableId: '7ft',
        breakProfile: 'standard',
      }),
    ).toBeNull();
    expect(manager.rooms.size).toBe(32);
    manager.shutdown();
  });
});
