import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseConfigFileTextToJson } from 'typescript';
import { INACTIVITY_TIMEOUT_MS, MatchBackend } from '../src/backend';
import { LOBBY_INSTANCE, publicOrigin, routeRequest, type EdgeEnv } from '../src/routing';

const ORIGIN = 'https://ballpool.barpool.workers.dev';
const request = (path = '/multiplayer', headers: Record<string, string> = {}) =>
  new Request(ORIGIN + path, {
    headers: { Upgrade: 'websocket', Origin: ORIGIN, ...headers },
  });

function environment() {
  const assets = vi.fn(async () => new Response('frontend'));
  const backend = vi.fn(async () => new Response('backend'));
  const getByName = vi.fn((_name: string) => ({ fetch: backend }));
  const env = {
    ASSETS: { fetch: assets },
    MATCH_SERVER: { getByName },
    PUBLIC_ORIGIN: ORIGIN,
  } as unknown as EdgeEnv;
  return { env, assets, backend, getByName };
}

describe('Cloudflare gateway', () => {
  it.each(['/', '/assets/app.js', '/unknown', '/multiplayer/other'])(
    'serve %s como estático sem acordar o servidor',
    async (path) => {
      const h = environment();
      expect(await (await routeRequest(new Request(ORIGIN + path), h.env)).text()).toBe('frontend');
      expect(h.getByName).not.toHaveBeenCalled();
    },
  );

  it('encaminha todos os jogadores e a saúde para uma única instância', async () => {
    const h = environment();
    for (const path of ['/multiplayer', '/multiplayer', '/healthz'])
      await routeRequest(request(path), h.env);
    expect(h.getByName.mock.calls).toEqual([[LOBBY_INSTANCE], [LOBBY_INSTANCE], [LOBBY_INSTANCE]]);
    expect(h.assets).not.toHaveBeenCalled();
  });

  it('preserva a resposta de upgrade em vez de recriá-la ou ler seu corpo', async () => {
    const h = environment();
    const upgrade = { status: 101, webSocket: { accept: vi.fn() } } as unknown as Response;
    h.backend.mockResolvedValue(upgrade);
    expect(await routeRequest(request(), h.env)).toBe(upgrade);
  });

  it.each(['https://attacker.example', 'null', ORIGIN + '.attacker.example'])(
    'bloqueia a origem %s antes de acessar o Container',
    async (origin) => {
      const h = environment();
      expect((await routeRequest(request('/multiplayer', { Origin: origin }), h.env)).status).toBe(
        403,
      );
      expect(h.getByName).not.toHaveBeenCalled();
    },
  );

  it('bloqueia upgrades sem Origin, hosts incorretos e GET sem upgrade', async () => {
    const h = environment();
    const noOrigin = request();
    noOrigin.headers.delete('Origin');
    expect((await routeRequest(noOrigin, h.env)).status).toBe(403);
    const wrongHost = new Request('https://another.workers.dev/healthz');
    expect((await routeRequest(wrongHost, h.env)).status).toBe(403);
    expect((await routeRequest(new Request(ORIGIN + '/multiplayer'), h.env)).status).toBe(426);
    expect(h.getByName).not.toHaveBeenCalled();
  });

  it.each(['/healthz', '/multiplayer'])('rejeita POST em %s', async (path) => {
    const h = environment();
    const response = await routeRequest(new Request(ORIGIN + path, { method: 'POST' }), h.env);
    expect(response.status).toBe(405);
    expect(response.headers.get('Allow')).toBe('GET');
    expect(h.getByName).not.toHaveBeenCalled();
  });

  it('retorna erro transitório sem cache quando não há backend ou configuração válida', async () => {
    const h = environment();
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      h.backend.mockRejectedValue(Error('Internal error with private diagnostics'));
      const response = await routeRequest(request(), h.env);
      expect(response.status).toBe(503);
      expect(response.headers.get('Retry-After')).toBe('3');
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      expect(await response.text()).not.toContain('private diagnostics');
      h.env.PUBLIC_ORIGIN = 'http://invalid.example';
      h.getByName.mockClear();
      expect((await routeRequest(request(), h.env)).status).toBe(503);
      expect(h.getByName).not.toHaveBeenCalled();
    } finally {
      log.mockRestore();
    }
  });

  it.each([
    'http://ballpool.barpool.workers.dev',
    ORIGIN + '/path',
    ORIGIN + '?token=x',
    ORIGIN + '#hash',
    'https://user:password@ballpool.barpool.workers.dev',
    'not a URL',
  ])('rejeita configuração insegura %s', (value) => {
    expect(() => publicOrigin(value)).toThrow();
  });
});

function runtime() {
  const fetch = vi.fn(
    async (_request: RequestInfo | URL, _init?: RequestInit) => new Response('ok'),
  );
  const r = {
    running: false,
    images: { base: 'cloudflare-registry/test@sha256:pinned' },
    start: vi.fn(() => {
      r.running = true;
    }),
    setInactivityTimeout: vi.fn(async () => {}),
    getTcpPort: vi.fn(() => ({ fetch })),
  };
  const wait = vi.fn(async (_ms: number) => {});
  const backend = new MatchBackend(r as unknown as Container, ORIGIN, wait);
  return { r, fetch, wait, backend };
}

