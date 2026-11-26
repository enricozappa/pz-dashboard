import { refreshScheduleSchema, type RefreshSchedule } from '@pz/shared';

export function watchWhileVisible(onSchedule: (schedule: RefreshSchedule | null) => void) {
  let stream: EventSource | undefined;
  function close() {
    stream?.close();
    stream = undefined;
    onSchedule(null);
  }
  function syncVisibility() {
    if (document.visibilityState === 'visible') {
      if (stream) return;
      const connection = new EventSource('/api/v1/dashboard/watch');
      stream = connection;
      connection.addEventListener('schedule', event => {
        if (connection !== stream) return;
        try {
          const schedule = refreshScheduleSchema.safeParse(JSON.parse(event.data));
          onSchedule(schedule.data ?? null);
        } catch {
          onSchedule(null);
        }
      });
      connection.onerror = () => { if (connection === stream) onSchedule(null); };
    } else {
      close();
    }
  }
  syncVisibility();
  document.addEventListener('visibilitychange', syncVisibility);
  window.addEventListener('pagehide', close);
  window.addEventListener('pageshow', syncVisibility);
  return () => {
    document.removeEventListener('visibilitychange', syncVisibility);
    window.removeEventListener('pagehide', close);
    window.removeEventListener('pageshow', syncVisibility);
    close();
  };
}
