import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { expect, test } from 'vitest';
import type { Dashboard, Roster } from '@pz/shared';
import { Overview } from './overview.tsx';
import { SyncStatus } from './sync-status.tsx';
import { SyncInterval } from './sync-interval.tsx';
import geometryUrl from '../knox-country.json?url';

const at = '2026-11-25T08:00:00.000Z';
const unavailable = { state: 'unavailable', value: null, at: null } as const;
const empty: Dashboard = {
  mapTotalCells: 4065, mode: 'mock', lastSyncedAt: at, gameVersion: unavailable, lastRestartAt: unavailable, uptimeSeconds: unavailable,
  server: { state: 'fresh', value: 'online', at },
  players: { state: 'fresh', at, value: { count: 0, characters: [] } },
  lastSeenPlayers: [], deceasedCharacters: unavailable,
  mods: unavailable, workshopIds: unavailable, world: unavailable
};

function render(data: Dashboard, disconnected = false, client = new QueryClient()) {
  const props = { data, disconnected };
  return renderToStaticMarkup(createElement(QueryClientProvider, { client },
    createElement(SyncStatus, props), createElement(Overview, props)));
}

test.each([
  [1, '1 second'], [10, '10 seconds'], [60, '1 minute'], [61, '1 minute and 1 second'], [300, '5 minutes']
] as const)('shows a fixed sync interval for a backend configured with %i seconds', (seconds, duration) => {
  const html = renderToStaticMarkup(createElement(QueryClientProvider, { client: new QueryClient() },
    createElement(SyncInterval, { seconds })));
  expect(html).toBe(`<p class="sync-interval">Dashboard data are synced every ${duration}.</p>`);
});

test('opens the whole map when the dashboard first renders with connected players', () => {
  const characters = [{ name: 'Alex', x: 10, y: 20, z: null, stats: unavailable }];
  const html = render({ ...empty, players: { state: 'fresh', at, value: { count: 1, characters } } });
  expect(html).toMatch(/<details\b(?=[^>]*\bid="player-map")(?=[^>]*\bopen="")[^>]*>/);
  expect(html).toContain('Loading Knox Country…');
  expect(html).toContain('<option value="world" selected="">Whole map</option>');
});

test.each([
  ['2026-11-20T10:50:26.409136', '2026-11-20 10:50:26'],
  ['2026-11-20T10:50:26.409136+01:00', '2026-11-20 10:50:26+01:00'],
  [null, 'Unavailable']
])('displays the world source date %s without fractional seconds', (sourceDate, expected) => {
  const world = { state: 'fresh', at, value: { sourceDate, exploredCells: 699, build: 'B42' } } as const;
  expect(render({ ...empty, world })).toContain(`<dt>World source date</dt><dd>${expected}</dd>`);
});

test('shows version, localized restart time and observed uptime in the existing rows', () => {
  const previous = '2026-11-25T07:55:00.000Z';
  const html = render({ ...empty, gameVersion: { state: 'fresh', at, value: '42.22.2' },
    lastRestartAt: { state: 'fresh', at, value: previous },
    uptimeSeconds: { state: 'stale', at: previous, value: 93784 } });
  expect(html).toContain('<dt>Game version</dt><dd>42.22.2</dd>');
  expect(html).toContain('<dt>Last server restart</dt><dd><time dateTime="' + previous + '">');
  expect(html).toContain('<dt>Server uptime</dt><dd>1d 2h 3m 4s</dd>');
  expect(html).toContain('Server uptime · Last observed');
  expect(render({ ...empty, uptimeSeconds: { state: 'fresh', at, value: 0 } })).toContain('<dd>0s</dd>');
});

test.each([
  [0.9, '0'],
  [1556.4, '1556'],
  [99999.9, '99999'],
  [100000, '100,000'],
  [112543.9, '112,543'],
  [1000000, '1,000,000']
])('formats zombie kills with the grouping cutoff (%s)', (value, expected) => {
  const roster: Roster = { count: 1, characters: [{
    name: 'Alex', x: 10, y: 20, z: null,
    stats: { state: 'fresh', at, value: {
      zombieKills: Math.floor(value), hoursSurvived: value, skills: [{ name: 'Fishing', level: 1, xp: value }]
    } }
  }] };
  const html = render({ ...empty, players: { state: 'fresh', at, value: roster } });
  expect(html).toContain(`<dt>Zombie kills</dt><dd>${expected}</dd>`);
  expect(html).toContain(`<th scope="row">Fishing</th><td>1</td></tr>`);
});

