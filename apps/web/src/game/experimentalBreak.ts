import { createMicroRack, type BreakPhysicsConfig } from '@sinuca/core';
import { GameController, type GameAudio } from './GameController';
import { secureBreakSeed } from './breakSeed';

/** Diagnostic V17-hunt, not approved. Loaded only by an explicit development URL. */
export const DIAGNOSTIC_BREAK: Readonly<Partial<BreakPhysicsConfig>> = Object.freeze({
  deformable: true,
  restitutionVariation: 0.03,
  stiffnessVariation: 0.025,
  ballFriction: 0.05,
  frictionVariation: 0.15,
  contactModel: Object.freeze({
    damping: 'global',
    youngPa: 10.5e9,
    poisson: 0.3,
    allowCushions: true,
  }),
});
export function createDiagnosticGame(
  audio?: GameAudio,
  random: () => number = Math.random,
  nextSeed: () => string = secureBreakSeed,
) {
  let preparedSeed = '';
  // Physical and rendered gaps share one prepared seed. Context is still only
  // installed on a valid break; cancellation/timeout do not regenerate the rack.
  return new GameController(
    audio,
    random,
    () => preparedSeed,
    DIAGNOSTIC_BREAK,
    (table, shuffle) => {
      preparedSeed = nextSeed();
      return createMicroRack(table, shuffle, preparedSeed, 0.05);
    },
  );
}
