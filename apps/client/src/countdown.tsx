import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { formatCountdown } from '@pz/shared';
import { watchWhileVisible } from './watch.ts';

export function SyncCountdown() {
  const [label, setLabel] = useState('Connecting…');
  const queryClient = useQueryClient();
  useEffect(() => {
    let timer: number | undefined;
    let syncing: boolean | undefined;
    const stop = watchWhileVisible(schedule => {
      window.clearInterval(timer);
      if (!schedule) {
        setLabel('Schedule unavailable');
        syncing = undefined;
        return;
      }
      if (!schedule.syncing && syncing !== false) {
        const query = { queryKey: ['dashboard'] };
        if (queryClient.getQueryData(query.queryKey) === undefined) {
          // A cache read started before the first sync finished can still return 503.
          void queryClient.resetQueries(query);
        } else if (syncing) {
          void queryClient.invalidateQueries(query);
        }
      }
      syncing = schedule.syncing;
      if (syncing) {
        setLabel('Sync in progress…');
        return;
      }
      const deadline = performance.now() + schedule.remainingMs;
      const tick = () => setLabel(`Next scheduled sync in ${formatCountdown(deadline - performance.now())}`);
      tick();
      timer = window.setInterval(tick, 1000);
    });
    return () => {
      stop();
      window.clearInterval(timer);
    };
  }, [queryClient]);
  return <p className="sync-countdown" role="timer">{label}</p>;
}
