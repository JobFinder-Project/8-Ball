import { describe, it, expect } from 'vitest';
import { createRandom } from '@sinuca/core';
import { MatchController } from '../src/MatchController';
import { TABLES, type TableId } from '../src/tables';
import { computeTimeline } from '../src/timeline';
describe('tacada autoritativa com o motor compartilhado', () => {
  it.each(['7ft', '9ft'] as TableId[])(
    'reproduz o estado integral e regras de1ms em %s',
    (tableId) => {
      const g = new MatchController(
        undefined,
        createRandom(11),
        undefined,
        false,
        undefined,
        TABLES[tableId].spec,
      );
      const start = g.snapshot(),
        shot = { angle: 0, power: 1, spin: { x: 0.2, y: -0.3 } };
      const result = computeTimeline({ tableId, seed: '0'.repeat(64), start, shot });
      g.setAim(shot.angle);
      g.setPower(shot.power);
      g.setSpin(shot.spin);
      expect(g.shoot()).toBe(true);
      let ms = 0;
      while (g.phase === 'rolling' && ms++ < 30000) g.tick(0.001);
      expect(result.frames.at(-1)!.world).toEqual(g.snapshot());
      expect(result.frames.every((f, i) => i === 0 || f.time > result.frames[i - 1]!.time)).toBe(
        true,
      );
      expect(result.frames.length).toBeLessThan(752);
      expect(result.events[0]!.kind).toBe('cue');
    },
  );
  it('restaura apresentação sem perder identidade da esfera ou sequência de avisos', () => {
    const a = new MatchController();
    a.newGame();
    a.newGame();
    const b = new MatchController();
    const ball = b.balls[0];
    b.restore(a.snapshot());
    expect(b.balls[0]).toBe(ball);
    b.tick(30);
    expect(b.snapshot().toast!.id).toBeGreaterThan(a.snapshot().toast!.id);
  });
});
