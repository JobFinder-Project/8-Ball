import { createTopologyRack } from '@sinuca/core';
import { cabProfile } from '../../../../packages/game/src/cabProfiles';
import { GameController, type GameAudio } from './GameController';
import { secureBreakSeed } from './breakSeed';

export type CabGame = GameController & { readonly laboratory: { variant: string; seed: string } };
/** Explicit development-only entry point. Shared pure profiles, no Node imports. */
export function createCabGame(
  variant: string,
  audio?: GameAudio,
  random: () => number = Math.random,
  nextSeed: () => string = secureBreakSeed,
): CabGame {
  const profile = cabProfile(variant);
  let preparedSeed = '';
  const game = new GameController(
    audio,
    random,
    () => preparedSeed,
    profile.config,
    (table, shuffle) => {
      preparedSeed = nextSeed();
      return createTopologyRack(table, shuffle, preparedSeed, profile.rack).balls;
    },
  ) as CabGame;
  Object.defineProperty(game, 'laboratory', { get: () => ({ variant, seed: preparedSeed }) });
  return game;
}
