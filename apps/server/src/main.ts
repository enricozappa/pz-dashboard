import { z } from 'zod';
import { createApp } from './app.ts';
import { ftpsOptions } from './config/ftps.ts';
import { createLiveSource } from './live.ts';
import { mockSource } from './mock.ts';
import { startRefresh } from './refresh.ts';
import { createSnapshotStore } from './snapshot.ts';

function main() {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length === 1 && args[0] !== '--live')) throw new Error();
  const live = args[0] === '--live';
  const load = live ? createLiveSource(ftpsOptions()) : mockSource;
  const store = createSnapshotStore(live ? 'live' : 'mock');
  if (!live) store.update(mockSource());
  const port = z.coerce.number().int().min(1).max(65535).parse(process.env.PORT ?? 3000);
  const { app, hasViewers, closeViewers, publishSchedule } = createApp(store.read);
  const server = app.listen(port, () => {
    console.log(`Dashboard listening on port ${port} (${live ? 'live' : 'mock'}).`);
    // Start only after this process owns the listening port.
    const stop = startRefresh(load, store.update, hasViewers, publishSchedule);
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
