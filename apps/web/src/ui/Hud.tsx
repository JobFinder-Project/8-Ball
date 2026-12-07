import type { GameView } from '../game/GameController';
import { PlayerCard } from './PlayerCard';

interface Props {
  view: GameView;
  onNewGame(): void;
  onExit?: () => void;
  actionLabel?: string;
  playerNames?: readonly [string, string];
  onLandscape?: () => void;
}

export function Hud({ view, onNewGame, onExit, actionLabel, playerNames, onLandscape }: Props) {
  return (
    <header className="hud">
      <PlayerCard player={0} view={view} name={playerNames?.[0]} />
      <div className="hud-center">
        <div className="brand">
          SINUCA <b>8</b>
        </div>
        <div className="hud-buttons">
          <button type="button" onClick={onNewGame}>
            {actionLabel ?? 'Nova partida'}
          </button>
          {onExit && (
            <button type="button" onClick={onExit}>
              Menu
            </button>
          )}
          {onLandscape && (
            <button className="landscape-button" type="button" onClick={onLandscape}>
              Tela cheia
            </button>
          )}
        </div>
      </div>
      <PlayerCard player={1} view={view} name={playerNames?.[1]} />
    </header>
  );
}