describe('ciclo do Container', () => {
  it('inicia Node em produção, sem internet externa, com origem e limite de inatividade', async () => {
    const h = runtime();
    await h.backend.fetch(request());
    expect(h.r.start).toHaveBeenCalledWith({
      image: h.r.images.base,
      instance: 'basic',
      enableInternet: false,
      env: {
        NODE_ENV: 'production',
        HOST: '0.0.0.0',
        PORT: '8080',
        WORKERS: '1',
        ALLOWED_ORIGINS: ORIGIN,
        RECONNECT_GRACE_MS: '30000',
      },
    });
    expect(h.r.setInactivityTimeout).toHaveBeenCalledWith(INACTIVITY_TIMEOUT_MS);
    expect(h.r.getTcpPort).toHaveBeenCalledWith(8080);
    const forwarded = h.fetch.mock.calls[1]![0] as unknown as Request;
    expect(forwarded.url).toBe('http://container/multiplayer');
    expect(forwarded.headers.get('Origin')).toBe(ORIGIN);
    expect(forwarded.headers.get('Upgrade')).toBe('websocket');
    expect(forwarded.headers.has('Host')).toBe(false);
  });

  it('compartilha a inicialização entre chegadas simultâneas sem duplicar o processo', async () => {
    const h = runtime();
    await Promise.all([h.backend.fetch(request()), h.backend.fetch(request())]);
    expect(h.r.start).toHaveBeenCalledTimes(1);
    expect(h.fetch).toHaveBeenCalledTimes(3); // one readiness probe + two upgrades
  });

  it('não reinicia uma instância já ativa e não repete health checks por conexão', async () => {
    const h = runtime();
    h.r.running = true;
    await h.backend.fetch(request());
    await h.backend.fetch(request());
    expect(h.r.start).not.toHaveBeenCalled();
    expect(h.fetch).toHaveBeenCalledTimes(3);
  });

  it('espera a porta ficar pronta, cancela corpos e preserva a resposta de upgrade', async () => {
    const h = runtime();
    const probe = new Response('healthy');
    const upgrade = { status: 101, webSocket: {} } as unknown as Response;
    h.fetch
      .mockRejectedValueOnce(Error('not listening'))
      .mockResolvedValueOnce(probe)
      .mockResolvedValueOnce(upgrade);
    expect(await h.backend.fetch(request())).toBe(upgrade);
    expect(probe.body?.locked).toBe(false);
    expect(h.wait).toHaveBeenCalledWith(250);
  });

  it('limita tentativas e permite uma nova inicialização após falhar', async () => {
    const h = runtime();
    h.fetch.mockRejectedValue(Error('not ready'));
    await expect(h.backend.fetch(request())).rejects.toThrow('readiness timeout');
    expect(h.fetch).toHaveBeenCalledTimes(40);
    expect(h.wait).toHaveBeenCalledTimes(39);
    h.fetch.mockResolvedValue(new Response('ready'));
    await expect(h.backend.fetch(request())).resolves.toBeInstanceOf(Response);
    expect(h.r.start).toHaveBeenCalledTimes(1);
  });

  it('não repete o upgrade se o proxy falha e revalida na próxima conexão', async () => {
    const h = runtime();
    h.fetch
      .mockResolvedValueOnce(new Response('ready'))
      .mockRejectedValueOnce(Error('upstream down'));
    await expect(h.backend.fetch(request())).rejects.toThrow('upstream down');
    expect(h.fetch).toHaveBeenCalledTimes(2);
    h.fetch.mockResolvedValue(new Response('ready'));
    await h.backend.fetch(request());
    expect(h.fetch).toHaveBeenCalledTimes(4);
  });

  it('recomeça depois que a instância dorme sem reaproveitar prontidão antiga', async () => {
    const h = runtime();
    await h.backend.fetch(request());
    h.r.running = false;
    await h.backend.fetch(request());
    expect(h.r.start).toHaveBeenCalledTimes(2);
    expect(h.fetch).toHaveBeenCalledTimes(4);
  });
});

describe('configuração versionada', () => {
  it('mantém o instalador do Docker e do CI alinhado sem migrar Vite/Vitest do jogo', () => {
    const root = (file: string) =>
      readFileSync(new URL('../../../' + file, import.meta.url), 'utf8');
    const manifest = JSON.parse(root('package.json'));
    const lock = JSON.parse(root('package-lock.json'));
    expect(manifest.packageManager).toBe('npm@10.9.2');
    expect(root('.node-version').trim()).toBe('24');
    expect(root('deploy/Dockerfile.multiplayer')).toContain('npx --yes npm@10.9.2 ci');
    expect(root('.github/workflows/ci.yml')).toContain('node-version-file: .node-version');
    expect(root('.github/workflows/ci.yml')).toContain('npm install --global npm@10.9.2');
    expect(lock.packages['node_modules/vite'].version).toMatch(/^5\./);
    expect(lock.packages['node_modules/vitest'].version).toMatch(/^2\./);
  });

  it('configura um backend, roteado pelo singleton, e mantém frontend e socket na mesma origem', () => {
    const config = parseConfigFileTextToJson(
      'wrangler.jsonc',
      readFileSync(new URL('../../../wrangler.jsonc', import.meta.url), 'utf8'),
    ).config;
    expect(config.name).toBe('ballpool');
    expect(config.vars.PUBLIC_ORIGIN).toBe(ORIGIN);
    expect(config.assets.directory).toBe('./apps/web/dist');
    expect(config.assets.run_worker_first).toEqual(['/multiplayer', '/healthz']);
    expect(config.preview_urls).toBe(false);
    expect(config.containers).toHaveLength(1);
    expect(config.containers[0].scheduling_policy).toBe('durable_object');
    // The current policy does not support max_instances; the fixed DO name bounds routing.
    expect(config.containers[0]).not.toHaveProperty('max_instances');
    expect(config.containers[0].images.base.build_context).toBe('.');
    expect(config.containers[0].images.base.dockerfile).toBe('./deploy/Dockerfile.multiplayer');
  });
});
