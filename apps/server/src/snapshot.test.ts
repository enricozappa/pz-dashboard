import { expect, test } from 'vitest';
import { mockSource, previousMockObservation } from './mock.ts';
import sessions from '../../../docs/fixtures/admin-session/sessions.json' with { type: 'json' };
import stats from '../../../docs/fixtures/admin-session/playerstats.json' with { type: 'json' };
import status from '../../../docs/fixtures/admin-session/status.json' with { type: 'json' };
import { createSnapshotStore } from './snapshot.ts';

const account = sessions.response.players[0].username;
const first = '2026-11-25T08:00:00.000Z';
const second = '2026-11-25T08:05:00.000Z';
const store = () => createSnapshotStore('mock');

test('publishes gameplay for every connected character and excludes private fields', () => {
  const state = store();
  state.update({
    ...mockSource(),
    playerstats: stats,
    ini: 'Password=secret-token\nMods=DemoA;DemoB\nWorkshopItems=100',
    sessions: {
      ...sessions, response: { playerCount: 2, players: [
        { ...sessions.response.players[0], ip: '192.0.2.3', steamId: '76561199999999999' },
        { username: 'private-account', steamName: 'HiddenHandle', name: 'Second Character', x: 50, y: 70 }
      ] }
    }
  }, first);
  const snapshot = state.read()!;
  expect(snapshot.players.value).toMatchObject({
    count: 2, characters: [{ name: 'Example Character', x: 100, y: 200, z: null,
      stats: { state: 'fresh', value: { zombieKills: 3, hoursSurvived: 12.5, skills: [{ name: 'Fitness', level: 2, xp: 15 }] } } },
      { name: 'Second Character', x: 50, y: 70, stats: { state: 'unavailable' } }]
  });
  expect(snapshot.world.value?.sourceDate).toBe('2023-11-14T18:30:00');
  expect(JSON.stringify(snapshot)).not.toMatch(/username|example-account|private-account|HiddenHandle|steamName|steamId|192\.0\.2|7656119|secret-token|serverName|Example Server/);
});

test('withholds account-name fallbacks and ambiguous or unmatched statistics', () => {
  const state = store();
  state.update({ ...mockSource(), sessions: { ...sessions, response: { playerCount: 1, players: [
    { ...sessions.response.players[0], name: account.toUpperCase(), z: 0 }
  ] } } }, first);
  expect(state.read()?.players.value?.characters[0]).toMatchObject({ name: 'Unknown character', z: 0, stats: { state: 'unavailable' } });
  for (const players of [
    [...stats.response.players, ...stats.response.players],
    [{ ...stats.response.players[0], username: 'other-account' }],
    [{ ...stats.response.players[0], name: 'New Character' }]
  ]) {
    state.update({ sessions, playerstats: { ...stats, response: { players } } });
    expect(state.read()?.players.value?.characters[0].stats.state).toBe('unavailable');
  }
});

test.each([undefined, null, '', '   ', '76561199999999999', '192.0.2.3', '::1'])(
  'keeps the connected character when the name is missing or identifying (%s)', name => {
    const state = store();
    state.update({ sessions: { ...sessions, response: { playerCount: 1, players: [
      { username: account, name, steamName: 'PrivateSteamName', x: 5, y: 7 }
    ] } } });
    expect(state.read()?.players.value).toMatchObject({ count: 1, characters: [{ name: 'Unknown character', x: 5, y: 7 }] });
    expect(JSON.stringify(state.read())).not.toMatch(/example-account|7656119|192\.0\.2|::1|PrivateSteamName/);
  }
);

test('redacts a Steam alias even if only a malformed stats response contains it', () => {
  const state = store();
  state.update({
    sessions: { ...sessions, response: { playerCount: 1, players: [
      { ...sessions.response.players[0], name: 'Character (PRIVATE HANDLE)' }
    ] } },
    playerstats: { ...stats, response: { players: [{ username: account, steamAccountName: 'Private Handle' }] } }
  });
  expect(state.read()?.players.value?.characters[0].name).toBe('Unknown character');
  expect(JSON.stringify(state.read())).not.toMatch(/private handle|example-account/i);
});

test('matches same-named characters by account and drops offline stats and identifying skill labels', () => {
  const state = store();
  const player = sessions.response.players[0];
  const row = stats.response.players[0];
  const skills = { Fitness: { level: 2, xp: 15 }, PrivateSteamName: { level: 9, xp: 99 } };
  state.update({
    sessions: { ...sessions, response: { playerCount: 2, players: [
      { ...player, steamName: 'PrivateSteamName' }, { ...player, username: 'second-account', x: 20 }
    ] } },
    playerstats: { ...stats, response: { players: [
      { ...row, skills, username: 'second-account', zombieKills: 7 },
      { ...row, skills },
      { ...row, username: 'offline-account', name: 'Offline Character' }
    ] } }
  });
  const snapshot = state.read();
  expect(snapshot?.players.value?.characters.map(p => [p.name, p.x, p.stats.value?.zombieKills])).toEqual([
    ['Example Character', 100, 3], ['Example Character', 20, 7]
  ]);
  expect(JSON.stringify(snapshot)).not.toMatch(/example-account|second-account|offline-account|Offline Character|PrivateSteamName/);
});

