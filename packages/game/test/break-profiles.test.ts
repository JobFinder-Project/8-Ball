import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { TABLE_7FT, TABLE_9FT } from '@sinuca/core';
import { MatchController } from '../src/MatchController';
import { assembleBreak, breakProfile, validateAssembly } from '../src/breakProfiles';
import { computeTimeline } from '../src/timeline';

const seed = '123456789abcdef0'.repeat(4);
function game(profile: 'standard' | 'LAB-LN-SUPPORT' = 'LAB-LN-SUPPORT', nextSeed = () => seed) {
  return new MatchController(undefined, undefined, undefined, false, undefined, TABLE_7FT, {
    profile,
    nextSeed,
  });
}
describe('montagem física versionada e execução compartilhada', () => {
  it('gera 32 seeds seguras independentes na montagem, nunca ao cancelar ou restaurar', () => {
    let calls = 0;
    const controller = game('LAB-LN-SUPPORT', () => {
      calls++;
      return randomBytes(32).toString('hex');
    });
    const seeds = new Set<string>();
    for (let i = 0; i < 32; i++) {
      if (i) controller.newGame();
      const snapshot = controller.snapshot();
      seeds.add(snapshot.physics!.seed);
      controller.setPower(0.01);
      expect(controller.shoot()).toBe(false);
      controller.restore(snapshot);
      expect(controller.physics).toEqual(snapshot.physics);
    }
    expect(seeds.size).toBe(32);
    expect(calls).toBe(32);
  });
  it('o recibo vem do solver executado, não da configuração selecionada', () => {
    const controller = game();
    expect(controller.physicsExecution).toBeUndefined();
    controller.setPower(1);
    controller.shoot();
    for (let i = 0; i < 250 && !controller.physicsExecution; i++) controller.tick(0.001);
    expect(controller.physicsExecution?.solver).toBe('LN');
    expect(controller.physicsExecution!.substeps).toBeGreaterThan(100);
    expect(controller.physicsExecution!.consumedSeconds).toBeGreaterThan(0);
    expect(controller.physicsExecution!.consumedSeconds).toBeLessThan(0.01);
  });
  it.each(['7ft', '9ft'] as const)(
    'worker e controlador reproduzem o mesmo lançamento em %s',
    (tableId) => {
      const spec = tableId === '7ft' ? TABLE_7FT : TABLE_9FT;
      const controller = new MatchController(
        undefined,
        undefined,
        undefined,
        false,
        undefined,
        spec,
        { profile: 'LAB-LN-SUPPORT', nextSeed: () => seed },
      );
      const start = controller.snapshot();
      const shot = { angle: 0, power: 1, spin: { x: 0, y: 0 } };
      const timeline = computeTimeline({ tableId, seed, start, shot });
      const repeated = computeTimeline({ tableId, seed, start, shot });
      expect(timeline.frames).toEqual(repeated.frames);
      expect(timeline.events).toEqual(repeated.events);
      expect(timeline.frames.at(-1)!.world.physicsExecution!.solver).toBe('LN');
      controller.setPower(1);
      controller.shoot();
      for (let i = 0; i < Math.round(timeline.duration * 1000); i++) controller.tick(0.001);
      expect(controller.snapshot()).toEqual(timeline.frames.at(-1)!.world);
      expect(controller.match.isBreak).toBe(false);
      expect(
        (controller as unknown as { sim: { breakPhysics?: unknown } }).sim.breakPhysics,
      ).toBeUndefined();
    },
    20000,
  );
  it('padrão continua sem contexto experimental; perfil não pode mudar ao restaurar', () => {
    const standard = game('standard');
    standard.setPower(1);
    standard.shoot();
    for (let i = 0; i < 150; i++) standard.tick(0.001);
    expect(standard.physicsExecution?.solver).toBe('cluster');
    expect(
      (standard as unknown as { sim: { breakPhysics?: unknown } }).sim.breakPhysics,
    ).toBeUndefined();
    const controller = game();
    const snapshot = controller.snapshot();
    snapshot.physics!.profile = 'standard';
    expect(() => controller.restore(snapshot)).toThrow();
    const external = controller.physics!;
    external.seed = 'f'.repeat(64);
    expect(controller.physics!.seed).toBe(seed);
    expect(breakProfile('LAB-LN-SUPPORT').config).toEqual(breakProfile('CAB-LN-B2').config);
  });
  it('padrão preserva 8 central e cantos de grupos distintos após assentamento', () => {
    const controller = game('standard');
    for (let i = 0; i < 100; i++) {
      const seed = i.toString(16).padStart(64, '0');
      const { balls } = assembleBreak(controller.table, 'standard', seed);
      const objects = balls
        .filter((b) => b.id !== 0)
        .sort((a, b) => a.physicalSlot! - b.physicalSlot!);
      expect(objects[4]!.id).toBe(8);
      expect(objects[0]!.id).toBe(1);
      expect(objects[10]!.id < 8).not.toBe(objects[14]!.id < 8);
    }
  });
  it('rejeita semente/versionamento/configuração incompatíveis antes de lançar no worker', () => {
    const controller = game();
    const start = controller.snapshot();
    expect(() =>
      computeTimeline({
        tableId: '7ft',
        seed: 'f'.repeat(64),
        start,
        shot: { angle: 0, power: 1, spin: { x: 0, y: 0 } },
      }),
    ).toThrow('seed mismatch');
    const assembly = assembleBreak(controller.table, 'LAB-LN-SUPPORT', seed).assembly;
    assembly.config = false;
    expect(() => validateAssembly(assembly)).toThrow('mismatch');
  });
});
