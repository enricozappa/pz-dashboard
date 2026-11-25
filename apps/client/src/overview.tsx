import type { ReactNode } from 'react';
import type { Dashboard, Observation, Roster } from '@pz/shared';

function isStale(section: Observation<unknown>, disconnected: boolean) {
  return section.state === 'stale' || (disconnected && section.state === 'fresh');
}

function StaleNote({ section, disconnected }: { section: Observation<unknown>; disconnected: boolean }) {
  if (!section.at || !isStale(section, disconnected)) return null;
  return <p className="stale">Stale · Observed <time dateTime={section.at}>{new Date(section.at).toLocaleString()}</time></p>;
}

function Character({ character, disconnected }: { character: Roster['characters'][number]; disconnected: boolean }) {
  const stats = character.stats.value;
  return <article className="character">
    <div className="character-head">
      <span className="initial" aria-hidden="true">{character.name.charAt(0)}</span>
      <div><h3>{character.name}</h3>
        <p className="coordinates">X {character.x} <span>/</span> Y {character.y}
          {character.z !== null && <> <span>/</span> Z {character.z}</>}
        </p>
      </div>
    </div>
    <dl className="vitals">
      <div><dt>Zombie kills</dt><dd>{stats?.zombieKills.toLocaleString() ?? 'Unavailable'}</dd></div>
      <div><dt>Hours survived</dt><dd>{stats?.hoursSurvived.toLocaleString() ?? 'Unavailable'}</dd></div>
    </dl>
    <StaleNote section={character.stats} disconnected={disconnected}/>
    {stats ? <details>
      <summary>Skills <span>({stats.skills.length})</span></summary>
      {stats.skills.length ? <table>
        <thead><tr><th scope="col">Skill</th><th scope="col">Level</th><th scope="col">XP</th></tr></thead>
        <tbody>{stats.skills.map(skill => <tr key={skill.name}>
          <th scope="row">{skill.name}</th><td>{skill.level}</td><td>{skill.xp.toLocaleString()}</td>
        </tr>)}</tbody>
      </table> : <p>No skills reported.</p>}
    </details> : <p className="secondary">Skills unavailable</p>}
  </article>;
}

function ConfigList({ label, section, disconnected }: {
  label: string; section: Observation<string[]>; disconnected: boolean
}) {
  return <div><h3>{label}</h3>
    {section.value?.length
      ? <ul className="tags">{section.value.map((item, index) => <li key={index}>{item}</li>)}</ul>
      : <p className="secondary">{section.value === null ? 'Unavailable' : 'None configured'}</p>}
    <StaleNote section={section} disconnected={disconnected}/>
  </div>;
}

function Metric({ label, children, accent }: { label: string; children: ReactNode; accent?: boolean }) {
  return <div><dt>{label}</dt><dd className={accent ? 'accent' : ''}>{children}</dd></div>;
}

export function Overview({ data, disconnected }: { data: Dashboard; disconnected: boolean }) {
  const { players, server, world, mods, workshopIds } = data;
  const roster = players.value;
  const presenceStale = isStale(players, disconnected);
  const serverStale = isStale(server, disconnected);
  const serverStatus = server.value ? (serverStale ? 'Last seen online' : 'Online') : 'Unavailable';
  const worldDate = world.value?.sourceDate;
  return <>
    {disconnected && <p className="notice" role="status">Dashboard refresh failed. Showing the last observations received.</p>}
    <dl className="metrics">
      <Metric label="Server status" accent={!!server.value && !serverStale}>
        {server.value && !serverStale && <i className="dot" aria-hidden="true"/>}{serverStatus}
        <StaleNote section={server} disconnected={disconnected}/>
      </Metric>
      <Metric label={presenceStale ? 'Last observed player count' : 'Connected players'}>{roster?.count ?? 'Unavailable'}</Metric>
      <Metric label="Reported explored cells">{world.value?.exploredCells?.toLocaleString() ?? 'Unavailable'}
        <StaleNote section={world} disconnected={disconnected}/>
      </Metric>
      <Metric label="Configured mods">{mods.value?.length ?? 'Unavailable'}<StaleNote section={mods} disconnected={disconnected}/></Metric>
    </dl>
    <div className="columns">
      <section className="panel" id="players">
        <h2>{presenceStale ? 'Last observed connected players' : 'Connected players'}</h2>
        <StaleNote section={players} disconnected={disconnected}/>
        {!roster ? <p className="secondary">Player information is unavailable.</p>
          : roster.count === 0 ? <p className="secondary">{presenceStale ? 'No players were connected at the last observation.' : 'No players are connected.'}</p>
          : roster.characters.map((character, index) => <Character key={JSON.stringify([character.name, index])}
              character={character} disconnected={disconnected || presenceStale}/>)}
      </section>
      <section className="panel" id="world">
        <h2>Server &amp; world</h2>
        <dl className="rows">
          <div><dt>Reported build</dt><dd>{world.value?.build ?? 'Unavailable'}</dd></div>
          <div><dt>Exact game version</dt><dd>{data.gameVersion ?? 'Unavailable'}</dd></div>
          <div><dt>Last server restart</dt><dd>{data.lastRestartAt ?? 'Unavailable'}</dd></div>
          <div><dt>Server uptime</dt><dd>{data.uptimeSeconds ?? 'Unavailable'}</dd></div>
          <div><dt>World source date</dt><dd>{worldDate?.replace('T', ' ') ?? 'Unavailable'}
            {worldDate && !/(Z|[+-]\d{2}:\d{2})$/.test(worldDate) && <small>Timezone unspecified</small>}
          </dd></div>
        </dl>
        <StaleNote section={world} disconnected={disconnected}/>
      </section>
    </div>
    <section className="panel config" id="mods">
      <h2>Mod configuration</h2>
      <div className="config-lists">
        <ConfigList label="Mod IDs" section={mods} disconnected={disconnected}/>
        <ConfigList label="Workshop IDs" section={workshopIds} disconnected={disconnected}/>
      </div>
    </section>
  </>;
}
