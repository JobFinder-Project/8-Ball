import { Color, Float32BufferAttribute, Group, Mesh, RingGeometry } from 'three';
import type { Materials } from '../materials';
import { POCKET_SEGMENTS, pocketLayout } from './layout';
import { createPocketRim, type PocketProfile } from './pocketProfile';

/** Abertura 2.5D para a câmera superior: um círculo único, com profundidade sombreada.
 * Não sobrepõe poços em planos diferentes nem expõe a base preta pelas gargantas.
 */
export function buildPocketModel(profile: PocketProfile, mat: Materials): Group {
  const p = profile.pocket;
  const group = new Group();
  group.name = `pocket-${p.id}`;
  const layout = pocketLayout(p);
  const opening = new RingGeometry(0, p.radius, POCKET_SEGMENTS, 24).rotateX(-Math.PI / 2);
  const positions = opening.getAttribute('position');
  const colors: number[] = [];
  const edgeColor = new Color('#493027'),
    dark = new Color('#080504');
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i),
      z = positions.getZ(i);
    const radius = Math.hypot(x, z);
    const back = radius > 0 ? Math.max(0, (x * p.axis.x + z * p.axis.y) / radius) : 0;
    // Faixa estreita no lado de trás: profundidade sem mudar a silhueta circular.
    const mix = Math.pow(Math.min(1, radius / p.radius), 18) * (0.15 + back * 0.85);
    const color = dark.clone().lerp(edgeColor, mix);
    colors.push(color.r, color.g, color.b);
  }
  opening.setAttribute('color', new Float32BufferAttribute(colors, 3));
  const aperture = new Mesh(opening, mat.pocketOpening);
  aperture.name = 'pocket-aperture';
  aperture.position.set(p.center.x, layout.top, p.center.y);
  // Mesa primeiro; abertura depois; bolas e taco continuam à frente.
  aperture.renderOrder = -1;
  group.add(aperture);

  const lip = new Mesh(createPocketRim(profile), mat.pocketRim);
  lip.name = 'pocket-lip';
  lip.position.set(p.center.x, 0, p.center.y);
  lip.renderOrder = -0.5;
  group.add(lip);
  return group;
}
