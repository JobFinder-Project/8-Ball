import path from 'node:path';
import { pathToFileURL } from 'node:url';
export { startServer, engineFingerprint } from './server';
import { startServer } from './server';
import { isBreakProfile } from '../../../packages/game/src/breakProfiles';
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const profile = process.env.EXPERIMENTAL_BREAK_PROFILE ?? 'standard';
  if (!isBreakProfile(profile)) throw Error('Unknown EXPERIMENTAL_BREAK_PROFILE');
  const app = await startServer({
    graceMs: Number(process.env.RECONNECT_GRACE_MS ?? 30000),
    workerCount: Number(process.env.WORKERS ?? 4),
    breakProfile: profile,
  });
  process.stdout.write(`Sinuca autoritativa em http://${app.host}:${app.port}\n`);
  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    void app.close().then(() => {
      process.exitCode = 0;
    });
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}
