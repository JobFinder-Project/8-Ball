import { describe, it, expect } from 'vitest';
import { RoomManager, type Connection, type ManagerOptions } from '../src/manager';
import {
  computeTimeline,
  type TimelineInput,
  type TimelineChunk,
} from '../../../packages/game/src/timeline';
import type { ShotExecutor } from '../src/pool';
import {
  parseClientMessage,
  type ClientBody,
  type ServerMessage,
} from '../../../packages/protocol/src';
import type { TableId } from '../../../packages/game/src/tables';

function harness(options: ManagerOptions = {}, executor?: ShotExecutor) {
  let now = 0,
    commands = 0,
    runs = 0;
  const manager = new RoomManager(
    executor ?? {
      run: async (_id: string, input: TimelineInput) => {
        runs++;
        return computeTimeline(input);
      },
    },
    { now: () => now, ...options },
  );
  function guest(token?: string) {
    const messages: ServerMessage[] = [],
      closed: { code: number; reason: string }[] = [];
    const connection: Connection = {
      id: 'socket' + ++commands,
      eventCursor: 0,
      send: (m) => {
        messages.push(structuredClone(m));
        return true;
      },
      close: (code, reason) => closed.push({ code, reason }),
    };
    const session = manager.hello(connection, token);
    return { messages, closed, connection, session };
  }
  type Guest = ReturnType<typeof guest>;
  const send = (p: Guest, body: ClientBody, id = 'command' + ++commands) => {
    const message = parseClientMessage({ ...body, v: 1, id });
    if (!message) throw Error('Invalid test command');
    manager.handle(p.session!.id, p.connection, message);
    return [...p.messages]
      .reverse()
      .find(
        (m): m is Extract<ServerMessage, { type: 'ack' }> => m.type === 'ack' && m.commandId === id,
      )!;
  };
  const room = (p: Guest) => manager.rooms.get(p.session!.roomId!)!;
  const guard = (p: Guest) => ({ roomId: room(p).id, turnId: room(p).turnId });
  const pair = (tableId: TableId = '7ft') => {
    const a = guest(),
      b = guest();
    send(a, { type: 'queue', tableId });
    send(b, { type: 'queue', tableId });
    return { a, b, room: room(a) };
  };
  const start = (tableId: TableId = '7ft') => {
    const r = pair(tableId);
    send(r.a, { type: 'ready', ...guard(r.a) });
    send(r.b, { type: 'ready', ...guard(r.b) });
    return r;
  };
  return {
    manager,
    guest,
    send,
    room,
    guard,
    pair,
    start,
    setNow: (t: number) => {
      now = t;
      manager.tick();
    },
    runs: () => runs,
  };
}
describe('sessões e matchmaking autoritativos', () => {
  it('pareia duas sessões uma vez, sem autopareamento e sem compartilhar segredos', () => {
    const h = harness(),
      a = h.guest();
    h.send(a, { type: 'queue', tableId: '7ft' });
    h.send(a, { type: 'queue', tableId: '7ft' });
    expect(h.manager.rooms.size).toBe(0);
    const b = h.guest();
    h.send(b, { type: 'queue', tableId: '7ft' });
    expect(h.manager.rooms.size).toBe(1);
    expect(h.room(a).players).toEqual([a.session!.id, b.session!.id]);
    const tokenA = a.messages.find((m) => m.type === 'welcome')! as Extract<
      ServerMessage,
      { type: 'welcome' }
    >;
    expect(JSON.stringify(b.messages)).not.toContain(tokenA.token);
    expect(a.session!.hash).not.toBe(tokenA.token);
  });
  it('mantém filas de7/9pés separadas e partidas isoladas', () => {
    const h = harness(),
      a = h.guest(),
      b = h.guest();
    h.send(a, { type: 'queue', tableId: '7ft' });
    h.send(b, { type: 'queue', tableId: '9ft' });
    expect(h.manager.rooms.size).toBe(0);
    const c = h.guest(),
      d = h.guest();
    h.send(c, { type: 'queue', tableId: '7ft' });
    h.send(d, { type: 'queue', tableId: '9ft' });
    expect(h.manager.rooms.size).toBe(2);
    const r7 = h.room(a),
      r9 = h.room(b);
    expect(r7.game.table.spec.length).toBe(1981);
    expect(r9.game.table.spec.length).toBe(2540);
    r7.game.balls[1]!.x = 123;
    expect(r9.game.balls[1]!.x).not.toBe(123);
    expect(h.send(a, { type: 'ready', roomId: r9.id, turnId: r9.turnId }).code).toBe('WRONG_ROOM');
  });
  it('cancela antes e depois do pareamento sem criar derrotas na preparação', () => {
    const h = harness(),
      a = h.guest();
    h.send(a, { type: 'queue', tableId: '7ft' });
    expect(h.send(a, { type: 'cancel' }).ok).toBe(true);
    const b = h.guest();
    h.send(b, { type: 'queue', tableId: '7ft' });
    expect(h.manager.rooms.size).toBe(0);
    h.send(a, { type: 'queue', tableId: '7ft' });
    const r = h.room(a);
    h.send(a, { type: 'cancel' });
    expect(r.result).toEqual({ winner: null, reason: 'cancelled' });
    expect(h.send(b, { type: 'ready', roomId: r.id, turnId: r.turnId }).code).toBe('MATCH_ENDED');
  });
  it('resolve a corrida cancelar/iniciar pela ordem atômica do servidor', () => {
    const h = harness(),
      r = h.pair();
    h.send(r.a, { type: 'ready', ...h.guard(r.a) });
    h.send(r.b, { type: 'ready', ...h.guard(r.b) });
    expect(h.send(r.a, { type: 'cancel' }).code).toBe('MATCH_ALREADY_STARTED');
    expect(r.room.status).toBe('active');
    const h2 = harness(),
      r2 = h2.pair();
    h2.send(r2.a, { type: 'cancel' });
    h2.send(r2.b, { type: 'ready', roomId: r2.room.id, turnId: 1 });
    expect(r2.room.status).toBe('ended');
    expect(r2.room.result!.winner).toBeNull();
  });
  it('substitui a conexão antiga da mesma sessão e bloqueia seus comandos', () => {
    const h = harness(),
      r = h.start(),
      welcome = r.a.messages.find((m) => m.type === 'welcome')! as Extract<
        ServerMessage,
        { type: 'welcome' }
      >;
    const next = h.guest(welcome.token);
    expect(next.session!.id).toBe(r.a.session!.id);
    expect(r.a.closed.at(-1)!.code).toBe(4001);
    const before = r.room.game.aim;
    h.send(r.a, { type: 'aim', ...h.guard(r.a), angle: 1, spin: { x: 0, y: 0 } });
    expect(r.room.game.aim).toBe(before);
    h.manager.disconnect(r.a.session!.id, r.a.connection);
    expect(r.room.disconnectedAt[0]).toBeNull();
    expect(h.guest('aa'.repeat(32)).session).toBeNull();
  });
});
describe('comandos, regras e tempo oficial', () => {
  it('transmite mira e recuo do taco apenas do jogador da vez, e limpa efeito no estouro do relógio', () => {
    const h = harness(),
      r = h.start();
    const aim = {
      type: 'aim' as const,
      ...h.guard(r.a),
      angle: 0.7,
      power: 0.8,
      spin: { x: 0.4, y: -0.2 },
    };
    expect(h.send(r.a, aim).ok).toBe(true);
    const world = h.manager.snapshot(r.room).world;
    expect(world.power).toBe(0.8);
    expect(world.aim).toBe(0.7);
    expect(world.spin).toEqual(aim.spin);
    expect(h.send(r.b, { ...aim, power: 1 }).code).toBe('NOT_YOUR_TURN');
    h.setNow(30001);
    expect(r.room.game.spin).toEqual({ x: 0, y: 0 });
    expect(r.room.game.power).toBe(0);
  });

  it('reproduz quadros parciais antes da conclusão e não antecipa vez, eventos ou relógio se o worker atrasar', async () => {
    let publish!: (chunk: TimelineChunk) => void;
    let finish!: (timeline: ReturnType<typeof computeTimeline>) => void;
    let full!: ReturnType<typeof computeTimeline>;
    const h = harness(
      {},
      {
        run: (_id, input, progress) => {
          full = computeTimeline(input);
          publish = progress!;
          return new Promise((resolve) => {
            finish = resolve;
          });
        },
      },
    );
    const r = h.start();
    h.send(r.a, { type: 'shoot', ...h.guard(r.a), angle: 0, power: 1, spin: { x: 0.3, y: 0.3 } });
    expect(r.room.computing).toBe(true);
    const first = full.frames.filter((f) => f.time <= 0.08);
    publish({ frames: first, events: full.events.filter((e) => e.time <= 0.08), duration: 0.08 });
    expect(r.room.computing).toBe(false);
    expect(r.room.game.phase).toBe('rolling');
    h.setNow(2000); // deliberately starve the stream
    expect(r.room.turnId).toBe(1);
    expect(r.room.deadline).toBeNull();
    expect(r.room.game.snapshot()).toEqual(first.at(-1)!.world);
    finish(full);
    await Promise.resolve();
    h.setNow(2001);
    expect(r.room.turnId).toBe(1); // no jump past the missing two seconds
    h.setNow(2000 + full.duration * 1000);
    expect(r.room.turnId).toBe(2);
    expect(r.room.game.spin).toEqual({ x: 0, y: 0 });
    expect(r.room.game.clock).toBeGreaterThan(29);
    expect(r.room.history.filter((e) => e.kind === 'cue')).toHaveLength(1);
    expect(r.room.history.filter((e) => e.kind === 'turn')).toHaveLength(1);
  });
  it('rejeita fora da vez, posição inválida e comando de turno encerrado', () => {
    const h = harness(),
      r = h.start();
    expect(
      h.send(r.b, { type: 'shoot', ...h.guard(r.b), angle: 0, power: 1, spin: { x: 0, y: 0 } })
        .code,
    ).toBe('NOT_YOUR_TURN');
    expect(
      h.send(r.a, { type: 'place', ...h.guard(r.a), position: { x: 1000, y: 500 } }).code,
    ).toBe('INVALID_PLACEMENT');
    const first = h.guard(r.a);
    h.setNow(31000);
    expect(r.room.game.match.turn).toBe(1);
    expect(r.room.game.match.ballInHandKitchenOnly).toBe(true);
    expect(r.room.game.match.isBreak).toBe(true);
    expect(h.send(r.a, { type: 'place', ...first, position: { x: 300, y: 400 } }).code).toBe(
      'STALE_TURN',
    );
    expect(r.room.game.clock).toBeCloseTo(29);
  });
  it('executa uma tacada apenas uma vez, mesmo com retransmissão e ids reutilizados', async () => {
    const h = harness(),
      r = h.start(),
      body = { type: 'shoot' as const, ...h.guard(r.a), angle: 0, power: 1, spin: { x: 0, y: 0 } };
    expect(h.send(r.a, body, 'same').ok).toBe(true);
    expect(h.send(r.a, body, 'same').ok).toBe(true);
    expect(h.send(r.a, { ...body, power: 0.5 }, 'same').code).toBe('COMMAND_ID_REUSED');
    await Promise.resolve();
    await Promise.resolve();
    expect(h.runs()).toBe(1);
    expect(r.room.shotId).toBe(1);
    expect(r.room.playback).not.toBeNull();
    h.setNow(1000);
    expect(r.room.game.phase).toBe('rolling');
    const intermediate = r.room.game.balls[0]!.x;
    h.setNow(15000);
    expect(r.room.game.phase).toBe('aiming');
    expect(r.room.turnId).toBe(2);
    expect(r.room.game.balls[0]!.x).not.toBe(intermediate);
    expect(r.room.history.some((e) => e.kind === 'turn' && e.outcome)).toBe(true);
    expect(h.send(r.a, body, 'same').ok).toBe(true);
    expect(h.runs()).toBe(1);
  });
  it('não pausa o relógio online e processa um turno completo sem clientes executando', () => {
    const h = harness(),
      r = h.start();
    h.setNow(65000);
    expect(r.room.game.match.turn).toBe(0);
    expect(r.room.turnId).toBe(3);
    expect(r.room.game.clock).toBeCloseTo(25);
    expect(r.room.history.filter((e) => e.kind === 'turn').length).toBe(2);
    expect(r.room.game.lastOutcome!.foul).toBe('shot-clock');
  });
  it('mantém captures/faltas/vitória decididas pelo mesmo motor', async () => {
    const h = harness(),
      r = h.start();
    const g = r.room.game;
    // A small real physical shot with only8 and white active, no fabricated client result.
    for (const b of g.balls) if (b.id !== 0 && b.id !== 8) b.active = false;
    g.match = {
      ...g.match,
      isBreak: false,
      groups: ['solids', 'stripes'],
      ballInHand: false,
      ballInHandKitchenOnly: false,
      calledPocket: 0,
    };
    const pocket = g.table.pockets[0]!,
      eight = g.balls[8]!;
    eight.x = 55;
    eight.y = 55;
    g.balls[0]!.x = 110;
    g.balls[0]!.y = 110;
    const angle = Math.atan2(eight.y - g.balls[0]!.y, eight.x - g.balls[0]!.x);
    h.send(r.a, { type: 'shoot', ...h.guard(r.a), angle, power: 0.15, spin: { x: 0, y: 0 } });
    await Promise.resolve();
    await Promise.resolve();
    h.setNow(15000);
    expect(pocket.id).toBe(0);
    expect(r.room.status).toBe('ended');
    expect(r.room.result!.reason).toBe('normal');
    expect(r.room.game.lastOutcome!.gameOver).not.toBeNull();
    expect(r.room.result!.winner).toBe(0);
    expect(r.room.game.lastOutcome!.gameOver!.reason).toBe('eight-pocketed-legally');
  });
});
describe('desconexão, encerramento e limpeza', () => {
  it('reconecta dentro de30s sem recriar a sala nem zerar o turno', () => {
    const h = harness(),
      r = h.start();
    const token = (
      r.a.messages.find((m) => m.type === 'welcome')! as Extract<ServerMessage, { type: 'welcome' }>
    ).token;
    h.manager.disconnect(r.a.session!.id, r.a.connection);
    h.setNow(20000);
    expect(r.room.status).toBe('active');
    const next = h.guest(token);
    expect(h.room(next).id).toBe(r.room.id);
    expect(r.room.game.clock).toBeCloseTo(10);
    expect(r.room.disconnectedAt[0]).toBeNull();
  });
  it('não apaga o prazo expirado se o retorno chega entre dois ticks', () => {
    let now = 0;
    const h = harness({ now: () => now }),
      r = h.start(),
      token = (
        r.a.messages.find((m) => m.type === 'welcome')! as Extract<
          ServerMessage,
          { type: 'welcome' }
        >
      ).token;
    h.manager.disconnect(r.a.session!.id, r.a.connection);
    now = 31000;
    h.guest(token);
    expect(r.room.result).toEqual({ winner: 1, reason: 'abandonment' });
  });
  it('desconexão dupla prolongada e interrupção do servidor não inventam um vencedor', () => {
    const h = harness(),
      r = h.start();
    h.manager.disconnect(r.a.session!.id, r.a.connection);
    h.manager.disconnect(r.b.session!.id, r.b.connection);
    h.setNow(30001);
    expect(r.room.result!.winner).toBeNull();
    const r2 = h.start();
    h.manager.shutdown();
    expect(r2.room.result).toEqual({ winner: null, reason: 'server_shutdown' });
  });
  it('encerra uma única vez em desistência/relógio/desconexão concorrentes', () => {
    const h = harness(),
      r = h.start();
    h.send(r.a, { type: 'resign', ...h.guard(r.a) });
    h.manager.disconnect(r.b.session!.id, r.b.connection);
    h.setNow(60000);
    h.send(r.b, { type: 'resign', ...h.guard(r.b) });
    expect(r.room.result).toEqual({ winner: 1, reason: 'resign' });
    expect(r.room.history.filter((e) => e.kind === 'result')).toHaveLength(1);
    h.setNow(180001);
    expect(h.manager.rooms.size).toBe(0);
    expect(r.a.session!.roomId).toBeNull();
  });
  it('expira a preparação e libera participantes para uma nova busca', () => {
    const h = harness({ preparationMs: 1000, retentionMs: 100 }),
      r = h.pair();
    h.setNow(1001);
    expect(r.room.result!.reason).toBe('preparation_timeout');
    h.setNow(1200);
    expect(h.manager.rooms.size).toBe(0);
    expect(r.a.session!.roomId).toBeNull();
  });
});
