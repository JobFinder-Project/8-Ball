import type { PlayerIndex, Spin, Vec2, ShotOutcome } from '@sinuca/core';
import type { MatchSnapshot } from '../../game/src/snapshot';
import type { TableId } from '../../game/src/tables';
export const PROTOCOL_VERSION = 1 as const;
export const ENGINE_VERSION = 'core-conventional-1ms-v1';
export const SNAPSHOT_HZ = 25;
export type Guard = { roomId: string; turnId: number };
export type ClientBody =
  | { type: 'hello'; token?: string }
  | { type: 'queue'; tableId: TableId }
  | { type: 'cancel' }
  | { type: 'sync' }
  | { type: 'ping' }
  | { type: 'leave' }
  | ({ type: 'ready' } & Guard)
  | ({ type: 'resign' } & Guard)
  | ({ type: 'aim'; angle: number; spin: Spin; power?: number } & Guard)
  | ({ type: 'place'; position: Vec2 } & Guard)
  | ({ type: 'call'; pocketId: number } & Guard)
  | ({ type: 'shoot'; angle: number; power: number; spin: Spin } & Guard);
export type ClientMessage = ClientBody & { v: typeof PROTOCOL_VERSION; id: string };
export type RoomResult = {
  winner: PlayerIndex | null;
  reason:
    | 'normal'
    | 'resign'
    | 'abandonment'
    | 'cancelled'
    | 'preparation_timeout'
    | 'server_shutdown'
    | 'simulation_error'
    | 'server_limit';
};
export interface RoomEvent {
  id: number;
  time: number;
  kind: 'cue' | 'ball' | 'cushion' | 'pocket' | 'drop' | 'collection' | 'turn' | 'result';
  value?: number;
  outcome?: ShotOutcome;
}
export interface RoomSnapshot {
  roomId: string;
  tableId: TableId;
  engineVersion: string;
  seed: string;
  revision: number;
  turnId: number;
  shotId: number;
  serverTime: number;
  deadline: number | null;
  status: 'preparing' | 'active' | 'ended';
  computing: boolean;
  ready: [boolean, boolean];
  connected: [boolean, boolean];
  reconnectUntil: [number | null, number | null];
  names: [string, string];
  world: MatchSnapshot;
  result: RoomResult | null;
  eventId: number;
}
export type ServerMessage =
  | {
      v: 1;
      type: 'welcome';
      sessionId: string;
      token: string;
      instanceId: string;
      serverTime: number;
    }
  | { v: 1; type: 'status'; state: 'idle' | 'queued'; tableId?: TableId; queuedAt?: number }
  | {
      v: 1;
      type: 'state';
      self: PlayerIndex;
      snapshot: RoomSnapshot;
      events: RoomEvent[];
      reset: boolean;
    }
  | {
      v: 1;
      type: 'ack';
      commandId: string;
      ok: boolean;
      code?: string;
      roomId?: string;
      turnId?: number;
    }
  | { v: 1; type: 'error'; code: string }
  | { v: 1; type: 'replaced' }
  | { v: 1; type: 'pong'; serverTime: number };

export const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const id = (v: unknown): v is string => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(v);
const integer = (v: unknown, min: number, max: number): v is number =>
  finite(v) && Number.isInteger(v) && v >= min && v <= max;
const exact = (v: Record<string, unknown>, keys: string[]) =>
  Object.keys(v).every((k) => keys.includes(k));
const spin = (v: unknown): v is Spin =>
  record(v) &&
  exact(v, ['x', 'y']) &&
  finite(v.x) &&
  finite(v.y) &&
  Math.hypot(v.x, v.y) <= 1 + 1e-9;
const point = (v: unknown): v is Vec2 =>
  record(v) &&
  exact(v, ['x', 'y']) &&
  finite(v.x) &&
  finite(v.y) &&
  Math.abs(v.x) <= 10000 &&
  Math.abs(v.y) <= 10000;
