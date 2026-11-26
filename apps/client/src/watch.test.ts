import { expect, test, vi } from 'vitest';
import { watchWhileVisible } from './watch.ts';

test('opens one connection while visible and closes it on hide, navigation and unmount', () => {
  const page = Object.assign(new EventTarget(), { visibilityState: 'hidden' });
  const browser = new EventTarget();
  const opened: string[] = [];
  const close = vi.fn();
  vi.stubGlobal('document', page);
  vi.stubGlobal('window', browser);
  const streams: EventTarget[] = [];
  vi.stubGlobal('EventSource', class extends EventTarget {
    constructor(url: string) { super(); opened.push(url); streams.push(this); }
    close = close;
  });
  const onSchedule = vi.fn();
  const stop = watchWhileVisible(onSchedule);
  try {
    expect(opened).toEqual([]);
    page.visibilityState = 'visible';
    page.dispatchEvent(new Event('visibilitychange'));
    browser.dispatchEvent(new Event('pageshow'));
    expect(opened).toEqual(['/api/v1/dashboard/watch']);
    const schedule = { remainingMs: 123456, syncing: false };
    streams[0].dispatchEvent(new MessageEvent('schedule', { data: JSON.stringify(schedule) }));
    expect(onSchedule).toHaveBeenLastCalledWith(schedule);
    page.visibilityState = 'hidden';
    page.dispatchEvent(new Event('visibilitychange'));
    expect(close).toHaveBeenCalledTimes(1);
    expect(onSchedule).toHaveBeenLastCalledWith(null);
    page.visibilityState = 'visible';
    page.dispatchEvent(new Event('visibilitychange'));
    browser.dispatchEvent(new Event('pagehide'));
    expect(close).toHaveBeenCalledTimes(2);
    browser.dispatchEvent(new Event('pageshow'));
    expect(opened).toHaveLength(3);
    stop();
    page.dispatchEvent(new Event('visibilitychange'));
    expect(close).toHaveBeenCalledTimes(3);
    expect(opened).toHaveLength(3);
  } finally {
    stop();
    vi.unstubAllGlobals();
  }
});
