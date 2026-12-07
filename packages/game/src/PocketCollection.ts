/** Tempos compartilhados pelo controlador, queda e calha; em segundos. */
export const POCKET_FALL_DURATION = 0.45;
export const POCKET_DROP_PROGRESS = 0.65;
export const COLLECTION_TRAVEL_DURATION = 0.75;
export const COLLECTION_SETTLE_DURATION = 0.2;

export interface PocketCapture {
  readonly sequence: number;
  readonly ballId: number;
  readonly pocketId: number;
  readonly capturedAt: number;
  returned: boolean;
}

export interface CollectedBall extends PocketCapture {
  readonly travelStart: number;
  readonly arrival: number;
  settled: boolean;
}

export interface CollectionSnapshot {
  time: number;
  sequence: number;
  captures: PocketCapture[];
  collected: CollectedBall[];
}

/** Histórico de apresentação, independente da contagem de grupos e das regras.
 * A branca é registrada, mas segue pelo retorno e nunca ocupa um lugar na calha.
 */
export class PocketCollection {
  time = 0;
  private sequence = 0;
  private captures: PocketCapture[] = [];
  private collected: CollectedBall[] = [];

  snapshot(): CollectionSnapshot {
    return structuredClone({
      time: this.time,
      sequence: this.sequence,
      captures: this.captures,
      collected: this.collected,
    });
  }
  restore(state: CollectionSnapshot): void {
    const copy = structuredClone(state);
    this.time = copy.time;
    this.sequence = copy.sequence;
    this.captures = copy.captures;
    this.collected = copy.collected;
  }

  get history(): readonly PocketCapture[] {
    return this.captures;
  }
  get balls(): readonly CollectedBall[] {
    return this.collected;
  }

  capture(ballId: number, pocketId: number): void {
    // A detecção pode ser consultada várias vezes, mas cada bola só entra uma vez.
    if (this.captures.some((c) => c.ballId === ballId && !c.returned)) return;
    const capture: PocketCapture = {
      sequence: ++this.sequence,
      ballId,
      pocketId,
      capturedAt: this.time,
      returned: false,
    };
    this.captures.push(capture);
    if (ballId === 0) return;
    const travelStart = this.time + POCKET_FALL_DURATION;
    const previous = this.collected.at(-1);
    this.collected.push({
      ...capture,
      travelStart,
      arrival: Math.max(travelStart + COLLECTION_TRAVEL_DURATION, (previous?.arrival ?? 0) + 0.14),
      settled: false,
    });
  }

  /** Contatos disparados uma única vez, inclusive se um quadro cruza vários eventos. */
  tick(dt: number): readonly CollectedBall[] {
    if (!Number.isFinite(dt) || dt <= 0) return [];
    this.time += dt;
    const arrivals: CollectedBall[] = [];
    for (const ball of this.collected) {
      if (ball.settled || this.time < ball.arrival) continue;
      ball.settled = true;
      arrivals.push(ball);
    }
    return arrivals;
  }

  returnBall(ballId: number): void {
    this.collected = this.collected.filter((ball) => ball.ballId !== ballId);
    for (let i = this.captures.length - 1; i >= 0; i--) {
      const capture = this.captures[i]!;
      if (capture.ballId !== ballId || capture.returned) continue;
      capture.returned = true;
      break;
    }
  }

  reset(): void {
    this.time = this.sequence = 0;
    this.captures = [];
    this.collected = [];
  }
}