export function parseClientMessage(value: unknown): ClientMessage | null {
  if (!record(value) || value.v !== 1 || !id(value.id) || typeof value.type !== 'string')
    return null;
  const common = ['v', 'id', 'type'];
  let keys = common,
    valid = false;
  switch (value.type) {
    case 'hello':
      keys = [...common, 'token'];
      valid =
        value.token === undefined ||
        (typeof value.token === 'string' && /^[0-9a-f]{64}$/.test(value.token));
      break;
    case 'queue':
      keys = [...common, 'tableId'];
      valid = value.tableId === '7ft' || value.tableId === '9ft';
      break;
    case 'cancel':
    case 'sync':
    case 'ping':
    case 'leave':
      valid = true;
      break;
    case 'ready':
    case 'resign':
    case 'aim':
    case 'place':
    case 'call':
    case 'shoot': {
      keys = [...common, 'roomId', 'turnId'];
      valid = id(value.roomId) && integer(value.turnId, 1, 1e9);
      if (value.type === 'aim' || value.type === 'shoot') {
        keys.push('angle', 'spin');
        valid =
          valid &&
          finite(value.angle) &&
          Math.abs(value.angle) <= Math.PI * 100 &&
          spin(value.spin);
      }
      if (value.type === 'shoot') {
        keys.push('power');
        valid = valid && finite(value.power) && value.power >= 0.03 && value.power <= 1;
      }
      if (value.type === 'aim') {
        keys.push('power');
        valid =
          valid &&
          (value.power === undefined ||
            (finite(value.power) && value.power >= 0 && value.power <= 1));
      }
      if (value.type === 'place') {
        keys.push('position');
        valid = valid && point(value.position);
      }
      if (value.type === 'call') {
        keys.push('pocketId');
        valid = valid && integer(value.pocketId, 0, 5);
      }
      break;
    }
  }
  return valid && exact(value, keys) ? (value as unknown as ClientMessage) : null;
}

