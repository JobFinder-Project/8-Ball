import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { DEFAULT_PHYSICS, TABLE_7FT } from '../../packages/core/src';
import { physicalSeed, type RunExperiment } from '../sbp2/run';
export const SCHEMA = 3;
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object')
    return `{${Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => JSON.stringify(k) + ':' + canonical(v))
      .join(',')}}`;
  return JSON.stringify(value);
}
export const hash = (text: string | Buffer) => createHash('sha256').update(text).digest('hex');
function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? sources(`${dir}/${e.name}`)
      : e.name.endsWith('.ts')
        ? [`${dir}/${e.name}`]
        : [],
  );
}
export function engineIdentity() {
  const paths = [
    ...sources('packages/core/src'),
    'scripts/sbp2/run.ts',
    'scripts/fixtures/rack-v0.ts',
    'scripts/lib/break-metrics.ts',
    'scripts/sbp3/profiles.ts',
  ].sort();
  const files = paths.map((path) => ({ path, sha256: hash(readFileSync(path)) }));
  return { fingerprint: hash(canonical(files)), files };
}
export function identity(
  engine: ReturnType<typeof engineIdentity>,
  variant: string,
  seed: number,
  experiment: RunExperiment,
) {
  return {
    schema: SCHEMA,
    engine: engine.fingerprint,
    variant,
    seed,
    physicalSeed: physicalSeed(seed),
    experiment,
    params: DEFAULT_PHYSICS,
    table: TABLE_7FT,
  };
}
export function assertCompatible(actual: unknown, expected: unknown) {
  if (canonical(actual) !== canonical(expected))
    throw Error(
      'Incompatible result identity: schema, source fingerprint, seed or configuration changed. Use a new directory.',
    );
}
