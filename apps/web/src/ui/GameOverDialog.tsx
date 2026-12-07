import type { GameView } from '../game/GameController';
import { PLAYER_NAMES } from '../game/messages';

export function GameOverDialog({
  winner,
  onAgain,
  playerNames,
  actionLabel,
}: {
  winner: GameView['winner'];
  onAgain(): void;
  playerNames?: readonly [string, string];
  actionLabel?: string;
}) {
  if (!winner) return null;
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-labelledby="over-title">
      <div className="sheet">
        <h2 id="over-title">{(playerNames ?? PLAYER_NAMES)[winner.player]} venceu</h2>
        <p>{winner.text}</p>
        <button type="button" className="primary" onClick={onAgain} autoFocus>
          {actionLabel ?? 'Jogar de novo'}
        </button>
      </div>
    </div>
  );
}
