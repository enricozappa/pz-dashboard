import type { Dashboard } from '@pz/shared';
import { logEvent } from './log.ts';
import type { Sources } from './sources.ts';

export function startRefresh(
  load: () => Sources | Promise<Sources>,
  update: (data: Sources) => Dashboard | undefined,
  hasViewers: () => boolean
) {
  let running = false;
  let idle = false;
  async function refresh() {
    if (running) {
      logEvent('Scheduled sync skipped. The previous sync is still running.', 'warn');
      return;
    }
    if (!hasViewers()) {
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
    logEvent('Dashboard sync started (scheduled).');
    let snapshot: Dashboard | undefined;
    try {
      snapshot = update(await load());
    } catch {
      logEvent('Dashboard refresh incomplete.', 'warn');
      snapshot = update({});
    } finally {
      running = false;
    }
    const summary = snapshot
      ? `Server ${snapshot.server.state}, players ${snapshot.players.state}, mods ${snapshot.mods.state}, ` +
        `Workshop IDs ${snapshot.workshopIds.state}, world ${snapshot.world.state}, version ${snapshot.gameVersion.state}, ` +
        `restart ${snapshot.lastRestartAt.state}, uptime ${snapshot.uptimeSeconds.state}.`
      : 'No snapshot available.';
    logEvent(`Dashboard sync finished in ${Math.round(performance.now() - started)} ms. ${summary}`);
  }
  const timer = setInterval(() => void refresh(), 5 * 60_000);
  return () => clearInterval(timer);
}
