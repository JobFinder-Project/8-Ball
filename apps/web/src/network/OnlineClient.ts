import {
  parseServerMessage,
  type ClientBody,
  type ClientMessage,
  type ServerMessage,
  type RoomSnapshot,
} from '../../../../packages/protocol/src';
import type { PlayerIndex } from '@sinuca/core';
import type { TableId } from '../../../../packages/game/src/tables';
import { RemoteGameController } from './RemoteGameController';
import { CommandRejectedError } from './commandError';
type Ack = Extract<ServerMessage, { type: 'ack' }>;
export interface OnlineView {
  connection: 'offline' | 'connecting' | 'online' | 'retrying' | 'error' | 'replaced';
  attempt: number;
  queue: TableId | null;
  queuedAt: number | null;
  room: RoomSnapshot | null;
  self: PlayerIndex | null;
  error: string | null;
}
const TOKEN = 'sinuca.guest.v1',
  ACTIVE = 'sinuca.active.v1';
const ERRORS: Record<string, string> = {
  SESSION_EXPIRED:
    'O servidor reiniciou ou a sessão expirou. A partida anterior não será convertida em derrota por falha do servidor.',
  CAPACITY: 'O servidor está cheio. Tente novamente mais tarde.',
  NOT_YOUR_TURN: 'Aguarde sua vez.',
  INVALID_PLACEMENT: 'Posição inválida para a branca.',
  POCKET_CALL_REQUIRED: 'Escolha a caçapa da bola 8.',
  MATCH_ALREADY_STARTED: 'A partida já começou. Use Desistir para encerrá-la.',
  WRONG_PHASE: 'Aguarde a tacada terminar.',
  MATCH_ENDED: 'Esta partida já foi encerrada.',
  RESIGN_REQUIRED: 'Confirme a desistência antes de sair.',
  INVALID_PROTOCOL: 'Versão de comunicação incompatível.',
  WRONG_ROOM: 'Esta sala não está mais disponível.',
};
export const onlineError = (code: string) => ERRORS[code] ?? 'Comando não confirmado: ' + code;
function identifier(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
}
export class OnlineClient {
  private socket: WebSocket | null = null;
  private listeners = new Set<() => void>();
  private view: OnlineView = {
    connection: 'offline',
    attempt: 0,
    queue: null,
    queuedAt: null,
    room: null,
    self: null,
    error: null,
  };
  private pending = new Map<
    string,
    {
      message: ClientMessage;
      resolve: (ack: Ack) => void;
      reject: (error: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  private retry: ReturnType<typeof setTimeout> | null = null;
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private stopped = true;
  private wantedQueue: TableId | null = null;
  private searchTable: TableId | null = null;
  private renewedSearchSession = false;
  private lastReceived = 0;
  private token: string | null = null;
  private readyRoom: string | null = null;
  game: RemoteGameController | null = null;
  sessionId: string | null = null;
  serverOffset = 0;
  constructor(
    readonly url: string,
    private readonly storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> = {
      getItem: (k) => localStorage.getItem(k),
      setItem: (k, v) => localStorage.setItem(k, v),
      removeItem: (k) => localStorage.removeItem(k),
    },
  ) {
    this.token = this.read(TOKEN);
  }
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  getView = () => this.view;
  private update(patch: Partial<OnlineView>) {
    this.view = { ...this.view, ...patch };
    for (const l of this.listeners) l();
  }
  private read(key: string) {
    try {
      return this.storage.getItem(key);
    } catch {
      return null;
    }
  }
  private write(key: string, value: string | null) {
    try {
      if (value === null) this.storage.removeItem(key);
      else this.storage.setItem(key, value);
    } catch {
      /* Private mode: the current connection can still play. */
    }
  }
  private mark(searching: boolean, tableId: TableId) {
    this.write(ACTIVE, JSON.stringify({ searching, tableId }));
  }
  hasActiveSession() {
    return !!this.read(ACTIVE) && !!this.token;
  }
  resume() {
    let table: TableId | undefined;
    try {
      const marker = JSON.parse(this.read(ACTIVE) ?? 'null');
      if (marker?.searching && (marker.tableId === '7ft' || marker.tableId === '9ft'))
        table = marker.tableId;
    } catch {
      /* No automatic queue from invalid storage. */
    }
    this.connect(table);
  }
  connect(tableId?: TableId): void {
    if (tableId) {
      this.wantedQueue = tableId;
      this.searchTable = tableId;
      this.renewedSearchSession = false;
      this.mark(true, tableId);
    }
    this.stopped = false;
    if (this.view.connection === 'online' && this.socket?.readyState === WebSocket.OPEN) {
      if (tableId) void this.request({ type: 'queue', tableId }).catch(() => {});
      return;
    }
    if (this.socket?.readyState === WebSocket.CONNECTING) return;
    this.open();
  }
  private open() {
    if (this.stopped) return;
    if (this.retry) {
      clearTimeout(this.retry);
      this.retry = null;
    }
    this.update({ connection: this.view.attempt ? 'retrying' : 'connecting', error: null });
    let ws: WebSocket;
    try {
      const endpoint = new URL(this.url);
      if (
        !['ws:', 'wss:'].includes(endpoint.protocol) ||
        (location.protocol === 'https:' && endpoint.protocol !== 'wss:')
      )
        throw Error('Use WSS quando a página estiver em HTTPS.');
      ws = new WebSocket(endpoint);
    } catch (error) {
      this.update({ connection: 'error', error: String(error) });
      return;
    }
    this.socket = ws;
    ws.onopen = () => {
      if (this.socket !== ws) return;
      this.lastReceived = performance.now();
      ws.send(
        JSON.stringify({
          v: 1,
          id: identifier(),
          type: 'hello',
          ...(this.token ? { token: this.token } : {}),
        }),
      );
    };
    ws.onmessage = (event) => {
      if (this.socket !== ws) return;
      let decoded: unknown;
      try {
        if (typeof event.data !== 'string' || event.data.length > 2000000) throw Error();
        decoded = JSON.parse(event.data);
      } catch {
        this.stopped = true;
        this.update({ connection: 'error', error: 'Resposta inválida do servidor.' });
        ws.close(4002, 'Invalid message');
        return;
      }
      const message = parseServerMessage(decoded);
      if (!message) {
        this.stopped = true;
        this.update({ connection: 'error', error: 'Resposta incompatível do servidor.' });
        ws.close(4002, 'Invalid server message');
        return;
      }
      this.lastReceived = performance.now();
      this.receive(message);
    };
    ws.onerror = () => {
      if (this.socket === ws)
        this.update({ error: 'Conexão indisponível. O modo offline continua funcionando.' });
    };
    ws.onclose = () => {
      if (this.socket !== ws) return;
      this.socket = null;
      this.game?.setConnection(false);
      if (this.heartbeat) {
        clearInterval(this.heartbeat);
        this.heartbeat = null;
      }
      if (this.stopped) return;
      const attempt = this.view.attempt + 1;
      if (attempt > 10) {
        this.update({
          connection: 'error',
          attempt,
          error: 'Não foi possível reconectar. Tente novamente ou volte ao menu.',
        });
        return;
      }
      this.update({ connection: 'retrying', attempt });
      this.retry = setTimeout(() => this.open(), Math.min(8000, 250 * 2 ** (attempt - 1)));
    };
  }
  private receive(message: ServerMessage) {
    if (message.type === 'welcome') {
      this.token = message.token;
      this.sessionId = message.sessionId;
      this.write(TOKEN, message.token);
      this.serverOffset = message.serverTime - performance.now();
      this.update({ connection: 'online', attempt: 0, error: null });
      this.game?.setConnection(true);
      for (const { message: command } of this.pending.values())
        this.socket?.send(JSON.stringify(command));
      if (this.heartbeat) clearInterval(this.heartbeat);
      this.heartbeat = setInterval(() => {
        if (performance.now() - this.lastReceived > 18000) {
          this.socket?.close();
          return;
        }
        this.fire({ type: 'ping' });
      }, 5000);
    } else if (message.type === 'status') {
      if (message.state === 'queued') this.wantedQueue = message.tableId!;
      this.update({
        queue: message.state === 'queued' ? message.tableId! : null,
        queuedAt: message.queuedAt ?? null,
        room: null,
        self: null,
      });
      if (message.state === 'idle' && this.wantedQueue) {
        const tableId = this.wantedQueue;
        this.wantedQueue = null;
        void this.request({ type: 'queue', tableId }).catch(() => {});
      }
    } else if (message.type === 'state') {
      if (performance.now() + this.serverOffset - message.snapshot.serverTime > 2000) {
        const previous = this.socket;
        this.socket = null;
        previous?.close();
        this.game?.setConnection(false);
        this.open();
        return;
      }
      if (
        this.view.room?.roomId === message.snapshot.roomId &&
        message.snapshot.serverTime < this.view.room.serverTime
      )
        return;
      this.wantedQueue = null;
      this.searchTable = null;
      this.mark(false, message.snapshot.tableId);
      this.serverOffset = message.snapshot.serverTime - performance.now();
      if (!this.game || this.view.room?.roomId !== message.snapshot.roomId)
        this.game = new RemoteGameController(this, message.snapshot.tableId, message.snapshot.seed);
      this.game.accept(message.snapshot, message.self, message.events, message.reset);
      this.game.setConnection(true);
      this.update({ queue: null, queuedAt: null, room: message.snapshot, self: message.self });
      const state = message.snapshot;
      if (
        state.status === 'preparing' &&
        !state.ready[message.self] &&
        this.readyRoom !== state.roomId
      ) {
        this.readyRoom = state.roomId;
        // This is a protocol handshake, not a second user decision. Deduplicate
        // snapshots; pending commands already retry with the same ID on reconnect.
        void this.request({ type: 'ready', roomId: state.roomId, turnId: state.turnId }).catch(
          () => {
            if (this.readyRoom === state.roomId) this.readyRoom = null;
          },
        );
      }
    } else if (message.type === 'ack') {
      const p = this.pending.get(message.commandId);
      if (p) {
        clearTimeout(p.timer);
        this.pending.delete(message.commandId);
        if (message.ok) p.resolve(message);
        else {
          const code = message.code ?? 'REJECTED';
          p.reject(new CommandRejectedError(code, onlineError(code)));
        }
      }
      this.game?.ack(message.commandId, message.ok);
      if (!message.ok) {
        // A late input from the previous turn is an expected network race.
        // Refresh silently, without claiming the rejected action succeeded.
        if (message.code !== 'STALE_TURN')
          this.update({ error: onlineError(message.code ?? 'REJECTED') });
        if (this.view.room) this.fire({ type: 'sync' });
      }
    } else if (message.type === 'error') {
      if (
        message.code === 'SESSION_EXPIRED' &&
        !this.view.room &&
        this.searchTable &&
        !this.renewedSearchSession
      ) {
        // The user requested a search, not recovery of an existing match. A
        // sleeping/replaced process may no longer recognize the stored guest.
        // Detach the old socket before opening a fresh one so its close/error
        // events cannot overwrite the new connection. Never replay old commands.
        const tableId = this.searchTable;
        this.stop();
        this.renewedSearchSession = true;
        this.token = null;
        this.sessionId = null;
        this.game = null;
        this.readyRoom = null;
        this.write(TOKEN, null);
        this.wantedQueue = tableId;
        this.mark(true, tableId);
        this.update({ queue: null, queuedAt: null, self: null, error: null, attempt: 0 });
        this.stopped = false;
        this.open();
        return;
      }
      if (message.code === 'SESSION_EXPIRED' || message.code === 'INVALID_PROTOCOL') {
        this.stop();
      }
      this.update({
        connection: 'error',
        error:
          message.code === 'SESSION_EXPIRED' && !this.view.room && this.searchTable
            ? 'Não foi possível renovar a sessão de convidado. Volte ao menu e tente novamente.'
            : onlineError(message.code),
      });
    } else if (message.type === 'replaced') {
      this.stopped = true;
      this.game?.setConnection(false);
      this.update({
        connection: 'replaced',
        error: 'Esta sessão foi aberta em outra aba. Apenas a conexão mais recente pode jogar.',
      });
      this.socket?.close();
    } else if (message.type === 'pong') {
      this.serverOffset = message.serverTime - performance.now();
    }
  }
  request(body: ClientBody): Promise<Ack> {
    if (this.view.connection !== 'online' || this.socket?.readyState !== WebSocket.OPEN)
      return Promise.reject(Error('Sem conexão com o servidor.'));
    if (this.pending.size >= 32)
      return Promise.reject(Error('Aguarde a confirmação dos comandos.'));
    const message = { ...body, v: 1, id: identifier() } as ClientMessage;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(message.id);
        this.game?.ack(message.id, false);
        reject(
          Error('Confirmação não recebida; solicite sincronização antes de tentar novamente.'),
        );
      }, 12000);
      this.pending.set(message.id, { message, resolve, reject, timer });
      this.socket!.send(JSON.stringify(message));
    });
  }
  fire(body: ClientBody): string | null {
    if (
      this.view.connection !== 'online' ||
      this.socket?.readyState !== WebSocket.OPEN ||
      this.socket.bufferedAmount > 65536
    )
      return null;
    const id = identifier();
    this.socket.send(JSON.stringify({ ...body, v: 1, id }));
    return id;
  }
  sync = () => {
    if (this.view.connection === 'online') {
      if (performance.now() - this.lastReceived > 1000) {
        // Drop the old socket before it can deliver a suspended page's obsolete backlog.
        const previous = this.socket;
        this.socket = null;
        previous?.close();
        this.game?.setConnection(false);
        this.open();
      } else this.fire({ type: 'sync' });
    } else if (!this.stopped && !this.socket) this.open();
  };
  dismissError = () => {
    if (this.view.connection === 'online') this.update({ error: null });
  };
  async leave() {
    await this.request({ type: 'leave' });
    this.wantedQueue = null;
    this.searchTable = null;
    this.write(ACTIVE, null);
  }
  cancel() {
    this.wantedQueue = null;
    this.searchTable = null;
    return this.request({ type: 'cancel' });
  }
  cancelLocalSearch() {
    // Only used before a queue/room has been acknowledged by the server.
    this.wantedQueue = null;
    this.searchTable = null;
    this.write(ACTIVE, null);
    this.stop();
  }
  clearSession() {
    this.stop();
    this.token = null;
    this.wantedQueue = null;
    this.searchTable = null;
    this.renewedSearchSession = false;
    this.readyRoom = null;
    this.write(TOKEN, null);
    this.write(ACTIVE, null);
    this.game = null;
    this.sessionId = null;
    this.update({
      connection: 'offline',
      queue: null,
      room: null,
      self: null,
      attempt: 0,
      error: null,
    });
  }
  stop() {
    this.stopped = true;
    if (this.retry) clearTimeout(this.retry);
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.retry = this.heartbeat = null;
    const socket = this.socket;
    this.socket = null;
    socket?.close();
    this.game?.setConnection(false);
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(Error('Conexão encerrada.'));
    }
    this.pending.clear();
    this.update({ connection: 'offline' });
  }
}
