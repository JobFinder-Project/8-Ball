import type { Vec2 } from '../math/vec2';
import { CORNER_POCKET, sidePocketDimensions } from './pocketDimensions';
import type { Pocket, Segment, TableGeometry, TableSpec } from './types';

function segment(x1: number, y1: number, x2: number, y2: number): Segment {
  const dx = x2 - x1;
  const dy = y2 - y1;
  return { x1, y1, x2, y2, dx, dy, lengthSq: dx * dx + dy * dy };
}

/**
 * Gera a geometria completa da mesa a partir das medidas.
 * As tabelas são segmentos de reta (inclusive os bicos angulados das caçapas),
 * e a colisão é tratada como cápsula com o raio da bola.
 */
export function createTableGeometry(spec: TableSpec): TableGeometry {
  const L = spec.length;
  const W = spec.width;
  const cj = spec.cornerJaw;
  const sm = spec.sideMouth;
  const sd = spec.jawDepth;
  const sidePocket = sidePocketDimensions(sd, spec.sideThroat);
  const st = sidePocket.halfThroat;
  const cw = spec.cushionWidth;
  // Ponta do bico de canto: recua em direção à garganta, que é mais estreita que a boca.
  const ctx = cj - 60;
  const cty = 42;
  const mid = L / 2;

  const playfield: Vec2[] = [
    [ctx, -cty],
    [cj, 0],
    [mid - sm, 0],
    [mid - st, -sd],
    [mid + st, -sd],
    [mid + sm, 0],
    [L - cj, 0],
    [L - ctx, -cty],
    [L + cty, ctx],
    [L, cj],
    [L, W - cj],
    [L + cty, W - ctx],
    [L - ctx, W + cty],
    [L - cj, W],
    [mid + sm, W],
    [mid + st, W + sd],
    [mid - st, W + sd],
    [mid - sm, W],
    [cj, W],
    [ctx, W + cty],
    [-cty, W - ctx],
    [0, W - cj],
    [0, cj],
    [-cty, ctx],
  ].map(([x, y]) => ({ x: x!, y: y! }));

  // O corpo precisa continuar atrás dos bicos, mesmo com a faixa visível mais
  // estreita. A madeira esconde esse apoio; levar o fundo à frente dos bicos
  // inverte o polígono e faz o bisel produzir pontas e triângulos enormes.
  const b = -Math.max(cw, sd + 6, cty + 6);
  const cushionShapes: Vec2[][] = [
    [
      [ctx, -cty],
      [cj, 0],
      [mid - sm, 0],
      [mid - st, -sd],
      [mid - st - 7, b],
      [ctx + 12, b],
    ],
    [
      [mid + st, -sd],
      [mid + sm, 0],
      [L - cj, 0],
      [L - ctx, -cty],
      [L - ctx - 12, b],
      [mid + st + 7, b],
    ],
    [
      [ctx, W + cty],
      [cj, W],
      [mid - sm, W],
      [mid - st, W + sd],
      [mid - st - 7, W - b],
      [ctx + 12, W - b],
    ],
    [
      [mid + st, W + sd],
      [mid + sm, W],
      [L - cj, W],
      [L - ctx, W + cty],
      [L - ctx - 12, W - b],
      [mid + st + 7, W - b],
    ],
    [
      [-cty, ctx],
      [0, cj],
      [0, W - cj],
      [-cty, W - ctx],
      [b, W - ctx - 12],
      [b, ctx + 12],
    ],
    [
      [L + cty, ctx],
      [L, cj],
      [L, W - cj],
      [L + cty, W - ctx],
      [L - b, W - ctx - 12],
      [L - b, ctx + 12],
    ],
  ].map((shape) => shape.map(([x, y]) => ({ x: x!, y: y! })));

  const d = Math.SQRT1_2;
  // Recuar os poços limita seu avanço sobre o feltro, sem mudar as bocas.
  const cornerPocketOffset = CORNER_POCKET.offset;
  const sidePocketOffset = sidePocket.offset;
  const pockets: Pocket[] = [
    {
      id: 0,
      kind: 'corner',
      throat: { x: -7, y: -7 },
      axis: { x: -d, y: -d },
      center: { x: -cornerPocketOffset, y: -cornerPocketOffset },
      radius: CORNER_POCKET.radius,
    },
    {
      id: 1,
      kind: 'side',
      throat: { x: mid, y: -30 },
      axis: { x: 0, y: -1 },
      center: { x: mid, y: -sidePocketOffset },
      radius: sidePocket.radius,
    },
    {
      id: 2,
      kind: 'corner',
      throat: { x: L + 7, y: -7 },
      axis: { x: d, y: -d },
      center: { x: L + cornerPocketOffset, y: -cornerPocketOffset },
      radius: CORNER_POCKET.radius,
    },
    {
      id: 3,
      kind: 'corner',
      throat: { x: -7, y: W + 7 },
      axis: { x: -d, y: d },
      center: { x: -cornerPocketOffset, y: W + cornerPocketOffset },
      radius: CORNER_POCKET.radius,
    },
    {
      id: 4,
      kind: 'side',
      throat: { x: mid, y: W + 30 },
      axis: { x: 0, y: 1 },
      center: { x: mid, y: W + sidePocketOffset },
      radius: sidePocket.radius,
    },
    {
      id: 5,
      kind: 'corner',
      throat: { x: L + 7, y: W + 7 },
      axis: { x: d, y: d },
      center: { x: L + cornerPocketOffset, y: W + cornerPocketOffset },
      radius: CORNER_POCKET.radius,
    },
  ];

  // As faces visíveis e os segmentos de colisão partem do mesmo perfil. Cada
  // bico ganha uma curva discreta em direção à caçapa mais próxima; a mesma
  // polilinha alimenta a malha e a detecção contínua de impacto.
  const roundedJaw = (a: Vec2, b: Vec2): Vec2[] => {
    const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const pocket = pockets.reduce((best, p) =>
      Math.hypot(p.center.x - middle.x, p.center.y - middle.y) <
      Math.hypot(best.center.x - middle.x, best.center.y - middle.y)
        ? p
        : best,
    );
    const dx = pocket.center.x - middle.x,
      dy = pocket.center.y - middle.y;
    const d = Math.hypot(dx, dy) || 1;
    const control = { x: middle.x + (4 * dx) / d, y: middle.y + (4 * dy) / d };
    return Array.from({ length: 5 }, (_, i) => {
      const t = i / 4,
        u = 1 - t;
      return {
        x: u * u * a.x + 2 * u * t * control.x + t * t * b.x,
        y: u * u * a.y + 2 * u * t * control.y + t * t * b.y,
      };
    });
  };
  const curvedCushions: Segment[] = [];
  const curvedShapes = cushionShapes.map((shape) => {
    const front = [
      ...roundedJaw(shape[0]!, shape[1]!),
      shape[2]!,
      ...roundedJaw(shape[2]!, shape[3]!).slice(1),
    ];
    for (let i = 1; i < front.length; i++) {
      const a = front[i - 1]!,
        b = front[i]!;
      curvedCushions.push(segment(a.x, a.y, b.x, b.y));
    }
    return [...front, ...shape.slice(4)];
  });

  return {
    spec,
    cushions: curvedCushions,
    pockets,
    playfield,
    cushionShapes: curvedShapes,
    headSpot: { x: L / 4, y: W / 2 },
    footSpot: { x: (L * 3) / 4, y: W / 2 },
    centerSpot: { x: L / 2, y: W / 2 },
    headStringX: L / 4,
  };
}
