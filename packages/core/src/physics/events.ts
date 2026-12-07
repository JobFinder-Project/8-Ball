import type { Ball } from '../ball';
import type { Pocket } from '../table/types';
import type { EnergyLedgerSample } from './energy';

/** Laboratory units: mm, s, energy/mass (mm²/s²), impulse/mass (mm/s). */
export interface ContactTrace {
  time: number;
  solver: 'isolated' | 'cluster' | 'cushion' | 'compliant';
  iterations: number;
  attempts: number;
  residual: number;
  energyBefore: number;
  energyAfter: number;
  duration?: number;
  maxPenetration?: number;
  contacts: {
    a: number;
    b: number | null;
    surface?: readonly number[];
    nx: number;
    ny: number;
    approach: number;
    slip: number;
    normalImpulse: number;
    tangentImpulse: number;
    restitution: number;
    friction: number;
    target: number;
  }[];
}

/** Ganchos opcionais disparados durante a simulação (som, regras, replays). */
export interface SimulationEvents {
  /** Inert diagnostic hooks. One record per solve, never per PGS iteration. */
  diagnosticTime?: number;
  /** Opt-in dense state snapshots; otherwise samples contain scalar diagnostics only. */
  compliantStateSamples?: boolean;
  onCompliantBoundary?(sample: {
    phase: 'start' | 'end';
    time: number;
    balls: Ball[];
    beforeEffect?: Ball[];
    kinetic: number;
    elastic: number;
  }): void;
  onContactTrace?(trace: ContactTrace): void;
  /** Called before velocities are cleared. Capture is quantized to the end of the step. */
  onCaptureTrace?(ball: Ball, pocket: Pocket, time: number): void;
  onCompliantSample?(sample: {
    time: number;
    kinetic: number;
    elastic: number;
    maxPenetration: number;
    contacts: number;
    step: number;
    normalDissipation?: number;
    tangentialDissipation?: number;
    balls?: Pick<Ball, 'id' | 'x' | 'y' | 'vx' | 'vy' | 'ux' | 'uy' | 'side' | 'active'>[];
  }): void;
  /** Additive energy ledger, unlike the historical overlapping contact callbacks. */
  onEnergyLedger?(sample: EnergyLedgerSample): void;
  onBallContact?(a: Ball, b: Ball, impactSpeed: number): void;
  onCushionContact?(ball: Ball, impactSpeed: number): void;
  onPocket?(ball: Ball, pocket: Pocket): void;
  /** Instrumentação opcional; contatos incluem a ativação casual reportada separadamente. */
  onEnergyChange?(
    source: 'cloth' | 'ball' | 'cushion' | 'pocket' | 'cue-effect',
    delta: number,
  ): void;
}

/** Failed experimental steps must not leak sound/rule/diagnostic events.
 * Ball arguments are event-time snapshots in this explicit laboratory mode.
 */
export function bufferedEvents(source: SimulationEvents) {
  const queue: (() => void)[] = [];
  const events: SimulationEvents = {
    diagnosticTime: source.diagnosticTime,
    compliantStateSamples: source.compliantStateSamples,
  };
  if (source.onCompliantBoundary)
    events.onCompliantBoundary = (sample) => queue.push(() => source.onCompliantBoundary!(sample));
  if (source.onBallContact)
    events.onBallContact = (a, b, speed) => {
      const aa = structuredClone(a),
        bb = structuredClone(b);
      queue.push(() => source.onBallContact!(aa, bb, speed));
    };
  if (source.onCushionContact)
    events.onCushionContact = (b, speed) => {
      const snapshot = structuredClone(b);
      queue.push(() => source.onCushionContact!(snapshot, speed));
    };
  if (source.onPocket)
    events.onPocket = (b, p) => {
      const snapshot = structuredClone(b);
      queue.push(() => source.onPocket!(snapshot, p));
    };
  if (source.onCaptureTrace)
    events.onCaptureTrace = (b, p, time) => {
      const snapshot = structuredClone(b);
      queue.push(() => source.onCaptureTrace!(snapshot, p, time));
    };
  if (source.onContactTrace)
    events.onContactTrace = (trace) => {
      const snapshot = structuredClone(trace);
      queue.push(() => source.onContactTrace!(snapshot));
    };
  if (source.onCompliantSample)
    events.onCompliantSample = (sample) => {
      const snapshot = { ...sample };
      queue.push(() => source.onCompliantSample!(snapshot));
    };
  if (source.onEnergyChange)
    events.onEnergyChange = (kind, delta) => queue.push(() => source.onEnergyChange!(kind, delta));
  if (source.onEnergyLedger)
    events.onEnergyLedger = (sample) => queue.push(() => source.onEnergyLedger!(sample));
  return {
    events,
    flush() {
      for (const callback of queue) callback();
    },
  };
}
