import { useEffect, useMemo, useState } from 'react';
import { SoundEngine } from './audio/SoundEngine';
import { GameController } from './game/GameController';
import { useGameView } from './game/useGameView';
import { enterLandscape, useIsPortrait } from './game/useOrientation';
import { bindKeyboard } from './input/keyboard';
import { FineAim } from './ui/FineAim';
import { GameOverDialog } from './ui/GameOverDialog';
import { Hud } from './ui/Hud';
import { PowerBar } from './ui/PowerBar';
import { SpinControl } from './ui/SpinControl';
import { TableView, type TablePlacement } from './ui/TableView';
import { Toast } from './ui/Toast';
import { CollectionTray } from './ui/CollectionTray';

export function App({
  createGame,
  onExit,
  onAction,
  actionLabel,
  playerNames,
  muted = false,
}: {
  createGame?: (sound: SoundEngine) => GameController;
  onExit?: () => void;
  onAction?: () => void;
  actionLabel?: string;
  playerNames?: readonly [string, string];
  muted?: boolean;
} = {}) {
  const sound = useMemo(() => new SoundEngine(), []);
  const game = useMemo(
    () => (createGame ? createGame(sound) : new GameController(sound)),
    [sound, createGame],
  );
  const view = useGameView(game);
  const portrait = useIsPortrait();
  const [tablePlacement, setTablePlacement] = useState<TablePlacement | null>(null);
  const [orientationNotice, setOrientationNotice] = useState(false);

  useEffect(() => {
    void sound.preload();
    const unlock = () => sound.unlock();
    window.addEventListener('keydown', unlock, true);
    return () => {
      window.removeEventListener('keydown', unlock, true);
      sound.dispose();
    };
  }, [sound]);

  const newGame = () => {
    if (onAction) {
      onAction();
      return;
    }
    sound.reset();
    game.newGame();
  };

  useEffect(() => {
    sound.muted = muted;
  }, [sound, muted]);

  useEffect(
    () => bindKeyboard(game, () => game.paused || game.recovering || view.winner !== null),
    [game, view.winner],
  );

  return (
    <div
      className={`app${portrait ? ' portrait' : ''}`}
      onPointerDownCapture={() => sound.unlock()}
    >
      <Hud
        view={view}
        onNewGame={newGame}
        onExit={onExit}
        actionLabel={actionLabel}
        playerNames={playerNames}
        onLandscape={() => void enterLandscape().then((ok) => setOrientationNotice(!ok))}
      />
      <main className="stage">
        <div className="controls-left">
          <SpinControl game={game} spin={view.spin} />
          <span className="label">Mira fina</span>
          <FineAim game={game} vertical={!portrait} />
        </div>
        <div className="table-area">
          <TableView
            game={game}
            onInteract={() => sound.unlock()}
            onPlacement={setTablePlacement}
          />
          <div className="vignette" aria-hidden />
          {view.prompt && <div className="prompt">{view.prompt}</div>}
          <Toast toast={view.toast} />
        </div>
        <div className="controls-right">
          <span className="label">Força</span>
          <PowerBar game={game} power={view.power} vertical={!portrait} />
        </div>
        {tablePlacement && (
          <CollectionTray game={game} collected={view.collected} placement={tablePlacement} />
        )}
      </main>
      {orientationNotice && (
        <div className="orientation-notice" role="status">
          Ative a rotação automática do aparelho para girar a tela neste navegador.
          <button
            onClick={() => setOrientationNotice(false)}
            aria-label="Fechar aviso de orientação"
          >
            ×
          </button>
        </div>
      )}
      <GameOverDialog
        winner={view.winner}
        onAgain={newGame}
        playerNames={playerNames}
        actionLabel={actionLabel}
      />
    </div>
  );
}
