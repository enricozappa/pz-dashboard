import { formatCountdown, type Dashboard } from '@pz/shared';
import { logEvent } from './log.ts';

export function startRefresh(
  mode: Dashboard['mode'],
  intervalMs: number,
  idleIntervalMs: number,
  sync: () => Dashboard | undefined | Promise<Dashboard | undefined>,
  markStale: () => Dashboard | undefined,
  { watchViewers, publishSchedule }: {
    watchViewers: (listener: (watching: boolean) => void) => () => void;
    publishSchedule: (nextTick: number, syncing: boolean) => void;
  }
) {
  let nextTick = Date.now() + intervalMs;
  let stopped = false;
  let running = false;
  let idleTimer: ReturnType<typeof setInterval> | undefined;
  let staleAt = nextTick;
  function showCountdown() {
    if (idleTimer !== undefined) return;
    const remaining = formatCountdown(nextTick - Date.now());
    const message = `Next scheduled sync in ${remaining}`;
    if (process.stdout.isTTY) {
      process.stdout.clearLine(0);
      process.stdout.cursorTo(0);
      process.stdout.write(message);
    } else {
      logEvent(message);
    }
  }
  async function refresh(trigger: 'startup' | 'scheduled' | 'idle') {
    publishSchedule(nextTick, true);
    if (running) {
      logEvent('Scheduled sync skipped. The previous sync is still running.', 'warn');
      return;
    }
    running = true;
    const started = performance.now();
    logEvent(`Dashboard sync started (${trigger}).`);
    let snapshot: Dashboard | undefined;
    try {
      snapshot = await sync();
    } catch {
      logEvent('Dashboard refresh incomplete.', 'error');
      snapshot = markStale();
    } finally {
      running = false;
      // An idle sync can finish just before a skipped regular tick.
      staleAt = trigger === 'idle' ? Date.now() + intervalMs : nextTick;
      if (!stopped) publishSchedule(nextTick, false);
    }
    const summary = snapshot
      ? `Server ${snapshot.server.state}, players ${snapshot.players.state}, mods ${snapshot.mods.state}, ` +
        `Workshop IDs ${snapshot.workshopIds.state}, world ${snapshot.world.state}, version ${snapshot.gameVersion.state}, ` +
        `restart ${snapshot.lastRestartAt.state}, uptime ${snapshot.uptimeSeconds.state}.`
      : 'No snapshot available.';
    logEvent(`Dashboard sync finished in ${Math.round(performance.now() - started)} ms. ${summary}`);
  }
  const timer = setInterval(() => {
    nextTick = Date.now() + intervalMs;
    if (idleTimer === undefined) {
      void refresh('scheduled');
    } else {
      publishSchedule(nextTick, running);
      if (!running && Date.now() >= staleAt) {
        markStale();
        staleAt = Infinity;
      }
    }
  }, intervalMs);
  function stopIdleTimer(message: string, color?: 'green') {
    if (idleTimer === undefined) return;
    clearInterval(idleTimer);
    idleTimer = undefined;
    logEvent(message, 'info', color);
  }
  const stopWatching = watchViewers(watching => {
    if (watching) {
      stopIdleTimer('Dashboard viewer connected. Idle refresh timer stopped.', 'green');
    } else if (idleTimer === undefined) {
      idleTimer = setInterval(() => void refresh('idle'), idleIntervalMs);
      logEvent('No dashboard viewers. Idle refresh timer started.', 'info', 'yellow');
    }
  });
  if (mode === 'live') void refresh('startup');
  else publishSchedule(nextTick, false);
  showCountdown();
  const consoleTimer = setInterval(showCountdown, process.stdout.isTTY ? 1000 : 60_000);
  return () => {
    stopped = true;
    stopWatching();
    stopIdleTimer('Backend shutting down. Idle refresh timer stopped.');
    clearInterval(timer);
    clearInterval(consoleTimer);
    if (process.stdout.isTTY) process.stdout.write('\n');
  };
}
