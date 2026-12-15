import type { ReactNode } from 'react';
import type { Dashboard, Observation, Roster } from '@pz/shared';
import survivorAvatar from '../survivor-avatar.png';
import { skillDisplayName } from './skill-names.ts';
import { PlayerMap } from './player-map.tsx';

function isStale(section: Observation<unknown>, disconnected: boolean) {
  return section.state === 'stale' || (disconnected && section.state === 'fresh');
}

function formatUptime(seconds: number) {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor(seconds / 3600) % 24;
  const minutes = Math.floor(seconds / 60) % 60;
  return [days && days + 'd', hours && hours + 'h', minutes && minutes + 'm', seconds % 60 + 's']
    .filter(Boolean).join(' ');
}

function formatWholeStat(value: number) {
  const whole = Math.floor(value);
  return whole >= 100_000 ? whole.toLocaleString('en-US') : String(whole);
}

function formatSurvivalTime(totalHours: number) {
  const wholeHours = Math.floor(totalHours);
  const days = Math.floor(wholeHours / 24);
  const hours = wholeHours % 24;
  const dayLabel = `${formatWholeStat(days)} ${days === 1 ? 'day' : 'days'}`;
  if (hours === 0) return dayLabel;
  return `${dayLabel} and ${hours} ${hours === 1 ? 'hour' : 'hours'}`;
}

function Character({ character, lastSeenAt }: { character: Roster['characters'][number]; lastSeenAt?: string }) {
  const stats = character.stats.value;
  const skills = stats?.skills
    .filter(skill => skill.xp > 0)
    .sort((a, b) => b.level - a.level || b.xp - a.xp);
  return <article className="character">
    <div className="character-head">
      <img className="survivor-avatar" src={survivorAvatar} alt=""/>
      <div><h3>{character.name}</h3>
        {lastSeenAt && <p className="secondary">Last seen <time dateTime={lastSeenAt}>{new Date(lastSeenAt).toLocaleString()}</time></p>}
      </div>
    </div>
    <dl className="vitals">
      <div><dt>Zombie kills</dt><dd>{stats ? formatWholeStat(stats.zombieKills) : 'Unavailable'}</dd></div>
      <div><dt>Days survived</dt><dd>{stats ? formatSurvivalTime(stats.hoursSurvived) : 'Unavailable'}</dd></div>
    </dl>
    {lastSeenAt && character.stats.at && character.stats.at !== lastSeenAt &&
      <p className="secondary">Stats last observed <time dateTime={character.stats.at}>{new Date(character.stats.at).toLocaleString()}</time></p>}
    {skills ? <details>
      <summary>Relevant skills <span>({skills.length})</span></summary>
      {skills.length ? <div className="skill-list" role="region" aria-label={`Relevant skills for ${character.name}`} tabIndex={0}>
        <table>
          <thead><tr><th scope="col">Skill</th><th scope="col" aria-sort="descending">Level</th></tr></thead>
          <tbody>{skills.map(skill => <tr key={skill.name}>
            <th scope="row">{skillDisplayName(skill.name)}</th><td>{skill.level}</td>
          </tr>)}</tbody>
        </table>
      </div> : <p>No skills with XP.</p>}
    </details> : <p className="secondary">Skills unavailable</p>}
  </article>;
}

const leaderboardLimit = 10;
export const leaderboardTitle = `Leaderboard (Top ${leaderboardLimit})`;

function Headstone({ diedAt }: { diedAt?: string }) {
  return <svg className="leaderboard-headstone" viewBox="0 0 24 24" role="img"
    aria-hidden={!diedAt} aria-label={diedAt ? 'Deceased' : undefined}>
    {diedAt && <title>{`Died ${new Date(diedAt).toLocaleString()}`}</title>}
    <path fill="#000" d="M4 19V10a8 8 0 0 1 16 0v9h2v3H2v-3z"/>
    <path fill="#fff" d="M10.75 5.5h2.5V9h3.5v2.5h-3.5V17h-2.5v-5.5h-3.5V9h3.5z"/>
  </svg>;
}

function Leaderboard({ players, lastSeenPlayers, deceasedCharacters }:
  Pick<Dashboard, 'players' | 'lastSeenPlayers' | 'deceasedCharacters'>) {
  const living = [...(players.value?.characters ?? []), ...lastSeenPlayers]
    .map(player => ({ name: player.name, kills: player.stats.value?.zombieKills, diedAt: null }));
  const deceased = (deceasedCharacters.value ?? []).map(player => ({
    name: player.name, kills: player.zombieKills ?? undefined, diedAt: player.diedAt
  }));
  const entries = [...living, ...deceased]
    .sort((a, b) => (b.kills ?? -1) - (a.kills ?? -1) || a.name.localeCompare(b.name, 'en'))
    .slice(0, leaderboardLimit);

  return <section className="panel leaderboard" id="leaderboard">
    <h2>{leaderboardTitle}</h2>
    {deceasedCharacters.state === 'unavailable' && <p className="secondary">Death records unavailable.</p>}
    {entries.some(entry => entry.diedAt) && <p className="secondary leaderboard-note"><Headstone/>Deceased · Last recorded kills</p>}
    {entries.length ? <div className="leaderboard-list" role="region" aria-label="Player rankings" tabIndex={0}>
      <table aria-label={leaderboardTitle}>
        <thead><tr><th scope="col">Player</th><th scope="col" aria-sort="descending">Zombie kills</th></tr></thead>
        <tbody>{entries.map(({ name, kills, diedAt }, index) => <tr key={JSON.stringify([name, index])}>
          <td>{diedAt && <Headstone diedAt={diedAt}/>}{name}{index === 0 && kills !== undefined &&
            <svg className="leaderboard-crown" viewBox="0 0 24 24" role="img" aria-label="First place">
              <path d="M2 6l6 4 4-7 4 7 6-4-3 11H5zM5 19h14v2H5z"/>
            </svg>}
          </td>
          <td>{kills === undefined ? 'Unavailable' : formatWholeStat(kills)}</td>
        </tr>)}</tbody>
      </table>
    </div> : <p className="secondary">{players.value ? 'No players recorded yet.' : 'Player information is unavailable.'}</p>}
  </section>;
}

