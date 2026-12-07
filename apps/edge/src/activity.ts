export const ACTIVITY_INTERVAL_MS = 30000;

/** Durable alarms keep the DO active while sockets/matches live in its Container.
 * WebSocket traffic alone is not a new DO invocation. Stop polling when idle.
 */
export class ActivityLease {
  constructor(
    private readonly storage: Pick<DurableObjectStorage, 'getAlarm' | 'setAlarm'>,
    private readonly active: () => Promise<boolean>,
    private readonly now = Date.now,
  ) {}

  async ensure(): Promise<void> {
    if ((await this.storage.getAlarm()) === null)
      await this.storage.setAlarm(this.now() + ACTIVITY_INTERVAL_MS);
  }

  async alarm(): Promise<void> {
    // Let the platform retry boundedly on probe failure; never keep an unhealthy
    // or empty server alive indefinitely with a self-renewing failure loop.
    if (await this.active()) await this.storage.setAlarm(this.now() + ACTIVITY_INTERVAL_MS);
  }
}
