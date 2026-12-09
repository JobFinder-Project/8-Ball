import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { createRandom, isValidPlacement, type PlayerIndex } from '@sinuca/core';
import { MatchController } from '../../../packages/game/src/MatchController';
import { TABLES, type TableId } from '../../../packages/game/src/tables';
import type { ShotTimeline } from '../../../packages/game/src/timeline';
import {
  ENGINE_VERSION,
  type ClientMessage,
  type ServerMessage,
  type RoomResult,
  type RoomSnapshot,
  type RoomEvent,
} from '../../../packages/protocol/src';
import type { ShotExecutor } from './pool';
import { isBreakProfile, type BreakProfileId } from '../../../packages/game/src/breakProfiles';

export interface Connection {
  id: string;
  send(message: ServerMessage): boolean;
  close(code: number, reason: string): void;
  eventCursor: number;
}
interface Session {
  id: string;
  hash: string;
  connection: Connection | null;
  roomId: string | null;
  queued: TableId | null;
  queuedAt: number;
  lastSeen: number;
  commands: Map<string, { signature: string; ack: Extract<ServerMessage, { type: 'ack' }> }>;
}
interface Playback {
  timeline: ShotTimeline;
  started: number;
  frame: number;
  event: number;
  complete: boolean;
}
export interface Room {
  id: string;
  tableId: TableId;
  seed: string;
  players: [string, string];
  game: MatchController;
  status: 'preparing' | 'active' | 'ended';
  ready: [boolean, boolean];
  disconnectedAt: [number | null, number | null];
  created: number;
  logicalAt: number;
  endedAt: number | null;
  turnId: number;
  shotId: number;
  revision: number;
  computing: boolean;
  jobId: string | null;
  playback: Playback | null;
  result: RoomResult | null;
  history: RoomEvent[];
  commandLog: { sessionId: string; time: number; command: ClientMessage }[];
  eventId: number;
  deadline: number | null;
}
export interface ManagerOptions {
  now?: () => number;
  graceMs?: number;
  preparationMs?: number;
  retentionMs?: number;
  maxRooms?: number;
  maxSessions?: number;
  maxRoomAgeMs?: number;
  /** Server-side only; client queue/URL never selects online physics. */
  breakProfile?: BreakProfileId;
}
export class RoomManager {
  readonly sessions = new Map<string, Session>();
  readonly rooms = new Map<string, Room>();
  private tokens = new Map<string, string>();
  private queues: Record<TableId, string[]> = { '7ft': [], '9ft': [] };
  readonly instanceId = randomUUID();
  private now: () => number;
  readonly graceMs: number;
  private readonly preparationMs: number;
  private readonly retentionMs: number;
  private readonly maxRooms: number;
  private readonly maxSessions: number;
  private readonly maxRoomAgeMs: number;
  private readonly breakProfile: BreakProfileId;
  readonly metrics = {
    matched: 0,
    shots: 0,
    rejected: 0,
    duplicate: 0,
    reconnections: 0,
    completed: 0,
    computeMs: [] as number[],
  };
  constructor(
    private readonly executor: ShotExecutor,
    options: ManagerOptions = {},
  ) {
    this.now = options.now ?? (() => performance.now());
    this.graceMs = options.graceMs ?? 30000;
    this.preparationMs = options.preparationMs ?? 30000;
    this.retentionMs = options.retentionMs ?? 120000;
    this.maxRooms = options.maxRooms ?? 50;
    this.maxSessions = options.maxSessions ?? 1000;
    this.maxRoomAgeMs = options.maxRoomAgeMs ?? 7200000;
    this.breakProfile = options.breakProfile ?? 'standard';
    if (!isBreakProfile(this.breakProfile)) throw Error('Invalid authoritative break profile');
  }
  private digest(token: string) {
    return createHash('sha256').update(token).digest('hex');
  }
  hello(connection: Connection, token?: string): Session | null {
    let session: Session | undefined;
    if (token) {
      const id = this.tokens.get(this.digest(token));
      session = id ? this.sessions.get(id) : undefined;
      if (!session) {
        connection.send({ v: 1, type: 'error', code: 'SESSION_EXPIRED' });
        connection.close(4003, 'Session expired');
        return null;
      }
    } else {
      if (this.sessions.size >= this.maxSessions) {
        connection.send({ v: 1, type: 'error', code: 'CAPACITY' });
        connection.close(1013, 'Capacity');
        return null;
      }
      token = randomBytes(32).toString('hex');
      session = {
        id: randomUUID(),
        hash: this.digest(token),
        connection: null,
        roomId: null,
        queued: null,
        queuedAt: 0,
        lastSeen: this.now(),
        commands: new Map(),
      };
      this.sessions.set(session.id, session);
      this.tokens.set(session.hash, session.id);
    }
    // Expiry is assessed before a returning connection can erase its disconnect time.
    const previousRoom = session.roomId ? this.rooms.get(session.roomId) : undefined;
    if (previousRoom) this.tickRoom(previousRoom, this.now());
    if (session.connection && session.connection !== connection) {
      session.connection.send({ v: 1, type: 'replaced' });
      session.connection.close(4001, 'New connection owns session');
    }
    if (!session.connection && session.roomId) this.metrics.reconnections++;
    session.connection = connection;
    session.lastSeen = this.now();
    connection.eventCursor = 0;
    const room = session.roomId ? this.rooms.get(session.roomId) : undefined;
    if (room) {
      const seat = room.players.indexOf(session.id) as PlayerIndex;
      room.disconnectedAt[seat] = null;
      room.revision++;
      this.tickRoom(room, this.now());
    }
    connection.send({
      v: 1,
      type: 'welcome',
      sessionId: session.id,
      token: token!,
      instanceId: this.instanceId,
      serverTime: this.now(),
    });
    this.sync(session, true);
    if (room) this.broadcast(room);
    return session;
  }
  disconnect(sessionId: string, connection: Connection): void {
    const s = this.sessions.get(sessionId);
    if (!s || s.connection !== connection) return;
    s.connection = null;
    s.lastSeen = this.now();
    if (s.queued) this.removeQueue(s);
    const room = s.roomId ? this.rooms.get(s.roomId) : undefined;
    if (room && room.status !== 'ended') {
      room.disconnectedAt[room.players.indexOf(s.id) as PlayerIndex] = this.now();
      room.revision++;
      this.broadcast(room);
    }
  }
  private removeQueue(s: Session) {
    if (s.queued) this.queues[s.queued] = this.queues[s.queued].filter((id) => id !== s.id);
    s.queued = null;
  }
  private status(s: Session) {
    s.connection?.send(
      s.queued
        ? { v: 1, type: 'status', state: 'queued', tableId: s.queued, queuedAt: s.queuedAt }
        : { v: 1, type: 'status', state: 'idle' },
    );
  }
  handle(sessionId: string, connection: Connection, message: ClientMessage): void {
    const s = this.sessions.get(sessionId);
    if (!s || s.connection !== connection) return;
    s.lastSeen = this.now();
    const stable = (v: unknown): string =>
      v && typeof v === 'object'
        ? Array.isArray(v)
          ? '[' + v.map(stable).join(',') + ']'
          : '{' +
            Object.entries(v)
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([k, x]) => JSON.stringify(k) + ':' + stable(x))
              .join(',') +
            '}'
        : JSON.stringify(v);
    const signature = stable(message),
      cached = s.commands.get(message.id);
    if (cached) {
      if (cached.signature !== signature) {
        connection.send({
          v: 1,
          type: 'ack',
          commandId: message.id,
          ok: false,
          code: 'COMMAND_ID_REUSED',
        });
        return;
      }
      this.metrics.duplicate++;
      connection.send(cached.ack);
      this.sync(s, true);
      return;
    }
    let code: string | undefined;
    const room = s.roomId ? this.rooms.get(s.roomId) : undefined;
    if (room && !['ping', 'sync', 'hello'].includes(message.type)) {
      room.commandLog.push({ sessionId, time: this.now(), command: structuredClone(message) });
      if (room.commandLog.length > 512) room.commandLog.shift();
    }
    if (room) this.tickRoom(room, this.now());
    switch (message.type) {
      case 'ping':
        connection.send({ v: 1, type: 'pong', serverTime: this.now() });
        break;
      case 'sync':
        this.sync(s, true);
        break;
      case 'queue':
        if (s.roomId) code = 'ALREADY_IN_ROOM';
        else if (!s.queued) {
          if (this.queues[message.tableId].length >= 100) code = 'CAPACITY';
          else {
            this.queues[message.tableId].push(s.id);
            s.queued = message.tableId;
            s.queuedAt = this.now();
            this.status(s);
            this.match(message.tableId);
          }
        } else if (s.queued !== message.tableId) code = 'ALREADY_QUEUED';
        else this.status(s);
        break;
      case 'cancel':
        if (s.queued) {
          this.removeQueue(s);
          this.status(s);
        } else if (room?.status === 'preparing')
          this.finish(room, { winner: null, reason: 'cancelled' });
        else if (room?.status === 'active') code = 'MATCH_ALREADY_STARTED';
        else this.status(s);
        break;
      case 'leave':
        if (room && room.status === 'active') code = 'RESIGN_REQUIRED';
        else {
          if (room?.status === 'preparing')
            this.finish(room, { winner: null, reason: 'cancelled' });
          this.removeQueue(s);
          s.roomId = null;
          this.status(s);
          this.match('7ft');
          this.match('9ft');
        }
        break;
      case 'hello':
        code = 'ALREADY_AUTHENTICATED';
        break;
      default: {
        if (!room || message.roomId !== room.id) code = 'WRONG_ROOM';
        else if (room.status === 'ended') code = 'MATCH_ENDED';
        else if (message.turnId !== room.turnId) code = 'STALE_TURN';
        else {
          const seat = room.players.indexOf(s.id) as PlayerIndex;
          if (message.type === 'ready') {
            if (room.status !== 'preparing') code = 'ALREADY_STARTED';
            else {
              room.ready[seat] = true;
              room.revision++;
              if (room.ready.every(Boolean)) {
                room.status = 'active';
                room.logicalAt = this.now();
                room.deadline = this.now() + 30000;
              }
              this.broadcast(room);
            }
          } else if (message.type === 'resign') {
            if (room.status === 'preparing')
              this.finish(room, { winner: null, reason: 'cancelled' });
            else this.finish(room, { winner: seat === 0 ? 1 : 0, reason: 'resign' });
          } else if (room.status !== 'active') code = 'NOT_STARTED';
          else if (room.game.match.turn !== seat) code = 'NOT_YOUR_TURN';
          else if (room.computing || room.playback || !room.game.canAct) code = 'WRONG_PHASE';
          else if (message.type === 'aim') {
            room.game.setAim(message.angle);
            room.game.setSpin(message.spin);
            if (message.power !== undefined) room.game.setPower(message.power);
            room.revision++;
          } else if (message.type === 'place') {
            if (
              !room.game.match.ballInHand ||
              !isValidPlacement(
                room.game.balls,
                room.game.table,
                message.position,
                room.game.placementArea,
              )
            )
              code = 'INVALID_PLACEMENT';
            else if (!room.game.placeCue(message.position)) code = 'INVALID_PLACEMENT';
            else room.revision++;
          } else if (message.type === 'call') {
            if (!room.game.getView().needsPocketCall) code = 'CALL_NOT_REQUIRED';
            else {
              room.game.callPocket(message.pocketId);
              room.revision++;
            }
          } else if (message.type === 'shoot') {
            if (room.game.getView().needsPocketCall) code = 'POCKET_CALL_REQUIRED';
            else {
              room.computing = true;
              room.shotId++;
              room.revision++;
              room.deadline = null;
              this.metrics.shots++;
              const jobId = room.id + ':' + room.shotId;
              room.jobId = jobId;
              void this.executor
                .run(
                  jobId,
                  {
                    tableId: room.tableId,
                    seed: room.seed,
                    start: room.game.snapshot(),
                    shot: { angle: message.angle, power: message.power, spin: message.spin },
                  },
                  (chunk) => {
                    if (room.status !== 'active' || room.jobId !== jobId) return;
                    if (!room.playback) {
                      room.playback = {
                        timeline: { frames: [], events: [], duration: 0, computeMs: 0 },
                        started: this.now(),
                        frame: -1,
                        event: 0,
                        complete: false,
                      };
                      room.computing = false;
                    }
                    const timeline = room.playback.timeline;
                    timeline.frames.push(...chunk.frames);
                    timeline.events.push(...chunk.events);
                    timeline.duration = chunk.duration;
                    this.tickRoom(room, this.now());
                    this.broadcast(room);
                  },
                )
                .then((timeline) => {
                  if (room.status !== 'active' || room.jobId !== jobId) return;
                  this.metrics.computeMs.push(timeline.computeMs);
                  if (this.metrics.computeMs.length > 1000) this.metrics.computeMs.shift();
                  room.computing = false;
                  room.jobId = null;
                  if (room.playback) {
                    room.playback.timeline = timeline;
                    room.playback.complete = true;
                  } else
                    room.playback = {
                      timeline,
                      started: this.now(),
                      frame: -1,
                      event: 0,
                      complete: true,
                    };
                  room.revision++;
                  this.tickRoom(room, this.now());
                  this.broadcast(room);
                })
                .catch(() => {
                  if (room.status === 'active' && room.jobId === jobId)
                    this.finish(room, { winner: null, reason: 'simulation_error' });
                });
              this.broadcast(room);
            }
          }
        }
      }
    }
    const ack: Extract<ServerMessage, { type: 'ack' }> = {
      v: 1,
      type: 'ack',
      commandId: message.id,
      ok: !code,
      ...(code ? { code } : {}),
      ...(room ? { roomId: room.id, turnId: room.turnId } : {}),
    };
    s.commands.set(message.id, { signature, ack });
    if (s.commands.size > 512) s.commands.delete(s.commands.keys().next().value!);
    if (code) this.metrics.rejected++;
    connection.send(ack);
    if (room && message.type !== 'sync' && message.type !== 'ping') this.broadcast(room);
  }
  private match(tableId: TableId) {
    const queue = this.queues[tableId];
    while (
      queue.length >= 2 &&
      this.rooms.size < this.maxRooms * 4 &&
      [...this.rooms.values()].filter((r) => r.status !== 'ended').length < this.maxRooms
    ) {
      const a = this.sessions.get(queue.shift()!)!,
        b = this.sessions.get(queue.shift()!)!;
      if (!a?.connection || a.roomId || !b?.connection || b.roomId) {
        for (const s of [a, b])
          if (s?.connection && !s.roomId && s.queued === tableId) queue.unshift(s.id);
          else if (s) this.removeQueue(s);
        continue;
      }
      // No await between removal and assignment: pairing/cancellation are serialized atomically.
      a.queued = b.queued = null;
      const seed = randomBytes(32).toString('hex'),
        id = randomUUID();
      const roomReference: { current?: Room } = {};
      const event = (kind: RoomEvent['kind'], value?: number) => {
        if (roomReference.current) this.event(roomReference.current, kind, this.now(), value);
      };
      const game = new MatchController(
        {
          cue: (v) => event('cue', v),
          ball: (v) => event('ball', v),
          cushion: (v) => event('cushion', v),
          pocket: () => event('pocket'),
          drop: () => event('drop'),
          collection: (n) => event('collection', n ? 1 : 0),
        },
        createRandom(parseInt(seed.slice(0, 8), 16)),
        () => seed,
        false,
        undefined,
        TABLES[tableId].spec,
        { profile: this.breakProfile, nextSeed: () => seed },
      );
      const room: Room = {
        id,
        tableId,
        seed,
        players: [a.id, b.id],
        game,
        status: 'preparing',
        ready: [false, false],
        disconnectedAt: [null, null],
        created: this.now(),
        logicalAt: this.now(),
        endedAt: null,
        turnId: 1,
        shotId: 0,
        revision: 1,
        computing: false,
        jobId: null,
        playback: null,
        result: null,
        history: [],
        commandLog: [],
        eventId: 0,
        deadline: null,
      };
      roomReference.current = room;
      a.roomId = b.roomId = id;
      this.rooms.set(id, room);
      this.metrics.matched++;
      this.broadcast(room, true);
    }
  }
  private event(room: Room, kind: RoomEvent['kind'], time: number, value?: number) {
    room.history.push({
      id: ++room.eventId,
      time,
      kind,
      ...(kind === 'turn' && room.game.lastOutcome
        ? { outcome: structuredClone(room.game.lastOutcome) }
        : {}),
      ...(value === undefined ? {} : { value }),
    });
    if (room.history.length > 4096) room.history.splice(0, room.history.length - 4096);
  }
  tick(): void {
    const now = this.now();
    for (const room of this.rooms.values()) this.tickRoom(room, now);
    for (const [id, room] of this.rooms)
      if (room.endedAt !== null && now - room.endedAt >= this.retentionMs) {
        for (const sid of room.players) {
          const s = this.sessions.get(sid);
          if (s?.roomId === id) {
            s.roomId = null;
            this.status(s);
          }
        }
        this.rooms.delete(id);
      }
    for (const [id, s] of this.sessions)
      if (!s.connection && !s.roomId && now - s.lastSeen > 3600000) {
        this.removeQueue(s);
        this.sessions.delete(id);
        this.tokens.delete(s.hash);
      }
    this.match('7ft');
    this.match('9ft');
  }
  private tickRoom(room: Room, now: number) {
    if (room.status === 'ended') return;
    const offline = room.players.map((id) => !this.sessions.get(id)?.connection),
      expired = room.disconnectedAt.map((t) => t !== null && now - t >= this.graceMs);
    if (offline.every(Boolean) && expired.some(Boolean)) {
      this.finish(room, { winner: null, reason: 'abandonment' });
      return;
    }
    for (const seat of [0, 1] as const)
      if (offline[seat] && expired[seat] && !offline[seat === 0 ? 1 : 0]) {
        this.finish(room, {
          winner: room.status === 'active' ? (seat === 0 ? 1 : 0) : null,
          reason: 'abandonment',
        });
        return;
      }
    if (now - room.created > this.maxRoomAgeMs) {
      this.finish(room, { winner: null, reason: 'server_limit' });
      return;
    }
    if (room.status === 'preparing') {
      if (now - room.created >= this.preparationMs)
        this.finish(room, { winner: null, reason: 'preparation_timeout' });
      return;
    }
    if (room.computing) return;
    if (room.playback) {
      const p = room.playback;
      let t = Math.max(0, (now - p.started) / 1000);
      // Under load, hold at the last authoritative frame rather than skipping
      // ahead, inventing physics, or consuming the next player's shot clock.
      if (!p.complete && t > p.timeline.duration) {
        p.started += (t - p.timeline.duration) * 1000;
        t = p.timeline.duration;
      }
      while (p.event < p.timeline.events.length && p.timeline.events[p.event]!.time <= t) {
        const e = p.timeline.events[p.event++]!;
        this.event(room, e.kind, p.started + e.time * 1000, e.value);
      }
      let index = p.frame;
      while (index + 1 < p.timeline.frames.length && p.timeline.frames[index + 1]!.time <= t + 1e-9)
        index++;
      if (index !== p.frame) {
        p.frame = index;
        room.game.restore(p.timeline.frames[index]!.world);
        room.revision++;
      }
      if (p.complete && t >= p.timeline.duration) {
        room.game.restore(p.timeline.frames.at(-1)!.world);
        room.logicalAt = p.started + p.timeline.duration * 1000;
        room.playback = null;
        room.turnId++;
        room.revision++;
        this.event(room, 'turn', room.logicalAt);
        if (room.game.phase === 'over') {
          this.finish(room, { winner: room.game.match.winner, reason: 'normal' });
          return;
        }
        room.deadline = room.logicalAt + 30000;
      } else return;
    }
    // No physics for idle rooms. Split at exact rule deadlines after a delayed wakeup.
    let remaining = Math.max(0, (now - room.logicalAt) / 1000);
    while (remaining > 1e-8 && room.status === 'active') {
      const dt = Math.min(remaining, Math.max(1e-8, room.game.clock));
      const expires = dt >= room.game.clock;
      room.game.tick(dt);
      room.logicalAt += dt * 1000;
      remaining = Math.max(0, remaining - dt);
      if (expires) {
        room.turnId++;
        room.revision++;
        room.deadline = room.logicalAt + 30000;
        this.event(room, 'turn', room.logicalAt);
      }
    }
  }
  snapshot(room: Room): RoomSnapshot {
    return {
      roomId: room.id,
      tableId: room.tableId,
      engineVersion: ENGINE_VERSION,
      seed: room.seed,
      revision: room.revision,
      turnId: room.turnId,
      shotId: room.shotId,
      serverTime: this.now(),
      deadline: room.deadline,
      status: room.status,
      computing: room.computing,
      ready: [...room.ready],
      connected: room.players.map((id) => !!this.sessions.get(id)?.connection) as [
        boolean,
        boolean,
      ],
      reconnectUntil: room.disconnectedAt.map((t) => (t === null ? null : t + this.graceMs)) as [
        number | null,
        number | null,
      ],
      names: room.players.map((id) => 'Convidado ' + id.slice(0, 6)) as [string, string],
      world: room.game.snapshot(),
      result: room.result,
      eventId: room.eventId,
    };
  }
  sync(s: Session, reset = false): void {
    const room = s.roomId ? this.rooms.get(s.roomId) : undefined;
    if (!room) {
      this.status(s);
      return;
    }
    const connection = s.connection;
    if (!connection) return;
    const snapshot = this.snapshot(room),
      events = reset ? [] : room.history.filter((e) => e.id > connection.eventCursor);
    if (
      connection.send({
        v: 1,
        type: 'state',
        self: room.players.indexOf(s.id) as PlayerIndex,
        snapshot,
        events,
        reset,
      })
    )
      connection.eventCursor = room.eventId;
  }
  broadcast(room: Room, reset = false): void {
    for (const id of room.players) {
      const s = this.sessions.get(id);
      if (s?.roomId === room.id) this.sync(s, reset);
    }
  }
  broadcastAll(): void {
    for (const room of this.rooms.values()) this.broadcast(room);
  }
  private finish(room: Room, result: RoomResult) {
    if (room.status === 'ended') return;
    if (room.jobId) this.executor.cancel?.(room.jobId);
    room.jobId = null;
    room.computing = false;
    room.playback = null;
    room.status = 'ended';
    room.result = result;
    room.endedAt = this.now();
    room.deadline = null;
    room.revision++;
    this.metrics.completed++;
    const text =
      result.reason === 'resign'
        ? 'Vitória por desistência'
        : result.reason === 'abandonment'
          ? result.winner === null
            ? 'Partida encerrada: ambos desconectados'
            : 'Vitória por abandono'
          : result.reason === 'normal'
            ? 'Partida encerrada'
            : 'Partida encerrada sem vencedor';
    if (result.reason !== 'normal') room.game.endByDecision(result.winner, text);
    this.event(room, 'result', this.now());
    this.broadcast(room);
  }
  shutdown() {
    for (const room of this.rooms.values())
      if (room.status !== 'ended') this.finish(room, { winner: null, reason: 'server_shutdown' });
  }
}