/** Validate the rendering-critical graph, not just a TypeScript cast of network data. */
export function validWorld(value: unknown): value is MatchSnapshot {
  if (!record(value) || !(value.lastOutcome === null || validOutcome(value.lastOutcome)))
    return false;
  if (
    !record(value) ||
    !Array.isArray(value.rackOrientations) ||
    value.rackOrientations.length !== 16 ||
    !value.rackOrientations.every((o) => Array.isArray(o) && o.length === 9 && o.every(finite))
  )
    return false;
  if (
    !record(value) ||
    !Array.isArray(value.balls) ||
    value.balls.length !== 16 ||
    !record(value.match) ||
    !record(value.spin) ||
    !record(value.collection)
  )
    return false;
  if (
    !['aiming', 'rolling', 'over'].includes(String(value.phase)) ||
    ![value.aim, value.power, value.clock, value.spin.x, value.spin.y].every(finite)
  )
    return false;
  const m = value.match;
  if (
    !integer(m.turn, 0, 1) ||
    !(m.winner === null || integer(m.winner, 0, 1)) ||
    !Array.isArray(m.groups) ||
    m.groups.length !== 2 ||
    !m.groups.every((g) => g === null || g === 'solids' || g === 'stripes')
  )
    return false;
  if (
    !['ballInHand', 'ballInHandKitchenOnly', 'isBreak'].every((k) => typeof m[k] === 'boolean') ||
    !(m.calledPocket === null || integer(m.calledPocket, 0, 5))
  )
    return false;
  if (
    !value.balls.every(
      (b, i) =>
        record(b) &&
        b.id === i &&
        typeof b.active === 'boolean' &&
        [b.x, b.y, b.vx, b.vy, b.ux, b.uy, b.side].every(finite) &&
        Array.isArray(b.orientation) &&
        b.orientation.length === 9 &&
        b.orientation.every(finite),
    )
  )
    return false;
  if (
    !Array.isArray(value.falling) ||
    value.falling.length > 16 ||
    !value.falling.every(
      (f) =>
        record(f) &&
        integer(f.ballId, 0, 15) &&
        integer(f.pocketId, 0, 5) &&
        point(f.from) &&
        finite(f.t) &&
        f.t >= 0 &&
        f.t <= 1,
    )
  )
    return false;
  const c = value.collection;
  if (
    !finite(c.time) ||
    !integer(c.sequence, 0, 1e9) ||
    !Array.isArray(c.captures) ||
    c.captures.length > 3000 ||
    !Array.isArray(c.collected) ||
    c.collected.length > 15
  )
    return false;
  const capture = (x: unknown) =>
    record(x) &&
    integer(x.sequence, 1, 1e9) &&
    integer(x.ballId, 0, 15) &&
    integer(x.pocketId, 0, 5) &&
    finite(x.capturedAt) &&
    typeof x.returned === 'boolean';
  if (
    !c.captures.every(capture) ||
    !c.collected.every(
      (x) =>
        capture(x) &&
        record(x) &&
        finite(x.travelStart) &&
        finite(x.arrival) &&
        typeof x.settled === 'boolean',
    )
  )
    return false;
  return (
    (value.winnerText === null || typeof value.winnerText === 'string') &&
    (value.toast === null ||
      (record(value.toast) &&
        integer(value.toast.id, 0, 1e9) &&
        typeof value.toast.text === 'string' &&
        ['info', 'success', 'foul'].includes(String(value.toast.tone))))
  );
}
function validOutcome(value: unknown): value is ShotOutcome {
  if (
    !record(value) ||
    !integer(value.shooter, 0, 1) ||
    !['continuesTurn', 'respotEight', 'returnCueBall'].every((k) => typeof value[k] === 'boolean')
  )
    return false;
  if (!(
    value.foul === null ||
    [
      'scratch',
      'no-contact',
      'wrong-first-contact',
      'eight-first-on-open-table',
      'no-cushion-after-contact',
      'weak-break',
      'shot-clock',
    ].includes(String(value.foul))
  ))
    return false;
  if (!(
    value.groupAssigned === null ||
    (record(value.groupAssigned) &&
      integer(value.groupAssigned.player, 0, 1) &&
      ['solids', 'stripes'].includes(String(value.groupAssigned.group)))
  ))
    return false;
  return (
    value.gameOver === null ||
    (record(value.gameOver) &&
      integer(value.gameOver.winner, 0, 1) &&
      [
        'eight-pocketed-legally',
        'eight-pocketed-early',
        'eight-pocketed-with-foul',
        'eight-pocketed-wrong-pocket',
      ].includes(String(value.gameOver.reason)))
  );
}
export function parseServerMessage(value: unknown): ServerMessage | null {
  if (!record(value) || value.v !== 1) return null;
  switch (value.type) {
    case 'welcome':
      return id(value.sessionId) &&
        id(value.instanceId) &&
        typeof value.token === 'string' &&
        /^[0-9a-f]{64}$/.test(value.token) &&
        finite(value.serverTime)
        ? (value as unknown as ServerMessage)
        : null;
    case 'status':
      return ['idle', 'queued'].includes(String(value.state)) &&
        (value.tableId === undefined || value.tableId === '7ft' || value.tableId === '9ft') &&
        (value.queuedAt === undefined || finite(value.queuedAt))
        ? (value as unknown as ServerMessage)
        : null;
    case 'ack':
      return id(value.commandId) &&
        typeof value.ok === 'boolean' &&
        (value.code === undefined || typeof value.code === 'string')
        ? (value as unknown as ServerMessage)
        : null;
    case 'error':
      return typeof value.code === 'string' ? (value as unknown as ServerMessage) : null;
    case 'replaced':
      return value as unknown as ServerMessage;
    case 'pong':
      return finite(value.serverTime) ? (value as unknown as ServerMessage) : null;
    case 'state': {
      const s = value.snapshot;
      if (
        !record(s) ||
        !integer(value.self, 0, 1) ||
        typeof value.reset !== 'boolean' ||
        !id(s.roomId) ||
        !['7ft', '9ft'].includes(String(s.tableId)) ||
        typeof s.engineVersion !== 'string' ||
        typeof s.seed !== 'string' ||
        !integer(s.revision, 0, 1e12) ||
        !integer(s.turnId, 1, 1e9) ||
        !integer(s.shotId, 0, 1e9) ||
        !finite(s.serverTime) ||
        !(s.deadline === null || finite(s.deadline)) ||
        !['preparing', 'active', 'ended'].includes(String(s.status)) ||
        typeof s.computing !== 'boolean' ||
        !validWorld(s.world)
      )
        return null;
      if (
        ![s.ready, s.connected].every(
          (a) => Array.isArray(a) && a.length === 2 && a.every((v) => typeof v === 'boolean'),
        ) ||
        !Array.isArray(s.reconnectUntil) ||
        s.reconnectUntil.length !== 2 ||
        !s.reconnectUntil.every((t) => t === null || finite(t)) ||
        !Array.isArray(s.names) ||
        s.names.length !== 2 ||
        !s.names.every((n) => typeof n === 'string' && n.length <= 80) ||
        !integer(s.eventId, 0, 1e12)
      )
        return null;
      if (!(
        s.result === null ||
        (record(s.result) &&
          (s.result.winner === null || integer(s.result.winner, 0, 1)) &&
          [
            'normal',
            'resign',
            'abandonment',
            'cancelled',
            'preparation_timeout',
            'server_shutdown',
            'simulation_error',
            'server_limit',
          ].includes(String(s.result.reason)))
      ))
        return null;
      if (
        !Array.isArray(value.events) ||
        value.events.length > 4096 ||
        !value.events.every(
          (e) =>
            record(e) &&
            integer(e.id, 1, 1e12) &&
            finite(e.time) &&
            ['cue', 'ball', 'cushion', 'pocket', 'drop', 'collection', 'turn', 'result'].includes(
              String(e.kind),
            ) &&
            (e.value === undefined || finite(e.value)) &&
            (e.outcome === undefined || validOutcome(e.outcome)),
        )
      )
        return null;
      return value as unknown as ServerMessage;
    }
  }
  return null;
}