test.each([
  [0.9, '0 days'],
  [23.9, '0 days and 23 hours'],
  [24, '1 day'],
  [25.9, '1 day and 1 hour'],
  [96.9, '4 days'],
  [97, '4 days and 1 hour'],
  [1567, '65 days and 7 hours'],
  [2_400_000, '100,000 days']
])('displays %s survival hours as %s', (hoursSurvived, expected) => {
  const roster: Roster = { count: 1, characters: [{
    name: 'Alex', x: 10, y: 20, z: null,
    stats: { state: 'fresh', at, value: { zombieKills: 0, hoursSurvived, skills: [] } }
  }] };
  const html = render({ ...empty, players: { state: 'fresh', at, value: roster } });
  expect(html).toContain(`<dt>Days survived</dt><dd>${expected}</dd>`);
});

test('shows positive-XP skills by descending level and breaks level ties by descending XP', () => {
  const untrained = { name: 'Cooking', level: 1, xp: 0 };
  const learning = { name: 'PlantScavenging', level: 0, xp: 112543.9 };
  const practiced = { name: 'Sprinting', level: 2, xp: 0.25 };
  const tied = { name: 'Aiming', level: 2, xp: 0.75 };
  const modded = { name: 'CampCraft', level: 1, xp: 8 };
  const characters: Roster['characters'] = [[untrained, learning, practiced, tied, modded], [untrained]].map((skills, index) => ({
    name: ['Alex', 'Sam'][index], x: 10, y: 20, z: null,
    stats: { state: 'fresh', at, value: { zombieKills: 0, hoursSurvived: 1, skills } }
  }));
  const html = render({ ...empty, players: { state: 'fresh', at, value: { count: 2, characters } } });
  expect(html).toContain('<summary>Relevant skills <span>(4)</span></summary>');
  expect(html).toContain('<th scope="col" aria-sort="descending">Level</th>');
  expect(Array.from(html.matchAll(/<th scope="row">([^<]+)<\/th>/g), match => match[1]))
    .toEqual(['Aiming', 'Running', 'CampCraft', 'Foraging']);
  expect(learning.name).toBe('PlantScavenging');
  expect(html).not.toContain('Cooking');
  expect(html).toContain('<summary>Relevant skills <span>(0)</span></summary><p>No skills with XP.</p>');
});

test('distinguishes confirmed empty sessions from unavailable sessions', () => {
  expect(render(empty)).toContain('No players are connected.');
  const unknown = render({ ...empty, players: unavailable });
  expect(unknown).toContain('Player information is unavailable.');
  expect(unknown).not.toContain('No players are connected.');
  expect(unknown).not.toContain('role="status"');
});

test('makes saved sightings selectable on the map with zero connected players', () => {
  const html = render({ ...empty, lastSeenPlayers: [{
    name: 'Jamie Reed', x: 7, y: 8, z: null, lastSeenAt: at, stats: unavailable
  }] });
  expect(html).toMatch(/<dt>Connected players<\/dt><dd[^>]*>0<\/dd>/);
  expect(html).toContain('No players are connected.');
  expect(html).toContain('Previously seen (1)');
  expect(html).toContain('<h3>Jamie Reed</h3>');
  expect(html).toContain(`Last seen <time dateTime="${at}">`);
  expect(html).toContain('Jamie Reed · Last seen · 7, 8</option>');
});

test('mounts detailed terrain only at close zoom and keeps the same marker center in both views', () => {
  const client = new QueryClient();
  const road = 'M0,0 20,0 20,20Z';
  const cell = { x: 0, y: 0, highway: [[road, 'primary']], building: [], water: [], railway: [] };
  const data = { ...empty, lastSeenPlayers: [{ name: 'Jamie', x: 7, y: 8, z: null, stats: unavailable, lastSeenAt: at }] };
  for (const width of [240, 35256]) {
    client.setQueryData(['knox-country-map', geometryUrl], {
      geometry: { cells: [cell], cellSize: 300 }, world: { u: 0, v: 0, width }, towns: []
    });
    const html = render(data, false, client);
    expect(html.includes(`d="${road}"`)).toBe(width === 240);
    expect(html).toContain(width === 240 ? 'knox-forest' : 'knox-overview');
    expect(html).toContain('class="map-pin last-seen-pin" cx="-1" cy="8"');
  }
});

