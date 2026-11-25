import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import type { Dashboard } from '@pz/shared';
import { Overview } from './overview.tsx';

const at = '2026-11-25T08:00:00.000Z';
const unavailable = { state: 'unavailable', value: null, at: null } as const;
const empty: Dashboard = {
  mode: 'mock', lastSyncedAt: at, gameVersion: null, lastRestartAt: null, uptimeSeconds: null,
  server: { state: 'fresh', value: 'online', at },
  players: { state: 'fresh', at, value: { count: 0, characters: [] } },
  mods: unavailable, workshopIds: unavailable, world: unavailable
};

function render(data: Dashboard, disconnected = false) {
  return renderToStaticMarkup(createElement(Overview, { data, disconnected }));
}

test.each([
  ['2026-11-20T10:50:26.409136', '2026-11-20 10:50:26'],
  ['2026-11-20T10:50:26.409136+01:00', '2026-11-20 10:50:26+01:00'],
  [null, 'Unavailable']
])('displays the world source date %s without fractional seconds', (sourceDate, expected) => {
  const world = { state: 'fresh', at, value: { sourceDate, exploredCells: 699, build: 'B42' } } as const;
  expect(render({ ...empty, world })).toContain(`<dt>World source date</dt><dd>${expected}</dd>`);
});

test('distinguishes confirmed empty sessions from unavailable sessions', () => {
  expect(render(empty)).toContain('No players are connected.');
  const unknown = render({ ...empty, players: unavailable });
  expect(unknown).toContain('Player information is unavailable.');
  expect(unknown).not.toContain('No players are connected.');
});

test('labels retained membership as last observed for both upstream and HTTP failures', () => {
  const lastRoster: Dashboard['players'] = { state: 'stale', at, value: { count: 1, characters: [
    { name: 'Unknown character', x: 10, y: 20, z: null, stats: unavailable }
  ] } };
  expect(render({ ...empty, players: lastRoster })).toContain('<h3>Unknown character</h3>');
  for (const html of [render({ ...empty, players: lastRoster }), render(empty, true)]) {
    expect(html).toContain('Last observed connected players');
    expect(html).toContain('Last observed player count');
    expect(html).toContain('Stale');
    expect(html).not.toContain('No players are connected.');
  }
  expect(render(empty, true)).toContain('Last seen online');
});
