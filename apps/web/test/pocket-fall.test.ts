import { describe, expect, it, vi } from 'vitest';
import { BALL_RADIUS, createTableGeometry, TABLE_7FT } from '@sinuca/core';
import { Mesh, ShaderMaterial, type SphereGeometry } from 'three';
import { GameController } from '../src/game/GameController';
import { BallModels } from '../src/render/BallModels';
import { pocketFallPose } from '../src/render/PocketFall';
import { pocketLayout } from '../src/render/table/layout';

vi.mock('../src/render/textures/ballTexture', async () => {
  const { Texture } = await import('three');
  return { createBallTexture: () => new Texture() };
});

const table = createTableGeometry(TABLE_7FT);

describe('queda contínua sem desaparecer das bordas para o centro', () => {
  it.each(table.pockets)('preserva a silhueta e entra suavemente no poço $id', (pocket) => {
    const from = pocket.throat;
    const initial = pocketFallPose(from, pocket, 0);
    expect(initial).toEqual({ x: from.x, z: from.y, height: BALL_RADIUS, darkness: 0 });
    let previous = initial;
    for (let i = 1; i <= 1000; i++) {
      const pose = pocketFallPose(from, pocket, i / 1000);
      expect(pose.darkness).toBeGreaterThanOrEqual(previous.darkness);
      expect(pose.darkness).toBeLessThanOrEqual(1);
      expect(pose.height).toBeLessThanOrEqual(previous.height);
      // Até os raios oblíquos da câmera mantêm o contorno visível acima do
      // plano da abertura: não secciona o hemisfério até restar só um pontinho.
      expect(pose.height - BALL_RADIUS * Math.sin(Math.PI / 12)).toBeGreaterThan(
        pocketLayout(pocket).top,
      );
      expect(Math.hypot(pose.x - previous.x, pose.z - previous.z)).toBeLessThan(0.4);
      expect(pose.darkness - previous.darkness).toBeLessThan(0.003);
      previous = pose;
    }
    const entered = pocketFallPose(from, pocket, 0.45);
    expect(entered.x).toBe(pocket.center.x);
    expect(entered.z).toBe(pocket.center.y);
    expect(entered.darkness).toBeLessThan(0.25);
    expect(pocketFallPose(from, pocket, 0.95).darkness).toBeCloseTo(1, 10);
    expect(pocketFallPose(from, pocket, -1)).toEqual(initial);
    expect(pocketFallPose(from, pocket, 2)).toEqual(pocketFallPose(from, pocket, 1));
  });

  it('escurece a esfera inteira sem encolher, esconde ao terminar e restaura ao devolver', () => {
    const game = new GameController();
    const models = new BallModels(1);
    const ball = game.cueBall;
    const original = structuredClone(ball);
    ball.active = false;
    const pocket = game.table.pockets[1]!;
    game.falling = [{ ball, pocket, from: pocket.throat, t: 0 }];
    const mesh = models.group.getObjectByName('ball-0') as Mesh<SphereGeometry, ShaderMaterial>;
    const other = models.group.getObjectByName('ball-1') as Mesh<SphereGeometry, ShaderMaterial>;
    const shadow = models.group.getObjectByName('ball-shadow-0')!;
    for (const t of [0, 0.25, 0.45, 0.65, 0.85, 0.95, 1]) {
      game.falling[0]!.t = t;
      models.update(game);
      expect(mesh.visible).toBe(true);
      expect(shadow.visible).toBe(false);
      expect(mesh.scale.toArray()).toEqual([1, 1, 1]);
      expect(mesh.material.uniforms.pocketDarkness!.value).toBeCloseTo(
        pocketFallPose(pocket.throat, pocket, t).darkness,
        10,
      );
      expect(other.material.uniforms.pocketDarkness!.value).toBe(0);
      expect(mesh.material.depthTest).toBe(true);
      expect(mesh.material.transparent).toBe(false);
    }
    game.falling = [];
    models.update(game);
    expect(mesh.visible).toBe(false);
    ball.active = true;
    models.update(game);
    expect(mesh.visible).toBe(true);
    expect(mesh.material.uniforms.pocketDarkness!.value).toBe(0);
    expect(mesh.position.y).toBe(BALL_RADIUS);
    expect(ball).toEqual(original);
    models.dispose();
  });
});