test('draws saved sightings below roster markers and preserves their own time and styling', () => {
  const client = new QueryClient();
  client.setQueryData(['knox-country-map', geometryUrl], {
    geometry: { cells: [], cellSize: 300 }, world: { u: 0, v: 0, width: 100 }, towns: []
  });
  const player = { name: 'Jamie', x: 7, y: 8, z: null, stats: unavailable };
  const lastSeenAt = '2026-11-24T11:15:00.000Z';
  const lastSeenPlayers = [{ ...player, lastSeenAt }];
  const data: Dashboard = { ...empty, lastSeenPlayers, players: { state: 'fresh', at, value: { count: 1, characters: [player] } } };
  for (const disconnected of [false, true]) {
    const map = render(data, disconnected, client).split('id="player-map"')[1];
    expect(map).toContain(`Jamie · Last seen ${new Date(lastSeenAt).toLocaleString()} · X 7, Y 8`);
    const pins = [...map.matchAll(/class="(map-pin[^"]*)" cx="-1" cy="8"/g)].map(match => match[1]);
    expect(pins).toEqual(['map-pin last-seen-pin', disconnected ? 'map-pin stale-pin' : 'map-pin']);
    expect(new Set([...map.matchAll(/data-map-marker="([^"]+)"/g)].map(match => match[1])).size).toBe(2);
  }
  const historyOnly = render({ ...data, players: unavailable }, false, client);
  expect(historyOnly).toContain('class="map-pin last-seen-pin"');
  expect(historyOnly).toContain('Connected player positions are unavailable.');
});

test('labels retained membership as last observed for both upstream and HTTP failures', () => {
  const lastRoster: Dashboard['players'] = { state: 'stale', at, value: { count: 1, characters: [
    { name: 'Unknown character', x: 10, y: 20, z: null, stats: unavailable }
  ] } };
  const html = render({ ...empty, players: lastRoster });
  expect(html).toContain('<h3>Unknown character</h3>');
  expect(html).toContain('<dt>Days survived</dt><dd>Unavailable</dd>');
  for (const html of [render({ ...empty, players: lastRoster }), render(empty, true)]) {
    expect(html).toContain('Last observed connected players');
    expect(html).toContain('Last observed player count');
    expect(html.match(/role="status"/g)).toHaveLength(1);
    expect(html).not.toContain('No players are connected.');
  }
  expect(render(empty, true)).toContain('Last seen online');
});

test('shows the sync time once when a browser refresh fails or the entire snapshot is stale', () => {
  const failed = render(empty, true);
  const cached = render({ ...empty, server: { state: 'stale', value: 'online', at },
    players: { state: 'stale', value: { count: 0, characters: [] }, at } });
  expect(failed).toContain('Dashboard refresh failed.');
  expect(cached).toContain('Showing the last observations received.');
  for (const html of [failed, cached]) {
    expect(html).toContain('Last successful sync');
    expect(html.match(/<time /g)).toHaveLength(1);
    expect(html).toContain(`<time dateTime="${at}">`);
    expect(html).toContain('No players were connected at the last observation.');
  }
});

test('groups stale sections by observation time and preserves older character stats', () => {
  const previous = '2026-11-25T07:55:00.000Z';
  const earlier = '2026-11-25T07:50:00.000Z';
  const roster: Roster = { count: 1, characters: [{
      name: 'Alex', x: 10, y: 20, z: null, stats: { state: 'stale', at: earlier,
        value: { zombieKills: 2, hoursSurvived: 3, skills: [] } }
  }] };
  const data: Dashboard = { ...empty,
    players: { state: 'stale', at: previous, value: roster },
    mods: { state: 'stale', at: previous, value: [] }
  };
  for (const disconnected of [false, true]) {
    const html = render(data, disconnected);
    expect(html.match(/role="status"/g)).toHaveLength(1);
    expect(html).toContain(`Player data, Mod IDs · Last observed <time dateTime="${previous}">`);
    expect(html).toContain(`Stats for Alex · Last observed <time dateTime="${earlier}">`);
    const warning = renderToStaticMarkup(createElement(SyncStatus, { data, disconnected }));
    expect(warning.match(/<time /g)).toHaveLength(3);
  }
  const onlyStatsStale = render({ ...empty, players: { state: 'fresh', at, value: roster } });
  expect(onlyStatsStale).toContain('Some dashboard data is out of date.');
  expect(onlyStatsStale).toContain(`Stats for Alex · Last observed <time dateTime="${earlier}">`);
  expect(onlyStatsStale).toContain('<summary><h2>Players<span> (1 connected)</span></h2></summary>');
});

test('ranks saved and current players together, keeping missing kills below zero', () => {
  const player = { name: 'Alex', x: 1, y: 1, z: null, stats: unavailable };
  const stats = (zombieKills: number) => ({
    state: 'fresh' as const, at, value: { zombieKills, hoursSurvived: 1, skills: [] }
  });
  const html = render({ ...empty, players: { state: 'fresh', at, value: { count: 2,
    characters: [player, { ...player, name: 'Sam', stats: stats(0) }] } },
    lastSeenPlayers: [{ ...player, name: 'Jamie', lastSeenAt: at, stats: stats(100000) }]
  }).split('id="leaderboard"')[1].split('</section>')[0];
  const crown = /<svg\b[^>]*aria-label="First place"[^>]*>.*?<\/svg>/;
  expect(html.split('<td>Jamie')[1]).toMatch(/^<svg\b/);
  expect(html.match(/aria-label="First place"/g)).toHaveLength(1);
  expect([...html.replace(crown, '').matchAll(/<tr><td>([^<]+)<\/td><td>([^<]+)<\/td><\/tr>/g)].map(row => row.slice(1)))
    .toEqual([['Jamie', '100,000'], ['Sam', '0'], ['Alex', 'Unavailable']]);
});

test.each([
  [898, 4065, '22.1%'], [898, 2000, '44.9%'], [0, 4065, '0%'], [5000, 4065, '100%'], [null, 4065, 'Unavailable']
] as const)('displays the estimated explored share for %s cells out of %i', (exploredCells, mapTotalCells, expected) => {
  const html = render({ ...empty, mapTotalCells, world: { state: 'fresh', at,
    value: { exploredCells, build: 'B42', sourceDate: null } } });
  expect(html).toContain(`<dt>Map explored (est.)</dt><dd class="">${expected}</dd>`);
});

test('a deceased leader keeps the crown and appears only in the ranking, even when death logs go stale', () => {
  const html = render({ ...empty, deceasedCharacters: { state: 'stale', at, value: [
    { name: 'No score', zombieKills: null, diedAt: at }, { name: 'Giamoco Poretti', zombieKills: 4303, diedAt: at }
  ] }, lastSeenPlayers: [{ name: 'Sam', x: 1, y: 1, z: null, lastSeenAt: at,
    stats: { state: 'stale', at, value: { zombieKills: 0, hoursSurvived: 1, skills: [] } } }] });
  expect(html).toContain('Death records · Last observed');
  const [rosterAndMap, rankings] = html.split('id="leaderboard"');
  expect(rosterAndMap).not.toContain('Giamoco Poretti');
  expect(rankings.match(/<svg class="leaderboard-headstone"[^>]*aria-label="Deceased"/g)).toHaveLength(2);
  expect(rankings).toContain(`aria-label="Deceased"><title>Died ${new Date(at).toLocaleString()}</title>`);
  expect(rankings).toMatch(/<\/svg>Giamoco Poretti<svg[^>]*aria-label="First place"/);
  expect(rankings).toMatch(/<td>4303<\/td>.*Sam.*<td>0<\/td>.*No score.*<td>Unavailable<\/td>/);
});

test('limits only the leaderboard to ten lives after combining all groups and breaking ties by name', () => {
  const player = (name: string, zombieKills: number) => ({
    name, x: 1, y: 1, z: null,
    stats: { state: 'fresh' as const, at, value: { zombieKills, hoursSurvived: 1, skills: [] } }
  });
  const characters = Array.from({ length: 11 }, (_, i) => player('Survivor ' + i, i));
  const data: Dashboard = { ...empty,
    players: { state: 'fresh', at, value: { count: characters.length, characters } },
    lastSeenPlayers: [{ ...player('Alex', 2), lastSeenAt: at }],
    deceasedCharacters: { state: 'fresh', at, value: [{ name: 'Iris', zombieKills: 50, diedAt: at }] }
  };
  const [roster, section] = render(data).split('id="leaderboard"');
  const ranking = section.split('</section>')[0];
  expect(roster).toContain('11 connected');
  expect(roster).toContain('<h3>Survivor 0</h3>');
  expect(ranking).toContain('<h2>Leaderboard (Top 10)</h2>');
  expect(ranking.match(/<tr><td>/g)).toHaveLength(10);
  expect(ranking).toMatch(/Iris<svg.*First place/);
  expect(ranking).toContain('<td>Alex</td><td>2</td></tr></tbody>');
  expect(ranking).not.toContain('Survivor 2');
  expect(characters).toHaveLength(11);
});
