import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { watchWhileVisible } from './watch.ts';

export function SyncInterval({ seconds }: { seconds: number | undefined }) {
  const queryClient = useQueryClient();
  useEffect(() => {
    let syncing: boolean | undefined;
    return watchWhileVisible(schedule => {
      if (!schedule) {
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
    });
  }, [queryClient]);
  if (seconds === undefined) return null;
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  const duration = [
    minutes && `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`,
    remainder && `${remainder} ${remainder === 1 ? 'second' : 'seconds'}`
  ].filter(Boolean).join(' and ');
  return <p className="sync-interval">Dashboard data are synced every {duration}.</p>;
}
