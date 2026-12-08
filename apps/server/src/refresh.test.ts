import { expect, test, vi } from 'vitest';
import { startRefresh } from './refresh.ts';
import { readRefreshSettings } from './config/env.ts';
import { createSnapshotStore } from './snapshot.ts';
import type { Sources } from './sources.ts';

test.each([
  ['mock', 5, 10], ['live', 30, 60]
] as const)('uses %s refresh defaults and accepts independent overrides in whole seconds', (mode, browser, backend) => {
  const defaults = { BROWSER_REFRESH_SECONDS: browser, BACKEND_REFRESH_SECONDS: backend, IDLE_REFRESH_SECONDS: 300 };
  expect(readRefreshSettings({}, mode)).toEqual(defaults);
  expect(readRefreshSettings({ BROWSER_REFRESH_SECONDS: '45' }, mode))
    .toEqual({ ...defaults, BROWSER_REFRESH_SECONDS: 45 });
  expect(readRefreshSettings({ BACKEND_REFRESH_SECONDS: '20' }, mode))
    .toEqual({ ...defaults, BACKEND_REFRESH_SECONDS: 20 });
  expect(readRefreshSettings({ IDLE_REFRESH_SECONDS: '90' }, mode)).toEqual({ ...defaults, IDLE_REFRESH_SECONDS: 90 });
  for (const invalid of ['', '0', '-1', '2.5', 'soon', '2147484']) {
    expect(() => readRefreshSettings({ BROWSER_REFRESH_SECONDS: invalid }, mode)).toThrow();
    expect(() => readRefreshSettings({ BACKEND_REFRESH_SECONDS: invalid }, mode)).toThrow();
    expect(() => readRefreshSettings({ IDLE_REFRESH_SECONDS: invalid }, mode)).toThrow();
  }
});

test('a failed live startup retries on the idle schedule and shares the in-flight sync with returning viewers', async () => {
  vi.useFakeTimers();
  const store = createSnapshotStore('live');
  let finishIdle!: (data: Sources) => void;
  const pending = new Promise<Sources>(resolve => { finishIdle = resolve; });
  const load = vi.fn().mockRejectedValueOnce(new Error()).mockReturnValueOnce(pending).mockResolvedValue({});
  const schedule = vi.fn();
  let setWatching!: (watching: boolean) => void;
  const stop = startRefresh('live', 1000, 5500, async () => store.update(await load()), () => store.update({}), {
    watchViewers(listener) {
      setWatching = listener;
      listener(false);
      return () => {};
    },
    publishSchedule: schedule
  });
  try {
    await vi.advanceTimersByTimeAsync(5499);
    expect(load).toHaveBeenCalledTimes(1);
    expect(store.read()).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(schedule).toHaveBeenLastCalledWith(Date.now() + 500, true);
    setWatching(true);
    await vi.advanceTimersByTimeAsync(500);
    expect(load).toHaveBeenCalledTimes(2);
    finishIdle({ ini: 'Mods=Demo' });
    await vi.advanceTimersByTimeAsync(0);
    expect(store.read()?.mods).toMatchObject({ state: 'fresh', value: ['Demo'] });
    expect(schedule).toHaveBeenLastCalledWith(Date.now() + 1000, false);
    await vi.advanceTimersByTimeAsync(1000);
    expect(load).toHaveBeenCalledTimes(3);
  } finally {
    stop();
    vi.useRealTimers();
  }
});

test('waits for the timer, skips overlapping refreshes and recovers on a later tick', async () => {
  vi.useFakeTimers();
  let finish!: (data: Sources) => void;
  const pending = new Promise<Sources>(resolve => { finish = resolve; });
  const load = vi.fn().mockReturnValueOnce(pending).mockRejectedValueOnce(new Error()).mockResolvedValue({});
  const update = vi.fn(createSnapshotStore('mock').update);
  const info = vi.spyOn(console, 'info').mockImplementation(() => {});
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const schedule = vi.fn();
  const intervalMs = 17_000;
  const initialTick = Date.now() + intervalMs;
  const stop = startRefresh('mock', intervalMs, 300_000, async () => update(await load()), () => update({}), {
    watchViewers(listener) { listener(true); return () => {}; },
    publishSchedule: schedule
  });
  try {
    expect(load).not.toHaveBeenCalled();
    expect(schedule).toHaveBeenLastCalledWith(initialTick, false);
    await vi.advanceTimersByTimeAsync(intervalMs);
    expect(load).toHaveBeenCalledTimes(1);
    expect(schedule).toHaveBeenLastCalledWith(initialTick + intervalMs, true);
    await vi.advanceTimersByTimeAsync(intervalMs);
    expect(load).toHaveBeenCalledTimes(1);
    finish({ ini: 'Mods=Demo' });
    await vi.advanceTimersByTimeAsync(2 * intervalMs);
    expect(load).toHaveBeenCalledTimes(3);
    expect(schedule).toHaveBeenLastCalledWith(initialTick + 4 * intervalMs, false);
    expect(update.mock.calls).toEqual([[{ ini: 'Mods=Demo' }], [{}], [{}]]);
    const lines = info.mock.calls.map(([line]) => line);
    expect(lines.filter(line => line.includes('sync started (scheduled)'))).toHaveLength(3);
    expect(lines.filter(line => /sync finished in \d+ ms/.test(line))).toHaveLength(3);
    expect(lines.some(line => line.includes('mods fresh'))).toBe(true);
    expect(lines.some(line => line.includes('mods stale'))).toBe(true);
    expect(lines.join('\n')).not.toContain('Demo');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('previous sync is still running'));
  } finally {
    stop();
    vi.restoreAllMocks();
    vi.useRealTimers();
  }
});
