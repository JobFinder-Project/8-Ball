import type { GameController } from './GameController';
/** Timer scheduling is only a wakeup. Monotonic elapsed time is never discarded. */
export class OfflineClock {
  private epoch: number;
  private previous: number;
  private debt = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;
  constructor(
    private readonly game: GameController,
    private readonly now = () => performance.now(),
    private readonly onRecovery = (value: boolean) => {
      game.setRecovering(value);
    },
  ) {
    this.previous = now();
    this.epoch = game.epoch;
  }
  get pendingSeconds() {
    return this.debt;
  }
  account(): void {
    const t = this.now();
    if (this.game.epoch !== this.epoch) {
      this.epoch = this.game.epoch;
      this.debt = 0;
    } else this.debt += Math.max(0, t - this.previous) / 1000;
    this.previous = t;
  }
  drain(budgetMs = 8): void {
    this.account();
    const began = this.now();
    let iterations = 0;
    if (this.debt > 0.25) this.onRecovery(true);
    while (this.debt >= 0.001 && !this.disposed) {
      // Aiming has no physical motion: skip to exact rule deadlines, never across one.
      const quantum =
        this.game.phase === 'rolling'
          ? 0.001
          : Math.min(
              this.debt,
              this.game.phase === 'aiming' && !this.game.paused
                ? Math.max(0.001, this.game.clock)
                : this.debt,
            );
      this.game.tick(quantum);
      this.debt = Math.max(0, this.debt - quantum);
      if (++iterations % 16 === 0 && this.now() - began >= budgetMs) break;
    }
    if (this.debt < 0.001) this.onRecovery(false);
  }
  private pump = () => {
    if (this.disposed) return;
    this.drain(this.debt > 0.25 ? 24 : 8);
    this.timer = setTimeout(this.pump, this.debt >= 0.001 ? 0 : 8);
  };
  private wake = () => {
    if (this.timer) clearTimeout(this.timer);
    this.pump();
  };
  start(): () => void {
    this.pump();
    document.addEventListener('visibilitychange', this.wake);
    return () => this.dispose();
  }
  dispose(): void {
    this.disposed = true;
    if (this.timer) clearTimeout(this.timer);
    document.removeEventListener('visibilitychange', this.wake);
    this.onRecovery(false);
  }
}
