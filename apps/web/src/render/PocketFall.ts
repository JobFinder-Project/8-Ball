import { BALL_RADIUS, type Pocket, type Vec2 } from '@sinuca/core';

const smooth = (t: number) => {
  const k = Math.max(0, Math.min(1, t));
  return k * k * (3 - 2 * k);
};

/** Queda 2.5D para a câmera superior. A esfera entra no poço antes de apagar.
 * A altura de apresentação preserva a silhueta: atravessar o plano preto da
 * abertura cortava a esfera concentricamente, parecendo que ela encolhia.
 * A profundidade é comunicada pelo escurecimento uniforme, não por esse recorte.
 */
export function pocketFallPose(from: Vec2, pocket: Pocket, progress: number) {
  const t = Math.max(0, Math.min(1, progress));
  const entry = smooth(t / 0.45);
  const sink = smooth((t - 0.3) / 0.7);
  return {
    x: from.x + (pocket.center.x - from.x) * entry,
    z: from.y + (pocket.center.y - from.y) * entry,
    height: BALL_RADIUS * (1 - 0.35 * sink),
    darkness: smooth((t - 0.25) / 0.7),
  };
}
