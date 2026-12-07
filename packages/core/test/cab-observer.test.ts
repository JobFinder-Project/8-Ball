import { describe, it, expect } from 'vitest';
import { runCab } from '../../../scripts/cab/run';
describe('CAB — diagnóstico e snapshots de eventos são inertes', () => {
  it.each(['CAB-PGS-B2', 'CAB-HC-B2', 'CAB-LN-B2'])(
    'estado integral com/sem observação: %s',
    (variant) => {
      const observed = runCab(variant, 1, 'strong', true),
        silent = runCab(variant, 1, 'strong', false);
      expect(observed.finalAll).toEqual(silent.finalAll);
      expect(observed.passed).toBe(true);
      expect(observed.plus60TimingError).toBeLessThanOrEqual(0.00100001);
      expect(observed.plus60TimingError).toBeGreaterThanOrEqual(0);
      expect(observed.finite && observed.settled).toBe(true);
      if (variant.includes('-LN-')) {
        expect(observed.episode!.after.time - observed.episode!.before.time).toBeGreaterThan(0);
        expect(observed.episode!.natural.time).toBe(observed.episode!.start);
        expect(observed.episode!.natural.vx).toBeGreaterThan(0);
        expect(
          observed.compliant!.pairs.some((p) => p.activations > 1 && p.normalImpulse > 1),
        ).toBe(true);
      }
      expect(observed.afterImpactWindows).toHaveLength(5);
      expect(
        observed.afterImpactWindows.every((w) => w.timingError >= 0 && w.timingError <= 0.00100001),
      ).toBe(true);
    },
  );
});
