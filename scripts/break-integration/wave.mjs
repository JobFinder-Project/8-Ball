import fs from 'node:fs';
import { gunzipSync } from 'node:zlib';
const root = 'docs/retomada-p0-03';
const comparison = JSON.parse(fs.readFileSync(`${root}/comparison.json`, 'utf8'));
const records = [];
for (const dataset of comparison.datasets.filter(
  (d) => d.scenario === 'strong' && d.profile !== 'standard',
)) {
  for (const index of [1, 2, 17, 32]) {
    const file = `${root}/${dataset.dir}/${String(index).padStart(3, '0')}.json.gz`;
    if (!fs.existsSync(file)) continue;
    const { result: r } = JSON.parse(gunzipSync(fs.readFileSync(file)).toString());
    const slots = new Map(r.initialPositions.map((p) => [p.id, p.slot]));
    const energy = r.compliant.initialEnergy;
    const first = Array(6).fill(null),
      peak = Array(6).fill(0),
      curve = [];
    r.dense.forEach((sample, i) => {
      const translational = Array(6).fill(0),
        rotational = Array(6).fill(0);
      for (const b of sample.balls) {
        if (!b.active) continue;
        const slot = slots.get(b.id);
        let row = 0;
        while (slot > ((row + 1) * (row + 2)) / 2) row++;
        const group = slot === 0 ? 0 : row + 1;
        translational[group] += 0.5 * (b.vx ** 2 + b.vy ** 2);
        rotational[group] += 0.2 * (b.ux ** 2 + b.uy ** 2 + b.side ** 2);
      }
      const timeMs = (sample.time - r.episode.start) * 1000;
      for (let group = 0; group < 6; group++) {
        peak[group] = Math.max(peak[group], translational[group] / energy);
        if (first[group] === null && translational[group] >= 0.01 * energy) first[group] = timeMs;
      }
      if (i % 10 === 0 || i === r.dense.length - 1)
        curve.push({
          timeMs,
          translational,
          rotational,
          globalElastic: sample.elastic,
          globalKinetic: sample.kinetic,
        });
    });
    records.push({
      profile: dataset.profile,
      seed: r.physicalSeed,
      source: file,
      incidentEnergyPerMassMm2S2: energy,
      firstAboveOnePercentIncidentMs: first,
      peakTranslationalFractionByGroup: peak,
      curve,
    });
  }
}
const result = {
  groups: ['cue', 'row0-apex', 'row1', 'row2', 'row3', 'row4'],
  units: 'mm²/s² per mass; time relative to first episode in milliseconds',
  definition:
    'All recorded accepted microstep states; first threshold uses all samples, display curve every tenth. Row kinetic energy is not row total mechanical energy. Elastic energy belongs to pairs and is shown globally only.',
  representativeIndicesChosenBeforeResults: [1, 2, 17, 32],
  records,
};
fs.writeFileSync(`${root}/wave.json`, JSON.stringify(result, null, 2));
process.stdout.write(
  JSON.stringify(
    records.map(({ profile, firstAboveOnePercentIncidentMs }) => ({
      profile,
      firstAboveOnePercentIncidentMs,
    })),
  ) + '\n',
);