function ConfigList({ label, section }: { label: string; section: Observation<string[]> }) {
  return <div><h3>{label}</h3>
    {section.value?.length
      ? <ul className="tags">{section.value.map((item, index) => <li key={index}>{item}</li>)}</ul>
      : <p className="secondary">{section.value === null ? 'Unavailable' : 'None configured'}</p>}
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
  const exploredCells = world.value?.exploredCells;
  const exploredShare = exploredCells == null ? 'Unavailable'
    : Math.min(exploredCells / data.mapTotalCells, 1).toLocaleString('en-US', { style: 'percent', maximumFractionDigits: 1 });
  const worldDate = world.value?.sourceDate?.replace('T', ' ').replace(/\.\d+/, '');
  return <>
    <dl className="metrics">
      <Metric label="Server status" accent={!!server.value && !serverStale}>
        {server.value && !serverStale && <i className="dot" aria-hidden="true"/>}{serverStatus}
      </Metric>
      <Metric label={presenceStale ? 'Last observed player count' : 'Connected players'}>{roster?.count ?? 'Unavailable'}</Metric>
      <Metric label="Map explored (est.)">{exploredShare}</Metric>
      <Metric label="Configured mods">{mods.value?.length ?? 'Unavailable'}</Metric>
    </dl>
    <div className="columns">
      <details className="panel roster-panel" id="players" open>
        <summary><h2>Players{roster && <span> ({roster.count} {presenceStale ? 'last observed connected' : 'connected'})</span>}</h2></summary>
        <div className="player-list" role="region" aria-label="Player list" tabIndex={0}>
          <section aria-labelledby="connected-heading">
            <h3 className="roster-group" id="connected-heading">{presenceStale ? 'Last observed connected players' : 'Online players'}</h3>
            {!roster ? <p className="secondary">Player information is unavailable.</p>
            : roster.count === 0 ? <p className="secondary">{presenceStale ? 'No players were connected at the last observation.' : 'No players are connected.'}</p>
            : roster.characters.map((character, index) => <Character key={JSON.stringify([character.name, index])}
                character={character}/>)}
          </section>
          {data.lastSeenPlayers.length > 0 && <section aria-labelledby="previously-seen-heading">
            <h3 className="roster-group" id="previously-seen-heading">Previously seen ({data.lastSeenPlayers.length})</h3>
            {data.lastSeenPlayers.map((player, index) => <Character key={JSON.stringify([player.name, index])}
              character={player} lastSeenAt={player.lastSeenAt}/>)}
          </section>}
        </div>
      </details>
      <PlayerMap players={players} lastSeenPlayers={data.lastSeenPlayers} stale={presenceStale}/>
      <section className="panel" id="world">
        <h2>Server &amp; world</h2>
        <dl className="rows">
          <div><dt>Game build</dt><dd>{world.value?.build ?? 'Unavailable'}</dd></div>
          <div><dt>Game version</dt><dd>{data.gameVersion.value ?? 'Unavailable'}</dd></div>
          <div><dt>Last server restart</dt><dd>{data.lastRestartAt.value
            ? <time dateTime={data.lastRestartAt.value}>{new Date(data.lastRestartAt.value).toLocaleString(undefined, {
                dateStyle: 'medium', timeStyle: 'long'
              })}</time> : 'Unavailable'}</dd></div>
          <div><dt>Server uptime</dt><dd>{data.uptimeSeconds.value === null
            ? 'Unavailable' : formatUptime(data.uptimeSeconds.value)}</dd></div>
          <div><dt>World source date</dt><dd>{worldDate ?? 'Unavailable'}</dd></div>
        </dl>
      </section>
      <Leaderboard players={players} lastSeenPlayers={data.lastSeenPlayers} deceasedCharacters={data.deceasedCharacters}/>
      <section className="panel config" id="mods">
        <h2>Mod configuration</h2>
        <div className="config-lists">
          <ConfigList label="Mod IDs" section={mods}/>
          <ConfigList label="Workshop IDs" section={workshopIds}/>
        </div>
      </section>
    </div>
  </>;
}
