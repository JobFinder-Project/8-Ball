import {
  createRack,
  createRandom,
  createPerfectRack,
  createTopologyRack,
  type Ball,
  type BreakPhysicsConfig,
  type TableGeometry,
} from '@sinuca/core';
import { createSupportRack } from '../../core/src/supportRack';
import { breakUniform } from '../../core/src/physics/breakRandom';
import { cabProfile } from './cabProfiles';

export const BREAK_PROFILES = [
  'standard',
  'CAB-PGS-B0',
  'CAB-PGS-B2',
  'CAB-HC-B0',
  'CAB-HC-B2',
  'CAB-LN-B0',
  'CAB-LN-B2',
  'LAB-LN-SUPPORT',
] as const;
export type BreakProfileId = (typeof BREAK_PROFILES)[number];
export const BREAK_PROFILE_VERSION = 'break-integration-1' as const;
export const isBreakProfile = (id: string): id is BreakProfileId =>
  BREAK_PROFILES.includes(id as BreakProfileId);

export function breakProfile(id: BreakProfileId): {
  id: BreakProfileId;
  config: Partial<BreakPhysicsConfig> | false;
  geometry: 'legacy' | 'B0' | 'B2' | 'support';
  spread?: number;
} {
  if (!isBreakProfile(id)) throw Error('Unknown break profile');
  if (id === 'standard') return { id, config: false, geometry: 'legacy' };
  const cab = cabProfile(id === 'LAB-LN-SUPPORT' ? 'CAB-LN-B2' : id);
  return {
    id,
    geometry: id === 'LAB-LN-SUPPORT' ? 'support' : id.endsWith('B2') ? 'B2' : 'B0',
    ...(id === 'LAB-LN-SUPPORT' ? { spread: 0.15 } : {}),
    config: cab.config,
  };
}

export interface BreakAssemblyOptions {
  readonly profile: BreakProfileId;
  readonly nextSeed: () => string;
}
export interface BreakAssembly {
  version: typeof BREAK_PROFILE_VERSION;
  profile: BreakProfileId;
  seed: string;
  geometry: ReturnType<typeof breakProfile>['geometry'];
  config: Partial<BreakPhysicsConfig> | false;
  /** Complete physical coordinates, excluding identities and textures. */
  centers: { slot: number; x: number; y: number }[];
}

/** Geometry/material/identity domains do not consume each other's random draws. */
export function assembleBreak(table: TableGeometry, profileId: BreakProfileId, seed: string) {
  const profile = breakProfile(profileId);
  const identities = createRandom(Math.floor(breakUniform(seed, 'rack-order', 15, 15) * 2 ** 32));
  let balls: Ball[];
  if (profile.geometry === 'legacy') {
    // Preserve the legacy distribution, but isolate its geometry from the visual shuffle.
    const geometryRandom = createRandom(Math.floor(breakUniform(seed, 'gap-x', 15, 15) * 2 ** 32));
    balls = createRack(table, geometryRandom);
    // Tiny x differences inside a row must never reorder its slots.
    // Legacy ±2° rotation stays below the half-row pitch used to classify rows.
    const apex = balls.find((b) => b.id === 1)!;
    const pitch = (57.15 * Math.sqrt(3)) / 2;
    const row = (b: Ball) => Math.round((b.x - apex.x) / pitch);
    const objects = balls.filter((b) => b.id !== 0).sort((a, b) => row(a) - row(b) || a.y - b.y);
    objects.forEach((b, i) => (b.physicalSlot = i + 1));
    balls[0]!.physicalSlot = 0;
    const labels = createPerfectRack(table, identities)
      .filter((b) => b.id !== 0)
      .sort((a, b) => a.x - b.x || a.y - b.y);
    objects.forEach((b, i) => {
      b.id = labels[i]!.id;
      b.orientation = labels[i]!.orientation;
    });
    balls.sort((a, b) => a.id - b.id);
  } else if (profile.geometry === 'support')
    balls = createSupportRack(table, identities, seed, profile.spread).balls;
  else
    balls = createTopologyRack(
      table,
      identities,
      seed,
      profile.geometry === 'B2' ? { opening: 0.025, jitter: 0.025 } : { opening: 0, jitter: 0 },
    ).balls;
  const assembly: BreakAssembly = {
    version: BREAK_PROFILE_VERSION,
    profile: profileId,
    seed: seed.toLowerCase(),
    geometry: profile.geometry,
    config: structuredClone(profile.config),
    centers: balls
      .map((b) => ({ slot: b.physicalSlot!, x: b.x, y: b.y }))
      .sort((a, b) => a.slot - b.slot),
  };
  return { balls, assembly };
}

export function validateAssembly(assembly: BreakAssembly) {
  if (
    assembly.version !== BREAK_PROFILE_VERSION ||
    !isBreakProfile(assembly.profile) ||
    !/^[a-f\d]{64}$/.test(assembly.seed)
  )
    throw Error('Unsupported physical assembly');
  const profile = breakProfile(assembly.profile);
  if (
    JSON.stringify(assembly.config) !== JSON.stringify(profile.config) ||
    assembly.geometry !== profile.geometry
  )
    throw Error('Physical profile/config mismatch');
}
