export interface CompliantOptions {
  damping: 'global' | 'local' | 'viscoelastic' | 'ln-energy' | 'ln-frozen';
  youngPa: number;
  poisson: number;
  /** mm, fixed physical activation scale for the local law. */
  activationCompression: number;
  /** mm/s, smooth low-speed regularization; not a new random variable. */
  localSpeedScale: number;
  referenceSpeed: number;
  effectiveGap: number;
  allowCushions: boolean;
  step: number;
  /** Transactional laboratory step: failed attempts publish no state or events. */
  transactional: boolean;
  /** Isolated e-only calibration; false preserves the published LN approximation. */
  lnCalibration: boolean;
}
export const DEFAULT_COMPLIANT_OPTIONS: Readonly<CompliantOptions> = Object.freeze({
  damping: 'global',
  youngPa: 5e9,
  poisson: 0.34,
  activationCompression: 0.001,
  localSpeedScale: 1,
  referenceSpeed: 3000,
  effectiveGap: 0,
  allowCushions: false,
  step: 1e-6,
  transactional: false,
  lnCalibration: false,
});
export function compliantOptions(
  options: Partial<CompliantOptions> = {},
): Readonly<CompliantOptions> {
  const result = { ...DEFAULT_COMPLIANT_OPTIONS, ...options };
  if (
    !['global', 'local', 'viscoelastic', 'ln-energy', 'ln-frozen'].includes(result.damping) ||
    !(result.youngPa > 0 && result.youngPa <= 20e9) ||
    !(result.poisson >= 0 && result.poisson < 0.5) ||
    !(result.activationCompression > 0 && result.activationCompression <= 0.01) ||
    !(result.localSpeedScale > 0 && result.localSpeedScale <= 100) ||
    !(result.referenceSpeed >= 150 && result.referenceSpeed <= 9000) ||
    !(result.effectiveGap >= 0 && result.effectiveGap <= 0.1) ||
    !(result.step > 0 && result.step <= 4e-6) ||
    typeof result.allowCushions !== 'boolean' ||
    typeof result.transactional !== 'boolean' ||
    typeof result.lnCalibration !== 'boolean' ||
    (result.damping.startsWith('ln-') && !result.transactional)
  )
    throw Error('Invalid experimental contact configuration');
  return Object.freeze(result);
}
