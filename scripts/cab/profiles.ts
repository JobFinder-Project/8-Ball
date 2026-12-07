import type { BreakPhysicsConfig } from '../../packages/core/src';
export const VARIANTS = [
  'CAB-PGS-B0',
  'CAB-PGS-B2',
  'CAB-HC-B0',
  'CAB-HC-B2',
  'CAB-LN-B0',
  'CAB-LN-B2',
] as const;
export type CabVariant = (typeof VARIANTS)[number];
export function cabProfile(name: string) {
  if (!VARIANTS.includes(name as CabVariant)) throw Error('Unknown CAB variant');
  const variable = name.endsWith('B2'),
    model = name.split('-')[1]!;
  const config: Partial<BreakPhysicsConfig> | false =
    model === 'PGS'
      ? false
      : {
          deformable: true,
          restitutionVariation: 0,
          stiffnessVariation: 0,
          ballFriction: 0,
          frictionVariation: 0,
          contactModel: {
            damping: model === 'LN' ? 'ln-energy' : 'global',
            youngPa: 5e9,
            poisson: 0.34,
            allowCushions: true,
            transactional: true,
            lnCalibration: model === 'LN',
            step: 1e-6,
            localSpeedScale: 1,
          },
        };
  return {
    name: name as CabVariant,
    model,
    geometry: variable ? 'B2' : 'B0',
    rack: { opening: variable ? 0.025 : 0, jitter: variable ? 0.025 : 0 },
    config,
  };
}
export const CAB_SCENARIOS = [
  'strong',
  'moderate',
  'weak',
  'offset-plus',
  'offset-minus',
  'angle-plus',
  'angle-minus',
  'follow',
  'draw',
  'mixed',
] as const;
