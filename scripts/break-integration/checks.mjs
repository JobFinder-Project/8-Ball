import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
const dir = `docs/retomada-p0-03/checks-${Date.now()}`;
fs.mkdirSync(dir, { recursive: true });
const commands = [
  ['types', ['run', 'typecheck']],
  ['research-types', ['exec', '--', 'tsc', '-p', 'scripts/break-integration', '--noEmit']],
  ['lint-code', ['exec', '--', 'eslint', 'packages', 'apps', 'scripts']],
  ['tests', ['test']],
  ['build-web', ['run', 'build']],
  ['build-single', ['run', 'build:single']],
  ['build-server', ['run', 'build:server']],
];
const results = [];
for (const [label, args] of commands) {
  const began = performance.now();
  const output = [];
  const child = spawn('npm', args, { stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', (data) => output.push(data));
  child.stderr.on('data', (data) => output.push(data));
  const code = await new Promise((resolve) => child.on('close', resolve));
  const bytes = Buffer.concat(output);
  const file = `${dir}/${label}.log`;
  fs.writeFileSync(file, bytes);
  const row = {
    command: ['npm', ...args],
    code,
    seconds: (performance.now() - began) / 1000,
    file,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
  results.push(row);
  fs.writeFileSync(`${dir}/summary.json`, JSON.stringify(results, null, 2));
  process.stdout.write(JSON.stringify(row) + '\n');
  if (code !== 0) {
    process.exitCode = 1;
    break;
  }
}
