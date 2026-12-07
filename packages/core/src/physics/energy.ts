import type { Ball } from '../ball';

/** Energia cinética por unidade de massa (mm²/s²), incluindo os três eixos. */
export const ballKineticEnergy = (b: Ball): number =>
  0.5 * (b.vx * b.vx + b.vy * b.vy) + 0.2 * (b.ux * b.ux + b.uy * b.uy + b.side * b.side);
export const kineticEnergy = (balls: readonly Ball[]): number =>
  balls.reduce((s, b) => s + (b.active ? ballKineticEnergy(b) : 0), 0);

/** Same per-mass units as kineticEnergy. The current model is planar: Ug=0. */
export function energyState(balls: readonly Ball[], elastic = 0) {
  let translation = 0;
  let rotation = 0;
  for (const b of balls) {
    if (!b.active) continue;
    translation += 0.5 * (b.vx * b.vx + b.vy * b.vy);
    rotation += 0.2 * (b.ux * b.ux + b.uy * b.uy + b.side * b.side);
  }
  return { translation, rotation, elastic, potential: 0, total: translation + rotation + elastic };
}

export interface EnergyLedgerSample {
  start: number;
  end: number;
  before: ReturnType<typeof energyState>;
  after: ReturnType<typeof energyState>;
  /** Cue work is outside step(); selected deferred spin is measured here. */
  cueEffectWork: number;
  externalWork: number;
  normalDissipation: number;
  tangentialDissipation: number;
  clothDissipation: number;
  cushionDissipation: number;
  /** Impulsive contacts outside the compliant window, not counted again in Dn/Dt. */
  rigidDissipation: number;
  capturedEnergy: number;
  correctionWork: number;
  numericalResidual: number;
}
