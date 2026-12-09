import { TABLES, type TableId } from '../../../../packages/game/src/tables';
import type { BreakProfileId } from '../../../../packages/game/src/breakProfiles';
import { GameController, type GameAudio } from './GameController';
import { secureBreakSeed } from './breakSeed';

/** Menu adapter: keep table/profile/replay together through game creation. */
export function createOfflineGame(
  table: TableId,
  audio?: GameAudio,
  profile: BreakProfileId = 'standard',
  nextSeed = secureBreakSeed,
) {
  return new GameController(audio, undefined, undefined, false, undefined, TABLES[table].spec, {
    profile,
    nextSeed,
  });
}
