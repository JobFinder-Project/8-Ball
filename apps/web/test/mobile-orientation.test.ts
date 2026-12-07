import { afterEach, describe, expect, it, vi } from 'vitest';
import { enterLandscape } from '../src/game/useOrientation';

afterEach(() => vi.unstubAllGlobals());
describe('orientação nativa do jogo', () => {
  it('solicita fullscreen antes do lock e permite os dois lados da paisagem', async () => {
    const calls: string[] = [];
    const requestFullscreen = vi.fn(async () => {
      calls.push('fullscreen');
    });
    const lock = vi.fn(async (value: string) => {
      calls.push(value);
    });
    vi.stubGlobal('document', { fullscreenElement: null, documentElement: { requestFullscreen } });
    vi.stubGlobal('screen', { orientation: { lock } });
    expect(await enterLandscape()).toBe(true);
    expect(calls).toEqual(['fullscreen', 'landscape']);
  });
  it('não promete rotação quando o navegador bloqueia a API', async () => {
    vi.stubGlobal('document', { fullscreenElement: {}, documentElement: {} });
    vi.stubGlobal('screen', { orientation: {} });
    expect(await enterLandscape()).toBe(false);
    vi.stubGlobal('screen', {
      orientation: {
        lock: async () => {
          throw Error('denied');
        },
      },
    });
    expect(await enterLandscape()).toBe(false);
  });
});
