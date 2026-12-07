import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import type { Dashboard } from '@pz/shared';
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

test('serves the live startup snapshot immediately and gates later syncs on visible viewers', async () => {
  const store = createSnapshotStore('live');
  const { app, hasViewers, closeViewers, publishSchedule } = createApp(store.read, 30);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/dashboard`;
  const watch = (controller: AbortController) => fetch(url + '/watch', {
    headers: { Accept: 'text/event-stream' }, signal: controller.signal
  });
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  let finishStartup!: (data: ReturnType<typeof mockSource>) => void;
  const startup = new Promise<ReturnType<typeof mockSource>>(resolve => { finishStartup = resolve; });
  const load = vi.fn(async () => mockSource()).mockReturnValueOnce(startup);
  const intervalMs = 60_000;
  const stop = startRefresh('live', intervalMs, async () => store.update(await load()), () => store.update({}), hasViewers, publishSchedule);
  const first = new AbortController();
  const second = new AbortController();
  try {
    expect(hasViewers()).toBe(false);
    expect(load).toHaveBeenCalledTimes(1);
    expect((await fetch(url)).status).toBe(503);
    const response = await watch(first);
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    const reader = response.body!.getReader();
    const initial = new TextDecoder().decode((await reader.read()).value);
    expect(initial).toContain('event: schedule\ndata: {"remainingMs":60000,"syncing":true}');
    finishStartup(mockSource());
    const finished = new TextDecoder().decode((await reader.read()).value);
    expect(finished).toContain('event: schedule\ndata: {"remainingMs":60000,"syncing":false}');
    const cached = await fetch(url);
    expect(cached.status).toBe(200);
    expect(((await cached.json()) as Dashboard).players.state).toBe('fresh');
    await vi.advanceTimersByTimeAsync(intervalMs - 1);
    await watch(second);
    first.abort();
    expect((await fetch(url)).status).toBe(200);
    expect(load).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(load).toHaveBeenCalledTimes(2);
    const observed = ((await (await fetch(url)).json()) as Dashboard).players;
    expect(observed.state).toBe('fresh');
    second.abort();
    await vi.waitFor(() => expect(hasViewers()).toBe(false));
    await vi.advanceTimersByTimeAsync(2 * intervalMs);
    expect(load).toHaveBeenCalledTimes(2);
    const returning = new AbortController();
    await watch(returning);
    const retained = (await (await fetch(url)).json()).players;
    expect(retained).toMatchObject({
      at: observed.at, state: 'stale', value: { count: observed.value!.count,
        characters: observed.value!.characters.map(({ name }) => ({ name, stats: { state: 'stale' } })) }
    });
    expect(load).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(intervalMs);
    expect(load).toHaveBeenCalledTimes(3);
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
