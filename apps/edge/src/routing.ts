/** One lobby for all players: the Node server owns matchmaking and room isolation. */
export const LOBBY_INSTANCE = 'bar-pool-lobby-v1';

export interface EdgeEnv {
  ASSETS: Fetcher;
  MATCH_SERVER: DurableObjectNamespace;
  PUBLIC_ORIGIN: string;
}

export function publicOrigin(value: string): string {
  const url = new URL(value);
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  )
    throw Error('PUBLIC_ORIGIN must be an HTTPS origin without a path or credentials');
  return url.origin;
}

export function unavailable(): Response {
  return Response.json(
    { error: 'Servidor de partidas temporariamente indisponível. Tente novamente.' },
    { status: 503, headers: { 'Cache-Control': 'no-store', 'Retry-After': '3' } },
  );
}

export async function routeRequest(request: Request, env: EdgeEnv): Promise<Response> {
  const url = new URL(request.url);
  if (url.pathname !== '/multiplayer' && url.pathname !== '/healthz')
    return env.ASSETS.fetch(request);

  if (request.method !== 'GET')
    return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET' } });

  let origin: string;
  try {
    origin = publicOrigin(env.PUBLIC_ORIGIN);
  } catch {
    return unavailable();
  }
  if (url.origin !== origin) return new Response('Forbidden host', { status: 403 });

  if (url.pathname === '/multiplayer') {
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket')
      return new Response('WebSocket required', { status: 426 });
    if (request.headers.get('Origin') !== origin)
      return new Response('Forbidden origin', { status: 403 });
  }

  try {
    // Never choose a random/per-user container: that would split the shared queues.
    return await env.MATCH_SERVER.getByName(LOBBY_INSTANCE).fetch(request);
  } catch {
    console.error('Match server unavailable');
    return unavailable();
  }
}
