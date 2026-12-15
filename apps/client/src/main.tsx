import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { backendRefreshHeader, browserRefreshHeader, dashboardSchema, defaultBrowserRefreshSeconds, refreshSecondsSchema } from '@pz/shared';
import { leaderboardTitle, Overview } from './overview.tsx';
import { SyncStatus } from './sync-status.tsx';
import { SyncInterval } from './sync-interval.tsx';
import './style.css';

const client = new QueryClient();
class SnapshotUnavailable extends Error {}

function App() {
  const [refreshSeconds, setRefreshSeconds] = useState(defaultBrowserRefreshSeconds);
  const [backendSeconds, setBackendSeconds] = useState<number>();
  const query = useQuery({
    queryKey: ['dashboard'],
    queryFn: async ({ signal }) => {
      const response = await fetch('/api/v1/dashboard', { signal });
      const interval = refreshSecondsSchema.safeParse(response.headers.get(browserRefreshHeader));
      if (interval.success) setRefreshSeconds(interval.data);
      const backendInterval = refreshSecondsSchema.safeParse(response.headers.get(backendRefreshHeader));
      if (backendInterval.success) setBackendSeconds(backendInterval.data);
      if (response.status === 503) throw new SnapshotUnavailable('Waiting for a server snapshot.');
      if (!response.ok) throw new Error('Dashboard unavailable.');
      return dashboardSchema.parse(await response.json());
    },
    refetchInterval: refreshSeconds * 1000,
    refetchIntervalInBackground: false,
    networkMode: 'always',
    retry: false
  });
  return <>
    <a className="skip" href="#main">Skip to dashboard</a>
    <header className="masthead">
      <div className="wrap flex flex-wrap items-center justify-between gap-4">
        <div className="brand"><span className="mark" aria-hidden="true">PZ</span> Project Zomboid</div>
        {query.data && <nav aria-label="Dashboard sections" className="flex flex-wrap gap-5">
          <a href="#players">Players</a><a href="#player-map">World map</a><a href="#world">Server &amp; world</a><a href="#leaderboard">{leaderboardTitle}</a><a href="#mods">Mods</a>
        </nav>}
      </div>
    </header>
    <main className="wrap" id="main">
      <div className="banner">
        <div className="flex flex-wrap items-center gap-3">
          <span className="banner-label">Server dashboard</span>
          {query.data?.mode === 'mock' && <span className="mock">Mock data</span>}
        </div>
        <h1>Server overview</h1>
        {query.data && <SyncStatus data={query.data} disconnected={query.isError}/>}
        <SyncInterval seconds={backendSeconds}/>
      </div>
      {query.data
        ? <Overview data={query.data} disconnected={query.isError}/>
        : <section className="panel message" role="status">
          {query.isPending ? <h2>Loading dashboard…</h2> : query.error instanceof SnapshotUnavailable ? <>
            <h2>Waiting for server data</h2>
            <p>This page updates when the server receives its first snapshot.</p>
          </> : <>
            <h2>Dashboard unavailable</h2>
            <p>This page checks again in {refreshSeconds} {refreshSeconds === 1 ? 'second' : 'seconds'}.</p>
          </>}
        </section>}
    </main>
  </>;
}

createRoot(document.getElementById('root')!).render(<QueryClientProvider client={client}><App/></QueryClientProvider>);
