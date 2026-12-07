import { describe, it, expect } from 'vitest';
import { MatchController } from '../../game/src/MatchController';
import { parseClientMessage, parseServerMessage, validWorld, type RoomSnapshot } from '../src';
describe('protocolo versionado e limites de entrada', () => {
  it('aceita força de apresentação limitada na mira, mantendo clientes antigos compatíveis', () => {
    const aim = {
      v: 1,
      id: 'aim',
      type: 'aim',
      roomId: 'room',
      turnId: 1,
      angle: 0,
      spin: { x: 0, y: 0 },
    };
    expect(parseClientMessage(aim)).not.toBeNull();
    for (const power of [0, 0.5, 1]) expect(parseClientMessage({ ...aim, power })).not.toBeNull();
    for (const power of [-0.1, 1.1, NaN, Infinity, '0.5'])
      expect(parseClientMessage({ ...aim, power })).toBeNull();
  });
  it('aceita somente comandos tipados, não estados físicos enviados pelo cliente', () => {
    const shot = {
      v: 1,
      id: 'cmd1',
      type: 'shoot',
      roomId: 'room',
      turnId: 1,
      angle: 0,
      power: 1,
      spin: { x: 0, y: 0 },
    };
    expect(parseClientMessage(shot)).toEqual(shot);
    for (const patch of [
      { v: 2 },
      { power: 1.01 },
      { power: 0 },
      { angle: Infinity },
      { spin: { x: 1, y: 1 } },
      { turnId: 0 },
      { balls: [] },
      { result: 'win' },
    ])
      expect(parseClientMessage({ ...shot, ...patch })).toBeNull();
  });
  it('valida a sessão, a mesa e identificadores sem coerções', () => {
    expect(
      parseClientMessage({ v: 1, id: 'h', type: 'hello', token: 'ab'.repeat(32) }),
    ).not.toBeNull();
    for (const body of [
      { type: 'hello', token: 'secret' },
      { type: 'queue', tableId: '8ft' },
      { type: 'ready', roomId: 'room', turnId: '1' },
      { type: 'call', roomId: 'room', turnId: 1, pocketId: 6 },
      { type: 'place', roomId: 'room', turnId: 1, position: { x: NaN, y: 0 } },
    ])
      expect(parseClientMessage({ v: 1, id: 'c', ...body })).toBeNull();
  });
  it('rejeita snapshots malformados antes da renderização', () => {
    const world = new MatchController().snapshot();
    expect(validWorld(world)).toBe(true);
    expect(validWorld({ ...world, balls: world.balls.slice(1) })).toBe(false);
    const bad = structuredClone(world);
    bad.balls[0]!.orientation[0] = NaN;
    expect(validWorld(bad)).toBe(false);
    expect(
      validWorld({ ...world, falling: [{ ballId: 17, pocketId: 0, from: { x: 0, y: 0 }, t: 0 }] }),
    ).toBe(false);
  });
  it('aceita estados oficiais e rejeita versão/forma incorretas', () => {
    const snapshot: RoomSnapshot = {
      roomId: 'room',
      tableId: '7ft',
      engineVersion: 'test',
      seed: '0'.repeat(64),
      revision: 1,
      turnId: 1,
      shotId: 0,
      serverTime: 0,
      deadline: 30000,
      status: 'active',
      computing: false,
      ready: [true, true],
      connected: [true, true],
      reconnectUntil: [null, null],
      names: ['A', 'B'],
      world: new MatchController().snapshot(),
      result: null,
      eventId: 0,
    };
    expect(
      parseServerMessage({ v: 1, type: 'state', self: 0, snapshot, events: [], reset: true }),
    ).not.toBeNull();
    expect(
      parseServerMessage({ v: 1, type: 'state', self: 2, snapshot, events: [], reset: true }),
    ).toBeNull();
    expect(parseServerMessage({ v: 2, type: 'welcome' })).toBeNull();
  });
});
