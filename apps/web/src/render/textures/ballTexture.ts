import { CanvasTexture, SRGBColorSpace } from 'three';
import { createCanvas } from './noise';

export const BALL_COLORS: Record<number, string> = {
  0: '#f6f2e7',
  1: '#f2b51b',
  2: '#2671bc',
  3: '#e22236',
  4: '#66359a',
  5: '#f27621',
  6: '#249346',
  7: '#8c352b',
  8: '#20262d',
};

export const ballColor = (id: number): string => BALL_COLORS[id > 8 ? id - 8 : id]!;

const IVORY = '#f5f0e2';

/**
 * Textura equirretangular da bola (2:1). A faixa das listradas fica no equador
 * do eixo vertical local e os círculos com número em ±X local (u = 0 e u = 0,5).
 */
export function createBallTexture(id: number, maxAnisotropy: number, width = 1024): CanvasTexture {
  const W = width;
  const H = W / 2;
  const [canvas, ctx] = createCanvas(W, H);
  const stripe = id > 8;
  const color = ballColor(id);

  ctx.fillStyle = id === 0 ? BALL_COLORS[0]! : stripe ? IVORY : color;
  ctx.fillRect(0, 0, W, H);

  if (stripe) {
    const half = H * (28 / 180);
    ctx.fillStyle = color;
    ctx.fillRect(0, H / 2 - half, W, half * 2);
  }

  if (id === 0) {
    // Marca impressa na esfera, não um indicador fixo sobre a bola. O pequeno
    // afastamento do polo visível permite enxergar também o giro no próprio eixo:
    // um ponto exatamente no eixo de rotação pareceria imóvel.
    const latitude = 18;
    const radius = H * (12 / 180);
    ctx.fillStyle = '#d93227';
    ctx.beginPath();
    ctx.ellipse(
      W / 2,
      H / 2 + H * (latitude / 180),
      radius / Math.cos((latitude * Math.PI) / 180),
      radius,
      0,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }

  if (id !== 0) {
    // A impressão precisa sobreviver à redução da bola para ~24 px na tela.
    // Ampliar só a textura não aumenta os pixels disponíveis para o algarismo.
    const r = H * (36 / 180);
    const drawBadge = (cx: number) => {
      ctx.fillStyle = IVORY;
      ctx.beginPath();
      ctx.ellipse(cx, H / 2, r, r, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#141414';
      // Fonte local para não gravar uma fonte provisória no canvas durante o carregamento.
      const font = (size: number) => `900 ${size}px Arial, Helvetica, sans-serif`;
      let size = Math.round(r * (id > 9 ? 1.53 : 1.66));
      ctx.font = font(size);
      const maxWidth = r * 1.48;
      const width = ctx.measureText(String(id)).width;
      const weight = 0.035;
      if (width + size * weight > maxWidth) {
        size = Math.floor((size * maxWidth) / (width + size * weight));
        ctx.font = font(size);
      }
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      // Reforço na mesma tinta: garante extra negrito mesmo quando a fonte local
      // não oferece peso 900. O ajuste de largura também reserva espaço para ele.
      ctx.strokeStyle = '#141414';
      ctx.lineJoin = 'round';
      ctx.lineWidth = size * weight;
      ctx.strokeText(String(id), cx, H / 2 + r * 0.06);
      ctx.fillText(String(id), cx, H / 2 + r * 0.06);
      if (id === 6 || id === 9) {
        ctx.fillRect(cx - r * 0.32, H / 2 + r * 0.77, r * 0.64, r * 0.08);
      }
    };
    drawBadge(W / 2);
    // o círculo em u = 0 cruza a emenda: desenha nas duas bordas
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, W, H);
    ctx.clip();
    drawBadge(0);
    drawBadge(W);
    ctx.restore();
  }

  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;
  return texture;
}
