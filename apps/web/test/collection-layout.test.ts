import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { GameController } from '../src/game/GameController';
import { PocketCollection } from '../src/game/PocketCollection';
import { collectionLayout } from '../src/render/collectionLayout';
import { CollectionTray } from '../src/ui/CollectionTray';

describe('acomodação visual da coleta', () => {
  it('não desenha texto dentro da calha vazia', () => {
    const game = new GameController();
    const html = renderToStaticMarkup(
      createElement(CollectionTray, {
        game,
        collected: [],
        placement: { left: 75, right: 600, top: 20, bottom: 700, leftSpace: 50 },
      }),
    );
    expect(html).not.toContain('>Calha<');
    expect(html).not.toContain('collection-tray-empty');
    expect(html).toContain('aria-label="Bolas encaçapadas"');
  });
  it.each([
    [50, 420, false],
    [50, 180, false],
    [24, 386, false],
    [31, 375, false],
    [37, 480, false],
    [568, 32, true],
    [320, 32, true],
    [1, 1, false],
  ] as const)(
    'comporta 15 bolas sem cortar ou sobrepor (%s × %s, horizontal: %s)',
    (width, height, horizontal) => {
      const collection = new PocketCollection();
      for (let id = 1; id <= 15; id++) collection.capture(id, id % 6);
      // Verifica também o trajeto: a fila não pode se atravessar antes da acomodação.
      for (let frame = 0; frame < 400; frame++) {
        collection.tick(0.01);
        const poses = collectionLayout(collection, width, height, horizontal, false);
        for (let i = 1; i < poses.length; i++) {
          const a = poses[i - 1]!,
            b = poses[i]!;
          expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeGreaterThanOrEqual(a.radius + b.radius);
        }
      }
      const poses = collectionLayout(collection, width, height, horizontal, false);
      expect(poses).toHaveLength(15);
      for (const pose of poses) {
        expect(pose.x - pose.radius).toBeGreaterThanOrEqual(0);
        expect(pose.y - pose.radius).toBeGreaterThanOrEqual(0);
        expect(pose.x + pose.radius).toBeLessThanOrEqual(width);
        expect(pose.y + pose.radius).toBeLessThanOrEqual(height);
        expect(pose.roll).toBe(0);
      }
    },
  );

  it('não duplica na calha a bola que ainda está caindo e respeita movimento reduzido', () => {
    const collection = new PocketCollection();
    collection.capture(3, 0);
    collection.tick(0.3);
    expect(collectionLayout(collection, 50, 400, false, false)).toEqual([]);
    collection.tick(0.3);
    expect(collectionLayout(collection, 50, 400, false, false)).toHaveLength(1);
    expect(collectionLayout(collection, 50, 400, false, true)).toEqual([]);
    collection.tick(1);
    const reduced = collectionLayout(collection, 50, 400, false, true)[0]!;
    expect(reduced.roll).toBe(0);
    expect(reduced).toEqual(collectionLayout(collection, 50, 400, false, false)[0]);
  });

  it('mantém uma lista acessível e identificada na ordem real de encaçapamento', () => {
    const game = new GameController();
    game.collection.capture(12, 2);
    game.collection.capture(3, 4);
    const html = renderToStaticMarkup(
      createElement(CollectionTray, {
        game,
        collected: game.collection.balls,
        placement: { left: 75, right: 600, top: 20, bottom: 700, leftSpace: 50 },
      }),
    );
    expect(html).toContain('aria-label="Bolas encaçapadas"');
    expect(html).toContain('Ordem de encaçapamento');
    expect(html.indexOf('Bola 12')).toBeLessThan(html.indexOf('Bola 3'));
    expect(html).not.toContain('collection-tray-empty');
    expect(html).toContain('--tray-edge:75px');
    expect(html).toContain('--tray-space:50px');
    expect(html).toContain('top:360px');
  });
});
