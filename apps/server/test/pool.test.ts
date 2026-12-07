import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { describe, expect, it } from 'vitest';
import { createRandom } from '@sinuca/core';
import { MatchController } from '../../../packages/game/src/MatchController';
import { computeTimeline, type TimelineChunk } from '../../../packages/game/src/timeline';
import { ShotPool } from '../src/pool';

describe('worker físico real', () => {
  it('envia os primeiros quadros antes de resolver a promessa e mantém o resultado exato', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'bar-pool-worker-test-'));
    let pool: ShotPool | undefined;
    try {
      const file = path.join(dir, 'worker.mjs');
      await build({
        entryPoints: [new URL('../src/worker.ts', import.meta.url).pathname],
        outfile: file,
        bundle: true,
        platform: 'node',
        format: 'esm',
        target: 'node22',
      });
      pool = new ShotPool(1, pathToFileURL(file));
      const game = new MatchController(undefined, createRandom(11));
      const input = {
        tableId: '7ft' as const,
        seed: 'a'.repeat(64),
        start: game.snapshot(),
        shot: { angle: 0, power: 1, spin: { x: 0.2, y: 0.1 } },
      };
      const chunks: TimelineChunk[] = [];
      let finished = false;
      const result = await pool.run('streamed-shot', input, (chunk) => {
        expect(finished).toBe(false);
        chunks.push(chunk);
      });
      finished = true;
      expect(chunks[0]!.duration).toBe(0.08);
      expect(chunks[0]!.frames[0]!.world.phase).toBe('rolling');
      expect(chunks.length).toBeGreaterThan(1);
      expect(pool.active).toBe(0);
      const reference = computeTimeline(input);
      expect(result.frames).toEqual(reference.frames);
      expect(result.events).toEqual(reference.events);
      expect(result.duration).toBe(reference.duration);
    } finally {
      await pool?.close();
      await rm(dir, { recursive: true, force: true });
    }
  });
});
