import { configuration, type RunExperiment } from '../sbp2/run';
import { profile } from '../sbp3/profiles';

export function experiment(name: string): RunExperiment {
  if (['V0', 'V1', 'V3', 'V7', 'V8', 'V9', 'V10'].includes(name))
    return { rack: name === 'V0' ? 'legacy' : undefined, config: configuration(name) ?? undefined };
  if (name === 'V17-hunt')
    return {
      scenario: 'strong',
      rack: 'micro',
      physicalGap: 0.05,
      config: {
        deformable: true,
        restitutionVariation: 0.03,
        stiffnessVariation: 0.025,
        ballFriction: 0.05,
        frictionVariation: 0.15,
        contactModel: {
          damping: 'global',
          youngPa: 10500000000,
          poisson: 0.3,
          allowCushions: true,
        },
      },
    };
  return profile(name);
}
export const MAIN = [
  'V0',
  'V1',
  'V3',
  'V7',
  'V8',
  'V9',
  'V10',
  'V12',
  'V13-local',
  'V13-visco',
  'V15-0.050',
  'V17',
  'V17-hunt',
];
export const CONTROLS = [
  'moderate',
  'offset',
  'mirror',
  'angle-plus',
  'angle-minus',
  'follow',
  'draw',
];
