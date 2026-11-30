import { describe, expect, it, vi } from 'vitest';
import { SRGBColorSpace } from 'three';
import { createCanvas } from '../src/render/textures/noise';
import { createBallTexture } from '../src/render/textures/ballTexture';

vi.mock('../src/render/textures/noise', () => ({ createCanvas: vi.fn() }));

function canvas() {
  const numbers: { text: string; font: string }[] = [];
  const ctx = {
    fillStyle: '',
    font: '',
    textAlign: '',
    textBaseline: '',
    strokeStyle: '',
    lineJoin: '',
    lineWidth: 0,
    strokeText: vi.fn(),
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    ellipse: vi.fn(),
    fill: vi.fn(),
    save: vi.fn(),
    rect: vi.fn(),
    clip: vi.fn(),
    restore: vi.fn(),
    measureText(text: string) {
      return { width: Number(this.font.match(/([\d.]+)px/)![1]) * text.length * 0.56 };
    },
    fillText(text: string) {
      numbers.push({ text, font: this.font });
    },
  };
  vi.mocked(createCanvas).mockImplementation(
    (width, height) =>
      [{ width, height }, ctx] as unknown as [HTMLCanvasElement, CanvasRenderingContext2D],
  );
  return { ctx, numbers };
}

describe('impressão legível das bolas', () => {
  it.each(Array.from({ length: 15 }, (_, i) => i + 1))(
    'desenha o número %s em extra negrito com folga e preserva os dois lados e a emenda',
    (id) => {
      const { ctx, numbers } = canvas();
      const texture = createBallTexture(id, 16);
      const r = 512 * (36 / 180);
      expect(ctx.ellipse.mock.calls).toHaveLength(3);
      for (const [x, y, rx, ry] of ctx.ellipse.mock.calls as unknown as number[][]) {
        expect([0, 512, 1024]).toContain(x);
        expect(y).toBe(256);
        expect(rx).toBe(r);
        expect(ry).toBe(r);
      }
      expect(numbers).toHaveLength(3);
      expect(ctx.strokeText).toHaveBeenCalledTimes(3);
      expect(ctx.strokeStyle).toBe('#141414');
      expect(ctx.lineJoin).toBe('round');
      for (const number of numbers) {
        expect(number.text).toBe(String(id));
        expect(number.font).toMatch(/^900 /);
        const size = Number(number.font.match(/([\d.]+)px/)![1]);
        expect(size).toBeGreaterThanOrEqual(id > 9 ? 130 : 165);
        expect(size).toBeLessThanOrEqual(id > 9 ? 140 : 175);
        expect(ctx.lineWidth).toBeCloseTo(size * 0.035);
        expect(ctx.measureText(number.text).width + ctx.lineWidth).toBeLessThanOrEqual(r * 1.48);
        expect(number.font).not.toContain('Barlow');
      }
      expect(ctx.strokeText.mock.calls).toEqual([
        [String(id), 512, 256 + r * 0.06],
        [String(id), 0, 256 + r * 0.06],
        [String(id), 1024, 256 + r * 0.06],
      ]);
      expect(texture.image).toEqual({ width: 1024, height: 512 });
      expect(texture.colorSpace).toBe(SRGBColorSpace);
      expect(texture.anisotropy).toBe(16);
      texture.dispose();
    },
  );

  it('mantém a resolução econômica da calha, com a mesma proporção da impressão', () => {
    const { ctx, numbers } = canvas();
    const texture = createBallTexture(12, 1, 256);
    expect(texture.image).toEqual({ width: 256, height: 128 });
    const size = Number(numbers[0]!.font.match(/([\d.]+)px/)![1]);
    expect(size).toBeGreaterThanOrEqual(31);
    expect(size).toBeLessThanOrEqual(34);
    expect(ctx.measureText('12').width + ctx.lineWidth).toBeLessThanOrEqual(25.6 * 1.48);
    expect(ctx.ellipse.mock.calls[0]).toEqual([128, 64, 25.6, 25.6, 0, 0, Math.PI * 2]);
    texture.dispose();
  });

  it.each([256, 1024])('imprime um ponto vermelho proporcional na branca, textura %s', (width) => {
    const { ctx, numbers } = canvas();
    createBallTexture(0, 1, width).dispose();
    const height = width / 2;
    const radius = height * (12 / 180);
    expect(numbers).toEqual([]);
    expect(ctx.strokeText).not.toHaveBeenCalled();
    expect(ctx.fillStyle).toBe('#d93227');
    expect(ctx.ellipse).toHaveBeenCalledOnce();
    expect(ctx.ellipse).toHaveBeenCalledWith(
      width / 2,
      height / 2 + height * (18 / 180),
      radius / Math.cos(Math.PI / 10),
      radius,
      0,
      0,
      Math.PI * 2,
    );
  });

  it('não desenha número na branca e mantém a distinção entre 6 e 9', () => {
    const blank = canvas();
    createBallTexture(0, 1).dispose();
    expect(blank.numbers).toHaveLength(0);
    expect(blank.ctx.strokeText).not.toHaveBeenCalled();
    expect(blank.ctx.ellipse).toHaveBeenCalledOnce();
    for (const id of [6, 9]) {
      const { ctx } = canvas();
      createBallTexture(id, 1).dispose();
      const underline = ctx.fillRect.mock.calls.filter((call) => call[3] === 102.4 * 0.08);
      expect(underline).toHaveLength(3);
    }
  });
});
