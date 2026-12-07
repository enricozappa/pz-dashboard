import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import sessions from '../../../docs/fixtures/admin-session/sessions.json' with { type: 'json' };
import stats from '../../../docs/fixtures/admin-session/playerstats.json' with { type: 'json' };
import { openPlayerHistory } from './player-history.ts';
import { createSnapshotStore } from './snapshot.ts';

const first = '2026-12-01T10:00:00.000Z';
const second = '2026-12-01T10:05:00.000Z';
const third = '2026-12-01T11:00:00.000Z';
const nobody = { ...sessions, response: { playerCount: 0, players: [] } };
const directories: string[] = [];

function tempDirectory() {
  const directory = mkdtempSync(join(tmpdir(), 'pz-last-seen-'));
  directories.push(directory);
  return directory;
}

afterEach(() => {
  for (const dir of directories.splice(0)) rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

test('restores a sighting after restart and refreshes the same record on reconnect', () => {
  const directory = tempDirectory();
  const start = () => createSnapshotStore('live', openPlayerHistory(directory));
  const store = start();
  store.update({ sessions, playerstats: stats }, first);
  expect(store.update({}, second)).toMatchObject({ players: { state: 'stale' }, lastSeenPlayers: [] });
  const left = store.update({ sessions: nobody }, second)!;
  expect(left.players.value).toEqual({ count: 0, characters: [] });
  expect(left.lastSeenPlayers).toMatchObject([{ name: 'Example Character', lastSeenAt: first, x: 100,
    stats: { state: 'stale', at: first, value: { zombieKills: 3 } } }]);

  const restarted = start();
  expect(restarted.read()).toMatchObject({ players: { state: 'unavailable' }, lastSeenPlayers: left.lastSeenPlayers });
  const moved = { ...sessions.response.players[0], x: 450 };
  const returned = restarted.update({
    sessions: { ...sessions, response: { playerCount: 1, players: [moved] } },
    playerstats: { ...stats, response: { players: [{ ...stats.response.players[0], zombieKills: 10 }] } }
  }, third)!;
  expect(returned).toMatchObject({ players: { value: { count: 1, characters: [
    { x: 450, stats: { state: 'fresh', value: { zombieKills: 10 } } }
  ] } }, lastSeenPlayers: [] });
  const saved = start().read()!;
  expect(saved.lastSeenPlayers).toMatchObject([{ x: 450, lastSeenAt: third, stats: { value: { zombieKills: 10 } } }]);
  expect(JSON.stringify(saved)).not.toMatch(/characterKey|[a-f0-9]{64}|example-account/);
  expect(readFileSync(join(directory, 'last-seen.json'), 'utf8')).not.toContain(moved.username);
});

test('distinguishes accounts sharing a display name and replaces a new character without carrying over old stats', () => {
  const store = createSnapshotStore('live');
  const a = sessions.response.players[0];
  const b = { ...a, username: 'second-account', x: 99 };
  store.update({ sessions, playerstats: stats }, first);
  store.update({ sessions: { ...sessions, response: { playerCount: 1, players: [b] } } }, second);
  expect(store.update({ sessions: nobody }, third)?.lastSeenPlayers.map(p => [p.x, p.lastSeenAt]))
    .toEqual([[99, second], [100, first]]);
  store.update({ sessions: { ...sessions, response: { playerCount: 1, players: [{ ...a, name: 'New Character' }] } } }, third);
  expect(store.update({ sessions: nobody }, third)?.lastSeenPlayers).toMatchObject([
    { name: 'New Character', stats: { state: 'unavailable' } }, { x: 99, lastSeenAt: second }
  ]);
});

test('redacts a newly reported private alias from an archived sighting', () => {
  const directory = tempDirectory();
  const store = createSnapshotStore('live', openPlayerHistory(directory));
  store.update({ sessions, playerstats: stats }, first);
  store.update({ sessions: nobody }, second);
  store.update({ playerstats: { response: { players: [{ steamName: 'Example Character', steamDisplayName: 'Fitness' }] } } }, third);
  const text = readFileSync(join(directory, 'last-seen.json'), 'utf8');
  expect(text).not.toMatch(/Example Character|Fitness|example-account/);
  expect(store.read()?.lastSeenPlayers).toMatchObject([
    { name: 'Unknown character', lastSeenAt: first, stats: { value: { skills: [] } } }
  ]);
});

test('leaves an unreadable history intact and keeps serving observations in memory', () => {
  const directory = tempDirectory();
  const file = join(directory, 'last-seen.json');
  writeFileSync(file, '{interrupted');
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const store = createSnapshotStore('live', openPlayerHistory(directory));
  store.update({ sessions }, first);
  expect(store.update({ sessions: nobody }, second)?.lastSeenPlayers).toHaveLength(1);
  expect(readFileSync(file, 'utf8')).toBe('{interrupted');
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('Could not load player history'));
});

test('retries a failed write with the original sighting even after the player leaves', () => {
  const directory = tempDirectory();
  const file = join(directory, 'last-seen.json');
  const store = createSnapshotStore('live', openPlayerHistory(directory));
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  mkdirSync(file); // A directory at the destination prevents the atomic rename.
  expect(store.update({ sessions }, first)?.players.value?.count).toBe(1);
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('Could not save player history'));
  rmSync(file, { recursive: true });
  store.update({ sessions: nobody }, second);
  const restored = createSnapshotStore('live', openPlayerHistory(directory));
  expect(restored.read()?.lastSeenPlayers).toMatchObject([{ lastSeenAt: first, x: 100 }]);
});
