import fs from 'node:fs';
import { createHash } from 'node:crypto';
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const root = 'docs/retomada-p0-03';
const target = `${root}/baseline.json`;
const visit = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const file = `${dir}/${e.name}`;
    if (e.name === 'node_modules' || e.name.startsWith('dist')) return [];
    return e.isDirectory() ? visit(file) : [file];
  });
if (fs.existsSync(target)) throw Error('Baseline already exists; do not overwrite');
const files = ['packages', 'apps', 'scripts']
  .flatMap(visit)
  .concat(['README.md', 'docs/roadmap.md', 'docs/fisica.md'])
  .sort()
  .map((file) => ({ file, sha256: digest(fs.readFileSync(file)) }));
fs.mkdirSync(root, { recursive: true });
fs.writeFileSync(
  target,
  JSON.stringify(
    { at: new Date().toISOString(), indexSha256: digest(fs.readFileSync('.git/index')), files },
    null,
    2,
  ),
);
console.log(JSON.stringify({ files: files.length, target }));