test('keeps previously matched stats with their original time when a returning character has no stats response', () => {
  const state = store();
  state.update({ sessions, playerstats: stats }, first);
  state.update({ sessions }, second);
  expect(state.read()?.players).toMatchObject({ state: 'fresh', at: second });
  expect(state.read()?.players.value?.characters[0].stats).toMatchObject({ state: 'stale', at: first });
  state.update({ sessions: { ...sessions, response: { playerCount: 0, players: [] } }, playerstats: stats });
  expect(state.read()?.players).toMatchObject({ state: 'fresh', value: { count: 0, characters: [] } });
  state.update({ sessions });
  expect(state.read()?.players.value?.characters[0].stats).toMatchObject({ state: 'stale', at: first });
});

test('preserves timestamps and labels the last observed roster stale after a failed refresh', () => {
  const state = store();
  state.update({});
  expect(state.read()).toBeUndefined();
  state.update(mockSource(), first);
  state.update({}, second);
  expect(state.read()).toMatchObject({
    lastSyncedAt: first, world: { state: 'stale', at: first }, server: { state: 'stale', at: first },
    players: { state: 'stale', at: first }
  });
  const characters = state.read()!.players.value!.characters;
  expect(characters).toHaveLength(12);
  for (const character of characters) {
    expect(character.stats).toMatchObject({ state: 'stale', at: first, value: { zombieKills: expect.any(Number) } });
  }
});

test('keeps eight mock survivors offline across refreshes', () => {
  const state = store();
  state.update(previousMockObservation(), first);
  state.update(mockSource(), second);
  state.update(mockSource());
  const snapshot = state.read()!;
  const online = snapshot.players.value!.characters.map(player => player.name);
  expect(online).toHaveLength(12);
  expect(snapshot.lastSeenPlayers).toHaveLength(8);
  for (const player of snapshot.lastSeenPlayers) {
    expect(online).not.toContain(player.name);
    expect(player.lastSeenAt).toBe(first);
  }
});

test('publishes mod IDs without a leading slash or backslash', () => {
  const state = store();
  state.update({ ini: 'Mods=/jsonapi;\\DemoA;DemoB\nWorkshopItems=00100' }, first);
  expect(state.read()).toMatchObject({
    mods: { state: 'fresh', value: ['jsonapi', 'DemoA', 'DemoB'] },
    workshopIds: { state: 'fresh', value: ['00100'] }
  });
});

test('freezes uptime without status or a marker and drops prior-boot values on restart', () => {
  const state = store();
  const mock = { status, restartMs: status.timestamp - 7_440_000, gameVersion: '42.22.2' };
  state.update(mock, first);
  expect(state.read()).toMatchObject({ gameVersion: { state: 'fresh', value: '42.22.2' },
    lastRestartAt: { state: 'fresh', value: '2023-11-14T20:09:20.000Z' },
    uptimeSeconds: { state: 'fresh', value: 7440 } });
  state.update({ status: mock.status }, second);
  expect(state.read()?.uptimeSeconds).toEqual({ state: 'stale', at: first, value: 7440 });
  state.update({ restartMs: mock.restartMs }, second);
  expect(state.read()?.uptimeSeconds).toEqual({ state: 'stale', at: first, value: 7440 });
  state.update({ restartMs: Date.parse(first), status: mock.status }, second);
  expect(state.read()).toMatchObject({ lastRestartAt: { state: 'fresh', value: first },
    gameVersion: { state: 'unavailable' }, uptimeSeconds: { state: 'unavailable' } });
});

test('uses sessions for membership and preserves independently valid sections', () => {
  const state = store();
  state.update({ ...mockSource(), sessions: { ...sessions, response: { playerCount: 1, players: [] } },
    ini: 'Mods=A\nMods=B\nWorkshopItems=' }, first);
  expect(state.read()).toMatchObject({
    server: { state: 'fresh' }, players: { state: 'unavailable', value: null },
    mods: { state: 'unavailable' }, workshopIds: { state: 'fresh', value: [] }
  });
  state.update({ ini: 'Mods=Updated' }, second);
  expect(state.read()).toMatchObject({
    lastSyncedAt: second, server: { state: 'stale', at: first },
    mods: { state: 'fresh', value: ['Updated'] }, workshopIds: { state: 'stale', at: first }
  });
});

test('retains a verified cell count when the source date and build are missing', () => {
  const state = store();
  state.update({ metadata: { active: { stats: { exploredCells: 0 } } } });
  expect(state.read()?.world).toMatchObject({ state: 'fresh', value: { exploredCells: 0, sourceDate: null, build: null } });
});
