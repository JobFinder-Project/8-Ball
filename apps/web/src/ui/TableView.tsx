import { useEffect, useRef } from 'react';
import type { GameController } from '../game/GameController';
import { TablePointer } from '../input/TablePointer';
import { SceneRenderer, type TableScreenBounds } from '../render/SceneRenderer';
import { OfflineClock } from '../game/OfflineClock';
import { isPortrait } from '../game/useOrientation';

export interface TablePlacement extends TableScreenBounds {
  /** Espaço livre entre os controles à esquerda e a madeira, em pixels. */
  leftSpace: number;
}

/** Monta a cena; desenho, relógio offline e estado remoto têm ciclos independentes. */
export function TableView({
  game,
  onInteract,
  onPlacement,
}: {
  game: GameController;
  onInteract(): void;
  onPlacement?(placement: TablePlacement): void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const interact = useRef(onInteract);
  interact.current = onInteract;
  const placement = useRef(onPlacement);
  placement.current = onPlacement;

  useEffect(() => {
    const el = host.current!;
    const scene = new SceneRenderer(el, game);
    const pointer = new TablePointer(game, scene, () => interact.current());
    const fit = () => {
      const stage = el.closest('.stage') as HTMLElement;
      if (!stage) {
        scene.resize(el.clientWidth, el.clientHeight, 0, isPortrait());
        return;
      }
      const hostRect = el.getBoundingClientRect(),
        stageRect = stage.getBoundingClientRect();
      const controls = stage.querySelector('.controls-left')?.getBoundingClientRect();
      const besideControls = controls && controls.top < hostRect.bottom - 1;
      scene.resize(
        el.clientWidth,
        el.clientHeight,
        besideControls ? Math.max(0, hostRect.left - controls.right) : 0,
        isPortrait(),
      );
      if (!placement.current) return;
      const bounds = scene.screenBounds();
      const offsetX = hostRect.left - stageRect.left,
        offsetY = hostRect.top - stageRect.top;
      placement.current?.({
        left: bounds.left + offsetX,
        right: bounds.right + offsetX,
        top: bounds.top + offsetY,
        bottom: bounds.bottom + offsetY,
        leftSpace:
          hostRect.left +
          bounds.left -
          (!controls || controls.top >= hostRect.bottom - 1 ? stageRect.left : controls.right),
      });
    };
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    fit();

    let raf = 0;
    const stopClock = game.networkMode ? () => {} : new OfflineClock(game).start();
    let last = performance.now();
    const frame = (t: number) => {
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      // Online tick interpolates official poses only; offline simulation has its own clock.
      if (game.networkMode) game.tick(dt);
      // Recovery takes priority over costly rendering on software/slow GPUs.
      // Never keep adding wall-time debt faster than fixed physical steps can drain it.
      if (!game.recovering) scene.render(t);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      stopClock();
      ro.disconnect();
      pointer.dispose();
      scene.dispose();
    };
  }, [game]);

  return <div ref={host} className="table-host" aria-label="Mesa de sinuca" />;
}
