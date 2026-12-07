import { formatCountdown, type Dashboard } from '@pz/shared';
import { logEvent } from './log.ts';
import type { Sources } from './sources.ts';

export function startRefresh(
  mode: Dashboard['mode'],
  intervalMs: number,
  load: () => Sources | Promise<Sources>,
  update: (data: Sources) => Dashboard | undefined,
  hasViewers: () => boolean,
  publishSchedule: (nextTick: number, syncing: boolean) => void
) {
  let nextTick = Date.now() + intervalMs;
  let stopped = false;
  let running = false;
  let idle = false;
  function showCountdown() {
    const remaining = formatCountdown(nextTick - Date.now());
    const message = `Next scheduled sync in ${remaining}${hasViewers() ? '' : ' (no viewers)'}`;
    if (process.stdout.isTTY) {
      process.stdout.clearLine(0);
      process.stdout.cursorTo(0);
      process.stdout.write(message);
    } else {
      logEvent(message);
    }
  }
  async function refresh(trigger: 'startup' | 'scheduled') {
    nextTick = Date.now() + intervalMs;
    const shouldSync = trigger === 'startup' || hasViewers();
    publishSchedule(nextTick, running || shouldSync);
    if (running) {
      logEvent('Scheduled sync skipped. The previous sync is still running.', 'warn');
      return;
    }
    if (!shouldSync) {
      if (!idle) {
        update({}); // A missed tick makes the previous observations stale.
        logEvent('Scheduled sync paused. No dashboard viewers.');
        idle = true;
      }
      return;
    }
    idle = false;
    running = true;
    const started = performance.now();
    logEvent(`Dashboard sync started (${trigger}).`);
    let snapshot: Dashboard | undefined;
    try {
      snapshot = update(await load());
    } catch {
      logEvent('Dashboard refresh incomplete.', 'warn');
      snapshot = update({});
    } finally {
      running = false;
      if (!stopped) publishSchedule(nextTick, false);
    }
    const summary = snapshot
      ? `Server ${snapshot.server.state}, players ${snapshot.players.state}, mods ${snapshot.mods.state}, ` +
        `Workshop IDs ${snapshot.workshopIds.state}, world ${snapshot.world.state}, version ${snapshot.gameVersion.state}, ` +
        `restart ${snapshot.lastRestartAt.state}, uptime ${snapshot.uptimeSeconds.state}.`
      : 'No snapshot available.';
    logEvent(`Dashboard sync finished in ${Math.round(performance.now() - started)} ms. ${summary}`);
  }
  if (mode === 'live') void refresh('startup');
  else publishSchedule(nextTick, false);
  showCountdown();
  const timer = setInterval(() => void refresh('scheduled'), intervalMs);
  const consoleTimer = setInterval(showCountdown, process.stdout.isTTY ? 1000 : 60_000);
  return () => {
    stopped = true;
    clearInterval(timer);
    clearInterval(consoleTimer);
    if (process.stdout.isTTY) process.stdout.write('\n');
  };
}
