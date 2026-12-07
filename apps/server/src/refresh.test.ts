import { expect, test, vi } from 'vitest';
import { startRefresh } from './refresh.ts';
import { readRefreshSettings } from './config/env.ts';
import { createSnapshotStore } from './snapshot.ts';
import type { Sources } from './sources.ts';

test.each([
  ['mock', 5, 10], ['live', 30, 60]
] as const)('uses %s refresh defaults and accepts independent overrides in whole seconds', (mode, browser, backend) => {
  expect(readRefreshSettings({}, mode)).toEqual({ BROWSER_REFRESH_SECONDS: browser, BACKEND_REFRESH_SECONDS: backend });
  expect(readRefreshSettings({ BROWSER_REFRESH_SECONDS: '45' }, mode))
    .toEqual({ BROWSER_REFRESH_SECONDS: 45, BACKEND_REFRESH_SECONDS: backend });
  expect(readRefreshSettings({ BACKEND_REFRESH_SECONDS: '20' }, mode))
    .toEqual({ BROWSER_REFRESH_SECONDS: browser, BACKEND_REFRESH_SECONDS: 20 });
  for (const invalid of ['', '0', '-1', '2.5', 'soon', '2147484']) {
    expect(() => readRefreshSettings({ BROWSER_REFRESH_SECONDS: invalid }, mode)).toThrow();
    expect(() => readRefreshSettings({ BACKEND_REFRESH_SECONDS: invalid }, mode)).toThrow();
  }
});

test('a failed live startup sync retries only on a later tick with a viewer', async () => {
  vi.useFakeTimers();
  const store = createSnapshotStore('live');
  let failStartup!: (error: Error) => void;
  const startup = new Promise<Sources>((_, reject) => { failStartup = reject; });
  const load = vi.fn().mockReturnValueOnce(startup).mockResolvedValue({ ini: 'Mods=Demo' });
  const schedule = vi.fn();
  let visible = false;
  const stop = startRefresh('live', 1000, async () => store.update(await load()), () => store.update({}), () => visible, schedule);
  try {
    visible = true;
    await vi.advanceTimersByTimeAsync(1000);
    expect(schedule).toHaveBeenLastCalledWith(Date.now() + 1000, true);
    expect(load).toHaveBeenCalledTimes(1);
    failStartup(new Error());
    await vi.advanceTimersByTimeAsync(0);
    expect(schedule).toHaveBeenLastCalledWith(Date.now() + 1000, false);
    expect(store.read()).toBeUndefined();
    visible = false;
    await vi.advanceTimersByTimeAsync(1000);
    expect(load).toHaveBeenCalledTimes(1);
    visible = true;
    await vi.advanceTimersByTimeAsync(1000);
    expect(load).toHaveBeenCalledTimes(2);
    expect(store.read()?.mods).toMatchObject({ state: 'fresh', value: ['Demo'] });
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
  const stop = startRefresh('mock', intervalMs, async () => update(await load()), () => update({}), () => true, schedule);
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
