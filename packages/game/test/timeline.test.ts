import { describe, it, expect } from 'vitest';
import { createRandom } from '@sinuca/core';
import { MatchController } from '../src/MatchController';
import { TABLES, type TableId } from '../src/tables';
import { computeTimeline, type TimelineChunk } from '../src/timeline';
describe('tacada autoritativa com o motor compartilhado', () => {
  it('publica o início antes de terminar, sem alterar nenhum quadro, evento ou resultado', () => {
    const g = new MatchController(undefined, createRandom(11));
    const input = {
      tableId: '7ft' as const,
      seed: 'a'.repeat(64),
      start: g.snapshot(),
      shot: { angle: 0, power: 1, spin: { x: 0, y: 0 } },
    };
    const chunks: TimelineChunk[] = [];
    let finished = false;
    const streamed = computeTimeline(input, (chunk) => {
      expect(finished).toBe(false);
      chunks.push(structuredClone(chunk));
    });
    finished = true;
    const full = computeTimeline(input);
    expect(chunks[0]!.duration).toBe(0.08);
    expect(chunks[0]!.frames[0]!.world.phase).toBe('rolling');
    expect(streamed.frames).toEqual(full.frames);
    expect(streamed.events).toEqual(full.events);
    const frames = chunks.flatMap((c) => c.frames),
      events = chunks.flatMap((c) => c.events);
    expect(frames).toEqual(full.frames.slice(0, frames.length));
    expect(events).toEqual(full.events.slice(0, events.length));
    expect(streamed.frames.at(-1)!.world.spin).toEqual({ x: 0, y: 0 });
  });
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
