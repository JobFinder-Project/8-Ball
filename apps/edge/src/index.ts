import { DurableObject } from 'cloudflare:workers';
import { INACTIVITY_TIMEOUT_MS, MatchBackend } from './backend';
import { routeRequest, type EdgeEnv } from './routing';
import { ActivityLease } from './activity';

export class MatchContainer extends DurableObject<EdgeEnv> {
  private readonly backend: MatchBackend;
  private readonly activity: ActivityLease;

  constructor(ctx: DurableObjectState, env: EdgeEnv) {
    super(ctx, env);
    const container = ctx.container;
    if (!container) throw Error('MatchContainer requires a Container binding');
    this.backend = new MatchBackend(container, env.PUBLIC_ORIGIN, (ms) => scheduler.wait(ms));
    this.activity = new ActivityLease(ctx.storage, () => this.backend.hasActivity());
    if (container.running)
      void ctx.blockConcurrencyWhile(async () => {
        await container.setInactivityTimeout(INACTIVITY_TIMEOUT_MS);
      });
  }

  override async fetch(request: Request): Promise<Response> {
    // Arm before forwarding the upgrade, including cold starts and failed arrivals.
    await this.activity.ensure();
    const response = await this.backend.fetch(request);
    await this.activity.ensure();
    return response;
  }

  override alarm(): Promise<void> {
    return this.activity.alarm();
  }
}

export default { fetch: routeRequest } satisfies ExportedHandler<EdgeEnv>;
