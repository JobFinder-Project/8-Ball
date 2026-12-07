import path from 'node:path';
import { pathToFileURL } from 'node:url';
export { startServer, engineFingerprint } from './server';
import { startServer } from './server';
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const app = await startServer({
    graceMs: Number(process.env.RECONNECT_GRACE_MS ?? 30000),
    workerCount: Number(process.env.WORKERS ?? 4),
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
