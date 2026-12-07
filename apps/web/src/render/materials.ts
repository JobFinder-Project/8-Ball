import {
  AlwaysDepth,
  Color,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
} from 'three';
import { createFeltTextures } from './textures/feltTexture';
import { createWoodTextures, MAPLE, WALNUT } from './textures/woodTexture';

export const FELT_COLOR = '#1c6a52';

/** A abertura substitui também a profundidade da madeira dentro do círculo.
 * Só pintar preto deixava a madeira invisível cortando a bola durante a queda.
 */
export function createPocketOpeningMaterial(): MeshBasicMaterial {
  return new MeshBasicMaterial({
    vertexColors: true,
    toneMapped: false,
    depthTest: true,
    depthFunc: AlwaysDepth,
    depthWrite: true,
  });
}

export function createMaterials(maxAnisotropy: number) {
  const felt = createFeltTextures(maxAnisotropy);
  const walnut = createWoodTextures(WALNUT, 900, maxAnisotropy, 3);
  const maple = createWoodTextures(MAPLE, 600, maxAnisotropy, 9);

  return {
    felt: new MeshPhysicalMaterial({
      color: new Color(FELT_COLOR),
      map: felt.map,
      bumpMap: felt.bumpMap,
      bumpScale: 0.35,
      roughness: 1,
      specularIntensity: 0,
      sheen: 0.2,
      sheenRoughness: 0.75,
      sheenColor: new Color('#4fae8c'),
      envMapIntensity: 0.1,
    }),
    cushion: new MeshPhysicalMaterial({
      color: new Color('#185f49'),
      map: felt.map,
      bumpMap: felt.bumpMap,
      bumpScale: 0.35,
      roughness: 0.92,
      sheen: 1,
      sheenRoughness: 0.7,
      sheenColor: new Color('#4fae8c'),
      envMapIntensity: 0.25,
    }),
    rail: new MeshPhysicalMaterial({
      map: walnut.map,
      roughnessMap: walnut.roughnessMap,
      roughness: 0.55,
      clearcoat: 0.85,
      clearcoatRoughness: 0.18,
      envMapIntensity: 0.7,
    }),
    pocketOpening: createPocketOpeningMaterial(),
    pocketRim: new MeshBasicMaterial({
      color: '#493027',
      toneMapped: false,
      depthTest: false,
      depthWrite: false,
    }),
    pearl: new MeshPhysicalMaterial({
      color: '#efe9db',
      roughness: 0.22,
      clearcoat: 1,
      iridescence: 0.7,
      iridescenceIOR: 1.6,
      envMapIntensity: 1,
    }),
    spot: new MeshStandardMaterial({
      color: '#e9e4d4',
      roughness: 0.9,
      transparent: true,
      opacity: 0.75,
    }),
    slate: new MeshStandardMaterial({ color: '#050806', roughness: 1 }),
    shaft: new MeshPhysicalMaterial({
      map: maple.map,
      roughnessMap: maple.roughnessMap,
      roughness: 0.4,
      clearcoat: 0.6,
      clearcoatRoughness: 0.2,
      envMapIntensity: 0.8,
    }),
    butt: new MeshPhysicalMaterial({
      map: walnut.map,
      roughness: 0.35,
      clearcoat: 1,
      clearcoatRoughness: 0.08,
      envMapIntensity: 1,
    }),
    ferrule: new MeshPhysicalMaterial({ color: '#f4f0e4', roughness: 0.3, clearcoat: 0.5 }),
    tip: new MeshStandardMaterial({ color: '#3e7fbf', roughness: 0.85 }),
    ring: new MeshPhysicalMaterial({ color: '#c9a24a', metalness: 1, roughness: 0.25 }),
    wrap: new MeshStandardMaterial({ color: '#1b1612', roughness: 0.8 }),
    bumper: new MeshStandardMaterial({ color: '#0b0b0b', roughness: 0.7 }),
  };
}

export type Materials = ReturnType<typeof createMaterials>;
