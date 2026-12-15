import { defaultMapTotalCells } from '@pz/shared';
import { z } from 'zod';
import { createApp } from './app.ts';
import { loadProjectEnv, readRefreshSettings } from './config/env.ts';
import { ftpsOptions } from './config/ftps.ts';
import { createLiveRefresh } from './live.ts';
import { logEvent } from './log.ts';
import { mockDeath, mockSource, previousMockObservation } from './mock.ts';
import { startRefresh } from './refresh.ts';
import { createSnapshotStore } from './snapshot.ts';

function main() {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length === 1 && args[0] !== '--live')) throw new Error();
  const live = args[0] === '--live';
  const env = loadProjectEnv();
  const mode = live ? 'live' : 'mock';
  const { BROWSER_REFRESH_SECONDS, BACKEND_REFRESH_SECONDS, IDLE_REFRESH_SECONDS } = readRefreshSettings(env, mode);
  const mapTotalCells = z.coerce.number().int().positive().default(defaultMapTotalCells).parse(env.MAP_TOTAL_CELLS);
  const store = createSnapshotStore(mode, undefined, mapTotalCells);
  const sync = live ? createLiveRefresh(ftpsOptions(env), store) : () => store.update(mockSource());
  if (!live) {
    store.update(previousMockObservation(), new Date(Date.now() - 3_600_000).toISOString());
    store.update({ ...mockSource(), deaths: [mockDeath()] });
  }
  const port = z.coerce.number().int().min(1).max(65535).parse(env.PORT ?? 3000);
  const dashboard = createApp(store.read, BROWSER_REFRESH_SECONDS, BACKEND_REFRESH_SECONDS);
  const server = dashboard.app.listen(port);
  server.once('listening', () => {
    console.log(`Dashboard listening on port ${port} (${mode}).`);
    const stop = startRefresh(mode, BACKEND_REFRESH_SECONDS * 1000, IDLE_REFRESH_SECONDS * 1000,
      sync, () => store.update({}), dashboard);
    server.once('close', stop);
  });
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => {
      server.close();
      dashboard.closeViewers();
    });
  }
  server.on('error', () => { logEvent('Dashboard could not listen on the configured port.', 'error'); process.exitCode = 1; });
}

try { main(); } catch {
  logEvent('Invalid dashboard arguments or server configuration.', 'error');
  process.exitCode = 1;
}
