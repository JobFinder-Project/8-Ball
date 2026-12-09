import fs from 'node:fs';
import { TABLE_7FT, TABLE_9FT } from '../../packages/core/src';
import { MatchController } from '../../packages/game/src/MatchController';
import { BREAK_PROFILES } from '../../packages/game/src/breakProfiles';
import { physicalSeed } from '../sbp2/run';
const rows = [];
for (const profile of BREAK_PROFILES)
  for (const spec of [TABLE_7FT, TABLE_9FT]) {
    const game = new MatchController(undefined, undefined, undefined, false, undefined, spec, {
      profile,
      nextSeed: () => physicalSeed(51001),
    });
    game.setPower(1);
    if (!game.shoot()) throw Error('Shot rejected');
    for (let i = 0; i < 250 && !game.physicsExecution; i++) game.tick(0.001);
    const receipt = game.physicsExecution;
    if (
      !receipt ||
      (profile.includes('-LN-') && receipt.solver !== 'LN') ||
      (profile === 'LAB-LN-SUPPORT' && receipt.solver !== 'LN') ||
      (profile.includes('-HC-') && receipt.solver !== 'HC') ||
      ((profile === 'standard' || profile.includes('-PGS-')) &&
        !['cluster', 'isolated'].includes(receipt.solver))
    )
      throw Error('Executed solver mismatch');
    rows.push({ tableLength: spec.length, physics: game.physics, execution: receipt });
  }
fs.writeFileSync('docs/retomada-p0-03/active-profiles.json', JSON.stringify(rows, null, 2));
process.stdout.write(
  JSON.stringify(
    rows.map((r) => ({
      profile: r.physics!.profile,
      table: r.tableLength,
      solver: r.execution.solver,
      substeps: r.execution.substeps,
    })),
  ) + '\n',
);
