import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import { parseClientMessage, type ServerMessage } from '../../../packages/protocol/src';
import { RoomManager, type Connection, type ManagerOptions } from './manager';
import { ShotPool, type ShotExecutor } from './pool';
declare const __ENGINE_HASH__: string;
export const engineFingerprint =
  typeof __ENGINE_HASH__ === 'string' ? __ENGINE_HASH__ : 'development-source';
export interface ServerOptions extends ManagerOptions {
  host?: string;
  port?: number;
  origins?: string[];
  executor?: ShotExecutor;
  workerCount?: number;
  production?: boolean;
  staticRoot?: string;
  tickMs?: number;
}
export async function startServer(options: ServerOptions = {}) {
  const ranges: Record<string, [number | undefined, number, number]> = {
    port: [options.port ?? Number(process.env.PORT ?? 8080), 0, 65535],
    workerCount: [options.workerCount, 1, 32],
    graceMs: [options.graceMs, 1, 300000],
    preparationMs: [options.preparationMs, 1, 300000],
    retentionMs: [options.retentionMs, 1, 3600000],
    maxRooms: [options.maxRooms, 1, 100],
    maxSessions: [options.maxSessions, 2, 10000],
    maxRoomAgeMs: [options.maxRoomAgeMs, 1000, 86400000],
    tickMs: [options.tickMs, 20, 1000],
  };
  for (const [key, [value, min, max]] of Object.entries(ranges))
    if (value !== undefined && (!Number.isInteger(value) || value < min || value > max))
      throw Error(`Invalid ${key}: expected integer ${min}..${max}`);
  const production = options.production ?? process.env.NODE_ENV === 'production';
  const origins = options.origins ??
    process.env.ALLOWED_ORIGINS?.split(',').filter(Boolean) ?? [
      'http://localhost:5173',
      'http://127.0.0.1:5173',
      'http://localhost:8080',
      'http://127.0.0.1:8080',
    ];
  if (production && (!origins.length || origins.some((o) => !o.startsWith('https://'))))
    throw Error('Production requires explicit HTTPS ALLOWED_ORIGINS and a TLS/WSS reverse proxy');
  const pool =
    options.executor ?? new ShotPool(options.workerCount ?? Math.min(4, availableParallelism()));
  const manager = new RoomManager(pool, options),
    staticRoot = path.resolve(
      options.staticRoot ?? fileURLToPath(new URL('../../web/dist/', import.meta.url)),
    );
  const metrics = {
    sentBytes: 0,
    receivedBytes: 0,
    skippedStates: 0,
    closedSlow: 0,
    protocolErrors: 0,
    acceptedConnections: 0,
  };
  const server = createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    if (req.url === '/healthz') {
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          ok: true,
          instanceId: manager.instanceId,
          engineFingerprint,
          rooms: manager.rooms.size,
          activeRooms: [...manager.rooms.values()].filter((room) => room.status !== 'ended').length,
          connections: wss.clients.size,
          sessions: manager.sessions.size,
        }),
      );
      return;
    }
    try {
      const pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
      const file = path.resolve(staticRoot, '.' + (pathname === '/' ? '/index.html' : pathname));
      if (!file.startsWith(staticRoot + path.sep)) {
        res.writeHead(403);
        res.end();
        return;
      }
      const info = await stat(file);
      if (!info.isFile()) throw Error('Not a file');
      const mime: Record<string, string> = {
        '.html': 'text/html; charset=utf-8',
        '.js': 'text/javascript; charset=utf-8',
        '.css': 'text/css; charset=utf-8',
        '.wav': 'audio/wav',
        '.svg': 'image/svg+xml',
        '.json': 'application/json',
      };
      res.setHeader('Content-Type', mime[path.extname(file)] ?? 'application/octet-stream');
      res.end(await readFile(file));
    } catch {
      res.writeHead(404);
      res.end('Frontend indisponível; execute npm run build ou use o Vite.');
    }
  });
  const wss = new WebSocketServer({ noServer: true, maxPayload: 16384, perMessageDeflate: false });
  const ipBudget = new Map<string, { start: number; count: number }>();
  server.on('upgrade', (req, socket, head) => {
    const origin = req.headers.origin,
      ip = req.socket.remoteAddress ?? 'unknown',
      now = performance.now();
    if (
      req.url !== '/multiplayer' ||
      (origin ? !origins.includes(origin) : production) ||
      wss.clients.size >= 256
    ) {
      socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
      return;
    }
    const budget = ipBudget.get(ip);
    if (budget && now - budget.start < 60000) {
      if (++budget.count > 120) {
        socket.end('HTTP/1.1 429 Too Many Requests\r\n\r\n');
        return;
      }
    } else {
      if (!budget && ipBudget.size >= 2048) {
        for (const [key, value] of ipBudget) if (now - value.start > 60000) ipBudget.delete(key);
        if (ipBudget.size >= 2048) {
          socket.end('HTTP/1.1 429 Too Many Requests\r\n\r\n');
          return;
        }
      }
      ipBudget.set(ip, { start: now, count: 1 });
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  });
  const alive = new Map<WebSocket, boolean>();
  wss.on('connection', (ws) => {
    metrics.acceptedConnections++;
    alive.set(ws, true);
    let sid: string | null = null,
      windowStart = performance.now(),
      messages = 0;
    const authTimeout = setTimeout(() => {
      if (!sid) ws.close(4003, 'Authenticate first');
    }, 5000);
    const connection: Connection = {
      id: randomUUID(),
      eventCursor: 0,
      send(message: ServerMessage) {
        if (ws.readyState !== WebSocket.OPEN) return false;
        if (ws.bufferedAmount > 1048576) {
          metrics.closedSlow++;
          ws.close(1013, 'Slow client; reconnect for snapshot');
          return false;
        }
        if (message.type === 'state' && ws.bufferedAmount > 131072) {
          metrics.skippedStates++;
          return false;
        }
        const text = JSON.stringify(message);
        metrics.sentBytes += Buffer.byteLength(text);
        ws.send(text);
        return true;
      },
      close(code, reason) {
        ws.close(code, reason);
      },
    };
    ws.on('pong', () => alive.set(ws, true));
    ws.on('error', () => {});
    ws.on('message', (raw, binary) => {
      const now = performance.now();
      if (now - windowStart >= 1000) {
        windowStart = now;
        messages = 0;
      }
      if (++messages > 120) {
        ws.close(4008, 'Rate limit');
        return;
      }
      const body = Buffer.isBuffer(raw)
        ? raw
        : Array.isArray(raw)
          ? Buffer.concat(raw)
          : Buffer.from(raw);
      metrics.receivedBytes += body.byteLength;
      let parsed: unknown;
      try {
        parsed = JSON.parse(body.toString());
      } catch {
        parsed = null;
      }
      const message = binary ? null : parseClientMessage(parsed);
      if (!message) {
        metrics.protocolErrors++;
        connection.send({ v: 1, type: 'error', code: 'INVALID_PROTOCOL' });
        ws.close(4002, 'Invalid protocol');
        return;
      }
      if (!sid) {
        if (message.type !== 'hello') {
          connection.send({ v: 1, type: 'error', code: 'AUTH_REQUIRED' });
          return;
        }
        const session = manager.hello(connection, message.token);
        sid = session?.id ?? null;
        if (sid) clearTimeout(authTimeout);
      } else manager.handle(sid, connection, message);
    });
    ws.on('close', () => {
      clearTimeout(authTimeout);
      alive.delete(ws);
      if (sid) manager.disconnect(sid, connection);
    });
  });
  const ticker = setInterval(() => {
    manager.tick();
    manager.broadcastAll();
  }, options.tickMs ?? 40);
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!alive.get(ws)) {
        ws.terminate();
        continue;
      }
      alive.set(ws, false);
      ws.ping();
    }
  }, 10000);
  const port = options.port ?? Number(process.env.PORT ?? 8080),
    host = options.host ?? process.env.HOST ?? '127.0.0.1';
  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, host, () => {
        server.off('error', reject);
        resolve();
      });
    });
  } catch (error) {
    clearInterval(ticker);
    clearInterval(heartbeat);
    await pool.close?.();
    throw error;
  }
  const address = server.address();
  if (!address || typeof address === 'string') throw Error('Invalid address');
  return {
    server,
    wss,
    manager,
    pool,
    metrics,
    port: address.port,
    host,
    async close() {
      clearInterval(ticker);
      clearInterval(heartbeat);
      manager.shutdown();
      for (const ws of wss.clients) ws.close(1012, 'Server restart; no forfeit');
      const force = setTimeout(() => {
        for (const ws of wss.clients) ws.terminate();
      }, 1000);
      force.unref();
      await Promise.all([
        pool.close?.(),
        new Promise<void>((resolve) => server.close(() => resolve())),
      ]);
      clearTimeout(force);
      wss.close();
    },
  };
}
