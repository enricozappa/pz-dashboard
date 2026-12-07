import { z } from 'zod';
import { createApp } from './app.ts';
import { loadProjectEnv, refreshSettingsSchema } from './config/env.ts';
import { ftpsOptions } from './config/ftps.ts';
import { createLiveSource } from './live.ts';
import { mockSource } from './mock.ts';
import { startRefresh } from './refresh.ts';
import { createSnapshotStore } from './snapshot.ts';

function main() {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length === 1 && args[0] !== '--live')) throw new Error();
  const live = args[0] === '--live';
  const env = loadProjectEnv();
  const { BROWSER_REFRESH_SECONDS, BACKEND_REFRESH_SECONDS } = refreshSettingsSchema.parse(env);
  const load = live ? createLiveSource(ftpsOptions(env)) : mockSource;
  const mode = live ? 'live' : 'mock';
  const store = createSnapshotStore(mode);
  if (!live) store.update(mockSource());
  const port = z.coerce.number().int().min(1).max(65535).parse(env.PORT ?? 3000);
  const { app, hasViewers, closeViewers, publishSchedule } = createApp(store.read, BROWSER_REFRESH_SECONDS);
  const server = app.listen(port);
  server.once('listening', () => {
    console.log(`Dashboard listening on port ${port} (${mode}).`);
    const stop = startRefresh(mode, BACKEND_REFRESH_SECONDS * 1000, load, store.update, hasViewers, publishSchedule);
    server.once('close', stop);
  });
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => {
      server.close();
      closeViewers();
    });
  }
  server.on('error', () => { console.error('Dashboard could not listen on the configured port.'); process.exitCode = 1; });
}

try { main(); } catch {
  console.error('Invalid dashboard arguments or server configuration.');
  process.exitCode = 1;
}
