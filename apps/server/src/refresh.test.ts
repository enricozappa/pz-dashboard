import { expect, test, vi } from 'vitest';
import { startRefresh } from './refresh.ts';
import { createSnapshotStore } from './snapshot.ts';
import type { Sources } from './sources.ts';

test('waits for the timer, skips overlapping refreshes and recovers on a later tick', async () => {
  vi.useFakeTimers();
  let finish!: (data: Sources) => void;
  const pending = new Promise<Sources>(resolve => { finish = resolve; });
  const load = vi.fn().mockReturnValueOnce(pending).mockRejectedValueOnce(new Error()).mockResolvedValue({});
  const update = vi.fn(createSnapshotStore('mock').update);
  const info = vi.spyOn(console, 'info').mockImplementation(() => {});
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const schedule = vi.fn();
  const initialTick = Date.now() + 300_000;
  const stop = startRefresh(load, update, () => true, schedule);
  try {
    expect(load).not.toHaveBeenCalled();
    expect(schedule).toHaveBeenLastCalledWith(initialTick, false);
    await vi.advanceTimersByTimeAsync(300_000);
    expect(load).toHaveBeenCalledTimes(1);
    expect(schedule).toHaveBeenLastCalledWith(initialTick + 300_000, true);
    await vi.advanceTimersByTimeAsync(300_000);
    expect(load).toHaveBeenCalledTimes(1);
    finish({ ini: 'Mods=Demo' });
    await vi.advanceTimersByTimeAsync(600_000);
    expect(load).toHaveBeenCalledTimes(3);
    expect(schedule).toHaveBeenLastCalledWith(initialTick + 1_200_000, false);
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
