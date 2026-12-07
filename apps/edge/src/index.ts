import { DurableObject } from 'cloudflare:workers';
import { INACTIVITY_TIMEOUT_MS, MatchBackend } from './backend';
import { routeRequest, type EdgeEnv } from './routing';

export class MatchContainer extends DurableObject<EdgeEnv> {
  private readonly backend: MatchBackend;

  constructor(ctx: DurableObjectState, env: EdgeEnv) {
    super(ctx, env);
    const container = ctx.container;
    if (!container) throw Error('MatchContainer requires a Container binding');
    if (container.running)
      void ctx.blockConcurrencyWhile(() => container.setInactivityTimeout(INACTIVITY_TIMEOUT_MS));
    this.backend = new MatchBackend(container, env.PUBLIC_ORIGIN, (ms) => scheduler.wait(ms));
  }

  override fetch(request: Request): Promise<Response> {
    return this.backend.fetch(request);
  }
}

export default { fetch: routeRequest } satisfies ExportedHandler<EdgeEnv>;
