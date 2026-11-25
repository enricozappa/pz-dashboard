import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { expect, test } from 'vitest';
import { createApp } from './app.ts';
import { mockSource } from './mock.ts';
import { createSnapshotStore } from './snapshot.ts';

test('HTTP reads serve only the cached snapshot and local application health', async () => {
  const store = createSnapshotStore('mock');
  const server = createApp(store.read).listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
    expect(await (await fetch(origin + '/health')).json()).toEqual({ status: 'ok' });
    const missing = await fetch(origin + '/dashboard');
    expect(missing.status).toBe(503);
    expect(await missing.json()).toEqual({ error: 'Dashboard observations are unavailable.' });
    store.update({ status: mockSource().status });
    for (let i = 0; i < 2; i++) {
      const response = await fetch(origin + '/dashboard?refresh=true');
      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(response.headers.get('content-security-policy')).toBeTruthy();
      expect(response.headers.get('ratelimit')).toBeTruthy();
      expect(await response.json()).toEqual(store.read());
    }
    expect((await fetch(origin + '/dashboard', { method: 'POST' })).status).toBe(404);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
