import type { Dashboard, Observation } from '@pz/shared';

function LocalTime({ at }: { at: string }) {
  return <time dateTime={at}>{new Date(at).toLocaleString()}</time>;
}

export function SyncStatus({ data, disconnected }: { data: Dashboard; disconnected: boolean }) {
  const observations: [string, Observation<unknown>][] = [
    ['Server status', data.server], ['Player data', data.players], ['World metadata', data.world],
    ['Death records', data.deceasedCharacters], ['Mod IDs', data.mods], ['Workshop IDs', data.workshopIds], ['Exact game version', data.gameVersion],
    ['Last server restart', data.lastRestartAt], ['Server uptime', data.uptimeSeconds]
  ];
  const allCached = disconnected || observations.every(([, section]) => section.state !== 'fresh');
  for (const character of data.players.value?.characters ?? []) {
    if (data.players.state === 'stale' && character.stats.at === data.players.at) continue;
    observations.push([`Stats for ${character.name}`, character.stats]);
  }

  const staleByTime = new Map<string, Set<string>>();
  for (const [label, section] of observations) {
    if (section.state !== 'stale' || (allCached && section.at === data.lastSyncedAt)) continue;
    const labels = staleByTime.get(section.at) ?? new Set<string>();
    labels.add(label);
    staleByTime.set(section.at, labels);
  }

  if (data.lastSeenPlayers.length && observations.every(([, section]) => section.state === 'unavailable')) {
    return <p className="notice" role="status">Showing saved player history. Latest sighting <LocalTime at={data.lastSeenPlayers[0].lastSeenAt}/>.</p>;
  }
  const lastSync = <p className="sync-time">Last successful sync <LocalTime at={data.lastSyncedAt}/></p>;
  if (!allCached && staleByTime.size === 0) return lastSync;
  return <div className="notice" role="status">
    <strong>{disconnected ? 'Dashboard refresh failed.'
      : allCached ? 'Showing the last observations received.' : 'Some dashboard data is out of date.'}</strong>
    {lastSync}
    {Array.from(staleByTime, ([at, labels]) => <p key={at}>
      {Array.from(labels).join(', ')} · Last observed {at === data.lastSyncedAt ? 'at the last sync' : <LocalTime at={at}/>}
    </p>)}
  </div>;
}
