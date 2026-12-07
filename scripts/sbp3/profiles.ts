import type { RunExperiment } from '../sbp2/run';
export function profile(name: string, scenario = 'strong'): RunExperiment {
  const base = {
    deformable: true,
    restitutionVariation: 0,
    ballFriction: 0,
    stiffnessVariation: 0,
  };
  const result: RunExperiment = { scenario, config: { ...base } };
  if (name === 'V0') return { scenario, rack: 'legacy' };
  if (name === 'V1') return { scenario };
  if (name === 'V7') return result;
  if (name === 'V12') return { ...result, rack: 'legacy' };
  if (name === 'V13-local') result.config!.contactModel = { damping: 'local' };
  else if (name === 'V13-visco') result.config!.contactModel = { damping: 'viscoelastic' };
  else if (name.startsWith('V14-'))
    result.config!.contactModel = {
      youngPa: Number(name.slice(4)) * 1e9,
      poisson: name === 'V14-10.5' ? 0.3 : 0.34,
    };
  else if (name.startsWith('V15-')) {
    result.rack = 'micro';
    result.physicalGap = Number(name.slice(4));
  } else if (name.startsWith('V16-'))
    result.config!.contactModel = { effectiveGap: Number(name.slice(4)) };
  else if (name.startsWith('V17')) {
    result.rack = 'micro';
    result.physicalGap = 0.025;
    result.config = {
      ...base,
      stiffnessVariation: 0.025,
      restitutionVariation: 0.03,
      ballFriction: 0.05,
      frictionVariation: 0.15,
      contactModel: { damping: 'viscoelastic', youngPa: 10.5e9, poisson: 0.3, allowCushions: true },
    };
  } else if (!['V13-local', 'V13-visco'].includes(name)) throw Error(`Unknown profile ${name}`);
  return result;
}
