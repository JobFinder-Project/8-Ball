import { CylinderGeometry, Group, Mesh, SphereGeometry, type Material } from 'three';
import { BALL_RADIUS, CUE_BALL, type Ball, type Spin, type TableGeometry } from '@sinuca/core';
import type { Materials } from './materials';
import { HEIGHTS } from './table/layout';

/** Comprimento do taco (58 pol). */
export const CUE_LENGTH = 1473;
const ELEVATION = 0.075;

/** Envelope conservador da ponta ao cabo, incluindo a folga visual. */
const cueRadius = (along: number, start: number) =>
  6.6 + 8 * Math.max(0, Math.min(1, (along - start + 45) / (CUE_LENGTH - 30))) + 2;

/** Interseção do eixo do taco com as faixas elevadas da mesa, incluindo sua espessura. */
function clearsTable(
  table: TableGeometry,
  x: number,
  y: number,
  dx: number,
  dy: number,
  start: number,
  spin: Spin,
  elevation: number,
): boolean {
  const { length: L, width: W, railWidth: rw } = table.spec;
  const sideways = spin.x * BALL_RADIUS * 0.45;
  const origin = [x - sideways * dy, y + sideways * dx];
  const direction = [-dx * Math.cos(elevation), -dy * Math.cos(elevation)];
  // A altura da madeira também cobre, conservadoramente, as borrachas mais baixas.
  const bands = [
    [-rw, 0, -rw, W + rw],
    [L, L + rw, -rw, W + rw],
    [-rw, L + rw, -rw, 0],
    [-rw, L + rw, W, W + rw],
  ];
  for (const band of bands) {
    let enter = start,
      exit = start + CUE_LENGTH;
    for (let axis = 0; axis < 2; axis++) {
      const low = band[axis * 2]! - 16.6,
        high = band[axis * 2 + 1]! + 16.6;
      const o = origin[axis]!,
        d = direction[axis]!;
      if (Math.abs(d) < 1e-9) {
        if (o < low || o > high) exit = -Infinity;
      } else {
        const a = (low - o) / d,
          b = (high - o) / d;
        enter = Math.max(enter, Math.min(a, b));
        exit = Math.min(exit, Math.max(a, b));
      }
    }
    if (enter > exit) continue;
    const bottom =
      BALL_RADIUS +
      spin.y * BALL_RADIUS * 0.45 +
      enter * Math.sin(elevation) -
      cueRadius(enter, start);
    if (bottom < HEIGHTS.railTop) return false;
  }
  return true;
}

/** Elevação visual mínima que deixa o taco acima das bolas e das bordas da mesa. */
export function cueElevation(
  x: number,
  y: number,
  angle: number,
  pull: number,
  spin: Spin,
  balls: readonly Ball[],
  table?: TableGeometry,
): number {
  const dx = Math.cos(angle),
    dy = Math.sin(angle);
  const start = BALL_RADIUS + 6 + pull;
  const clear = (elevation: number) => {
    if (table && !clearsTable(table, x, y, dx, dy, start, spin, elevation)) return false;
    const cos = Math.cos(elevation),
      sin = Math.sin(elevation);
    for (const ball of balls) {
      if (!ball.active || ball.id === CUE_BALL) continue;
      // Coordenadas relativas ao pivô do taco: +X para trás, Y para cima.
      const bx = -(ball.x - x) * dx - (ball.y - y) * dy;
      const by = -spin.y * BALL_RADIUS * 0.45;
      const bz = (ball.x - x) * dy - (ball.y - y) * dx + spin.x * BALL_RADIUS * 0.45;
      const along = Math.max(start, Math.min(start + CUE_LENGTH, bx * cos + by * sin));
      const distance = Math.hypot(bx - along * cos, by - along * sin, bz);
      // Limite conservador do raio da parte próxima ao contato (ponta → cabo).
      if (distance < BALL_RADIUS + cueRadius(along, start)) return false;
    }
    return true;
  };
  if (clear(ELEVATION)) return ELEVATION;
  let low = ELEVATION,
    high = Math.PI / 2;
  for (let i = 0; i < 16; i++) {
    const middle = (low + high) / 2;
    if (clear(middle)) high = middle;
    else low = middle;
  }
  return high;
}

/**
 * Taco montado ao longo de +X local, da ponta (x = 0) ao cabo.
 * yaw: gira em torno da bola; pitch: inclina o taco como numa tacada real.
 */
export class CueModel {
  readonly root = new Group();
  private readonly pitch = new Group();
  private readonly body = new Group();

  constructor(mat: Materials) {
    this.root.add(this.pitch);
    this.pitch.add(this.body);
    this.pitch.rotation.z = ELEVATION;

    const part = (a: number, b: number, ra: number, rb: number, m: Material) => {
      const g = new CylinderGeometry(ra, rb, b - a, 40, 1);
      g.rotateZ(Math.PI / 2);
      g.translate((a + b) / 2, 0, 0);
      const mesh = new Mesh(g, m);
      mesh.castShadow = true;
      this.body.add(mesh);
    };
    // ponta arredondada de couro com giz
    const tipCap = new Mesh(
      new SphereGeometry(6.4, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2),
      mat.tip,
    );
    tipCap.rotation.z = Math.PI / 2;
    tipCap.position.x = 1;
    this.body.add(tipCap);
    part(1, 11, 6.4, 6.5, mat.tip);
    part(11, 33, 6.5, 6.6, mat.ferrule);
    part(33, 740, 6.6, 9.8, mat.shaft);
    part(740, 752, 9.8, 10.2, mat.ring);
    part(752, 760, 10.2, 10.3, mat.ferrule);
    part(760, 1000, 10.3, 11.6, mat.butt);
    part(1000, 1006, 11.6, 11.7, mat.ring);
    part(1006, 1260, 11.7, 13.4, mat.wrap);
    part(1260, 1266, 13.4, 13.5, mat.ring);
    part(1266, CUE_LENGTH - 14, 13.5, 14.6, mat.butt);
    part(CUE_LENGTH - 14, CUE_LENGTH, 14.6, 14.6, mat.bumper);
  }

  /** Posiciona o taco atrás da branca. `pull` é o recuo em mm (força da tacada). */
  update(
    x: number,
    y: number,
    angle: number,
    pull: number,
    spin: Spin,
    visible: boolean,
    balls: readonly Ball[] = [],
    table?: TableGeometry,
  ): void {
    this.root.visible = visible;
    if (!visible) return;
    this.root.position.set(x, BALL_RADIUS, y);
    this.root.rotation.y = Math.PI - angle;
    // Só apresentação: elevar o taco não introduz massé/desvio na física casual.
    this.pitch.rotation.z = cueElevation(x, y, angle, pull, spin, balls, table);
    this.pitch.position.set(0, spin.y * BALL_RADIUS * 0.45, -spin.x * BALL_RADIUS * 0.45);
    this.body.position.x = BALL_RADIUS + 6 + pull;
  }
}
