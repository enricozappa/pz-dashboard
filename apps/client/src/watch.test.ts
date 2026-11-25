import { expect, test, vi } from 'vitest';
import { watchWhileVisible } from './watch.ts';

test('opens one connection while visible and closes it on hide, navigation and unmount', () => {
  const page = Object.assign(new EventTarget(), { visibilityState: 'hidden' });
  const browser = new EventTarget();
  const opened: string[] = [];
  const close = vi.fn();
  vi.stubGlobal('document', page);
  vi.stubGlobal('window', browser);
  vi.stubGlobal('EventSource', class {
    constructor(url: string) { opened.push(url); }
    close = close;
  });
  const stop = watchWhileVisible();
  try {
    expect(opened).toEqual([]);
    page.visibilityState = 'visible';
    page.dispatchEvent(new Event('visibilitychange'));
    browser.dispatchEvent(new Event('pageshow'));
    expect(opened).toEqual(['/api/v1/dashboard/watch']);
    page.visibilityState = 'hidden';
    page.dispatchEvent(new Event('visibilitychange'));
    expect(close).toHaveBeenCalledTimes(1);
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
