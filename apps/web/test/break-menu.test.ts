import { describe, expect, it } from 'vitest';
import { createOfflineGame } from '../src/game/offlineGame';
import { OfflineClock } from '../src/game/OfflineClock';

describe('perfil experimental propagado pelo menu offline', () => {
  it.each(['7ft', '9ft'] as const)('retém mesa %s, seed e perfil ao criar a partida', (table) => {
    const seed = '123456789abcdef0'.repeat(4);
    const controller = createOfflineGame(table, undefined, 'LAB-LN-SUPPORT', () => seed);
    expect(controller.table.spec.length).toBe(table === '7ft' ? 1981 : 2540);
    expect(controller.physics?.seed).toBe(seed);
    expect(controller.physics?.profile).toBe('LAB-LN-SUPPORT');
    expect(createOfflineGame(table).physics?.profile).toBe('standard');
  });
  it('recupera abertura oculta sem perder seed nem o solver experimental', () => {
    const seed = '123456789abcdef0'.repeat(4);
    const make = () => createOfflineGame('7ft', undefined, 'LAB-LN-SUPPORT', () => seed);
    const visible = make(),
      hidden = make();
    visible.setPower(1);
    hidden.setPower(1);
    visible.shoot();
    hidden.shoot();
    for (let i = 0; i < 1500; i++) visible.tick(0.001);
    let now = 0;
    const clock = new OfflineClock(
      hidden,
      () => now,
      () => {},
    );
    now = 1500;
    clock.drain(Infinity);
    expect(hidden.balls).toEqual(visible.balls);
    expect(hidden.physics).toEqual(visible.physics);
    expect(hidden.physicsExecution).toEqual(visible.physicsExecution);
    expect(hidden.physicsExecution?.solver).toBe('LN');
  }, 10000);
});
