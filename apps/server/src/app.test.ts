import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { expect, test, vi } from 'vitest';
import { createApp } from './app.ts';
import { mockSource } from './mock.ts';
import { createSnapshotStore } from './snapshot.ts';
import { startRefresh } from './refresh.ts';

test('HTTP reads serve only the cached snapshot and local application health', async () => {
  const store = createSnapshotStore('mock');
  const { app, hasViewers } = createApp(store.read, 17);
  const server = app.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
    expect(await (await fetch(origin + '/health')).json()).toEqual({ status: 'ok' });
    const missing = await fetch(origin + '/dashboard');
    expect(missing.status).toBe(503);
    expect(missing.headers.get('X-Dashboard-Refresh-Seconds')).toBe('17');
    expect(await missing.json()).toEqual({ error: 'Dashboard observations are unavailable.' });
    store.update({ status: mockSource().status });
    for (let i = 0; i < 2; i++) {
      const response = await fetch(origin + '/dashboard?refresh=true');
      expect(response.status).toBe(200);
      expect(response.headers.get('X-Dashboard-Refresh-Seconds')).toBe('17');
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(response.headers.get('content-security-policy')).toBeTruthy();
      expect(response.headers.get('ratelimit')).toBeTruthy();
      expect(await response.json()).toEqual(store.read());
    }
    expect((await fetch(origin + '/dashboard', { method: 'POST' })).status).toBe(404);
    expect((await fetch(origin + '/dashboard/watch', { method: 'HEAD' })).status).toBe(200);
    expect((await fetch(origin + '/dashboard/watch')).status).toBe(406);
    expect(hasViewers()).toBe(false);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

test('only a scheduled tick with a connected viewer loads data', async () => {
  const store = createSnapshotStore('live');
  const { app, hasViewers, closeViewers, publishSchedule } = createApp(store.read, 30);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/dashboard`;
  const watch = (controller: AbortController) => fetch(url + '/watch', {
    headers: { Accept: 'text/event-stream' }, signal: controller.signal
  });
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  const load = vi.fn(mockSource);
  const intervalMs = 60_000;
  const stop = startRefresh(intervalMs, load, store.update, hasViewers, publishSchedule);
  const first = new AbortController();
  const second = new AbortController();
  try {
    await vi.advanceTimersByTimeAsync(2 * intervalMs + 10_000);
    expect(load).not.toHaveBeenCalled();
    expect((await fetch(url)).status).toBe(503);
    const response = await watch(first);
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    const reader = response.body!.getReader();
    const initial = new TextDecoder().decode((await reader.read()).value);
    expect(initial).toContain('event: schedule\ndata: {"remainingMs":50000,"syncing":false}');
    await vi.advanceTimersByTimeAsync(49_999);
    await watch(second);
    first.abort();
    expect((await fetch(url)).status).toBe(503);
    expect(load).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(load).toHaveBeenCalledTimes(1);
    const observed = (await (await fetch(url)).json()).players;
    expect(observed.state).toBe('fresh');
    second.abort();
    await vi.waitFor(() => expect(hasViewers()).toBe(false));
    await vi.advanceTimersByTimeAsync(2 * intervalMs);
    expect(load).toHaveBeenCalledTimes(1);
    const returning = new AbortController();
    await watch(returning);
    const retained = (await (await fetch(url)).json()).players;
    expect(retained).toMatchObject({
      at: observed.at, state: 'stale', value: { count: observed.value.count, characters: [
        { name: observed.value.characters[0].name, stats: { state: 'stale' } },
        { name: observed.value.characters[1].name, stats: { state: 'stale' } }
      ] }
    });
    expect(load).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(intervalMs);
    expect(load).toHaveBeenCalledTimes(2);
    expect(store.read()?.players.state).toBe('fresh');
    returning.abort();
  } finally {
    stop();
    first.abort();
    second.abort();
    closeViewers();
    await new Promise<void>(resolve => server.close(() => resolve()));
    vi.useRealTimers();
  }
});
