import { useEffect, useRef, type CSSProperties } from 'react';
import type { GameController, GameView } from '../game/GameController';
import { CollectionTrayRenderer } from '../render/CollectionTrayRenderer';
import type { TablePlacement } from './TableView';

export function CollectionTray({
  game,
  collected,
  placement,
}: {
  game: GameController;
  collected: GameView['collected'];
  placement: TablePlacement;
}) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = host.current!;
    const renderer = new CollectionTrayRenderer(element, false);
    const observer = new ResizeObserver(() =>
      renderer.resize(element.clientWidth, element.clientHeight),
    );
    observer.observe(element);
    renderer.resize(element.clientWidth, element.clientHeight);
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let raf = 0;
    const frame = () => {
      renderer.render(game, motion.matches);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      renderer.dispose();
    };
  }, [game]);

  return (
    <section
      className="collection-tray"
      style={
        {
          '--tray-edge': `${placement.left}px`,
          '--tray-space': `${Math.max(0, placement.leftSpace)}px`,
          top: (placement.top + placement.bottom) / 2,
          height: (placement.bottom - placement.top) * 0.55,
        } as CSSProperties
      }
      aria-label="Bolas encaçapadas"
    >
      <div ref={host} className="collection-tray-host" />
      <ol className="sr-only" aria-label="Ordem de encaçapamento">
        {collected.map((ball) => (
          <li key={ball.sequence}>
            Bola {ball.ballId}, caçapa {ball.pocketId + 1}
          </li>
        ))}
      </ol>
    </section>
  );
}
