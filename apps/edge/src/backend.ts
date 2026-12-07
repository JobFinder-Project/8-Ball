import { publicOrigin } from './routing';

export const INACTIVITY_TIMEOUT_MS = 2 * 60 * 1000;
const PORT = 8080;

type Runtime = Pick<
  Container,
  'running' | 'images' | 'start' | 'setInactivityTimeout' | 'getTcpPort'
>;

/** Lifecycle only. Physics and match state remain in the unchanged Node server. */
export class MatchBackend {
  private starting: Promise<void> | null = null;
  private ready = false;

  constructor(
    private readonly runtime: Runtime,
    private readonly origin: string,
    private readonly wait: (milliseconds: number) => Promise<void>,
  ) {}

  /** Probe an existing process only: an alarm must never resurrect an idle server. */
  async hasActivity(): Promise<boolean> {
    if (!this.runtime.running) return false;
    const response = await this.runtime.getTcpPort(PORT).fetch('http://container/healthz', {
      signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw Error('Activity probe failed');
    }
    const health = (await response.json()) as { connections?: number; activeRooms?: number };
    if (!Number.isInteger(health.connections) || !Number.isInteger(health.activeRooms))
      throw Error('Invalid activity probe');
    return health.connections! > 0 || health.activeRooms! > 0;
  }

  async fetch(request: Request): Promise<Response> {
    if (!this.ready || !this.runtime.running) {
      this.starting ??= this.startAndWait().finally(() => {
        this.starting = null;
      });
      await this.starting;
    }
    const url = new URL(request.url);
    url.protocol = 'http:';
    url.host = 'container';
    const forwarded = new Request(url, request);
    forwarded.headers.delete('host');
    try {
      // Returning the actual response preserves status 101 and its WebSocket.
      return await this.runtime.getTcpPort(PORT).fetch(forwarded);
    } catch (error) {
      // Recheck readiness on the next connection; never replay a request here.
      this.ready = false;
      throw error;
    }
  }

  private async startAndWait(): Promise<void> {
    this.ready = false;
    const origin = publicOrigin(this.origin);
    if (!this.runtime.running) {
      this.runtime.start({
        image: this.runtime.images.base,
        instance: 'basic',
        enableInternet: false,
        env: {
          NODE_ENV: 'production',
          HOST: '0.0.0.0',
          PORT: String(PORT),
          WORKERS: '1',
          ALLOWED_ORIGINS: origin,
          RECONNECT_GRACE_MS: '30000',
        },
      });
    }
    await this.runtime.setInactivityTimeout(INACTIVITY_TIMEOUT_MS);
    const port = this.runtime.getTcpPort(PORT);
    // Startup is bounded, shared by concurrent arrivals, and retryable on failure.
    for (let attempt = 0; attempt < 40; attempt++) {
      try {
        const response = await port.fetch('http://container/healthz', {
          signal: AbortSignal.timeout(1000),
        });
        await response.body?.cancel();
        if (response.ok) {
          this.ready = true;
          return;
        }
      } catch {
        // The process may not be listening yet; this is not a physics failure.
      }
      if (attempt < 39) await this.wait(250);
    }
    throw Error('Match server readiness timeout');
  }
}
