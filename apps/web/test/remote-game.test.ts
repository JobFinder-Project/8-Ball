import { afterEach, describe, expect, it, vi } from 'vitest';
import { GameController } from '../src/game/GameController';
import { RemoteGameController } from '../src/network/RemoteGameController';
import type { OnlineClient } from '../src/network/OnlineClient';
import type { RoomSnapshot } from '../../../packages/protocol/src';
import { AimGuide } from '../src/render/AimGuide';
import { SceneRenderer } from '../src/render/SceneRenderer';
import { CommandRejectedError } from '../src/network/commandError';

function setup(self: 0 | 1 = 0) {
  const client = { fire: vi.fn(), request: vi.fn(async () => ({})), sync: vi.fn() };
  const game = new RemoteGameController(client as unknown as OnlineClient, '7ft', 'a'.repeat(64));
  const state: RoomSnapshot = {
    roomId: 'room',
    tableId: '7ft',
    engineVersion: 'test',
    seed: 'a'.repeat(64),
    revision: 1,
    turnId: 1,
    shotId: 0,
    serverTime: 0,
    deadline: 30000,
    status: 'active',
    computing: false,
    ready: [true, true],
    connected: [true, true],
    reconnectUntil: [null, null],
    names: ['A', 'B'],
    world: new GameController().snapshot(),
    result: null,
    eventId: 0,
  };
  game.accept(state, self, [], true);
  game.setConnection(true);
  return { game, client, state };
}
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('apresentação remota sem autoridade de entrada', () => {
  it.each(['STALE_TURN', 'WRONG_PHASE'])(
    'destrava uma tacada rejeitada sem duplicar a sincronização de STALE_TURN (%s)',
    async (code) => {
      const { game, client } = setup();
      client.request.mockRejectedValueOnce(new CommandRejectedError(code, 'rejected'));
      game.setPower(0.5);
      expect(game.shoot()).toBe(true);
      expect(game.canAct).toBe(false);
      await vi.waitFor(() => expect(game.canAct).toBe(true));
      expect(client.sync).toHaveBeenCalledTimes(code === 'STALE_TURN' ? 0 : 1);
      game.setConnection(false);
    },
  );
  it('mostra o taco e a mira do adversário sem liberar seus controles', () => {
    const { game, client, state } = setup(1);
    state.world.aim = 0.7;
    state.world.power = 0.8;
    game.accept(state, 1, [], false);
    expect(game.canAct).toBe(false);
    expect(game.showAim).toBe(true);
    const guide = new AimGuide(game.table);
    guide.update(game, 0, false);
    expect(guide.group.children.some((c) => c.visible)).toBe(true);
    const update = vi.fn();
    const scene = Object.assign(Object.create(SceneRenderer.prototype), {
      game,
      balls: { update: vi.fn() },
      cue: { update },
      guide,
      renderer: { render: vi.fn() },
      draggingCue: false,
    }) as SceneRenderer;
    scene.render(0);
    expect(update.mock.calls[0]![3]).toBe(0.8 * 240);
    expect(update.mock.calls[0]![5]).toBe(true);
    game.setAim(2);
    game.setPower(1);
    game.setSpin({ x: 1, y: 0 });
    expect(client.fire).not.toHaveBeenCalled();
    expect(game.shoot()).toBe(false);
    game.setConnection(false);
    expect(game.showAim).toBe(false);
  });

  it('publica a última alteração de mira/força e cancela rascunhos atrasados ao trocar de vez', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const { game, client, state } = setup();
    game.setAim(0.2);
    game.setAim(0.4);
    game.setPower(0.7);
    await vi.advanceTimersByTimeAsync(55);
    expect(client.fire).toHaveBeenLastCalledWith(
      expect.objectContaining({ type: 'aim', angle: 0.4, power: 0.7 }),
    );
    game.setSpin({ x: 0.4, y: 0.2 });
    state.turnId++;
    state.world.spin = { x: 0, y: 0 };
    game.accept(state, 0, [], false); // continuation by the same player also resets
    const count = client.fire.mock.calls.length;
    await vi.advanceTimersByTimeAsync(60);
    expect(client.fire).toHaveBeenCalledTimes(count);
    expect(game.spin).toEqual({ x: 0, y: 0 });
    game.setConnection(false);
  });
});
