import { expect, test, vi } from 'vitest';
import sessions from '../../../docs/fixtures/admin-session/sessions.json' with { type: 'json' };
import stats from '../../../docs/fixtures/admin-session/playerstats.json' with { type: 'json' };
import type { HistoryFiles } from './player-history.ts';
import { createSnapshotStore } from './snapshot.ts';

const first = '2026-12-01T10:00:00.000Z';
const second = '2026-12-01T10:05:00.000Z';
const third = '2026-12-01T11:00:00.000Z';
const nobody = { ...sessions, response: { playerCount: 0, players: [] } };
const a = 'Lua/pz-dashboard-last-seen-a.json';
const b = 'Lua/pz-dashboard-last-seen-b.json';

function fakeFtp() {
  const contents = new Map<string, string>();
  const files = {
    list: vi.fn(async () => Array.from(contents, ([path, text]) => ({
      name: path.slice(4), size: Buffer.byteLength(text), isFile: true
    }))),
    read: vi.fn(async (path: string, limit: number) => {
      const text = contents.get(path);
      if (text === undefined || Buffer.byteLength(text) > limit) throw new Error('Unreadable file');
      return text;
    }),
    upload: vi.fn(async (path: string, text: string) => { contents.set(path, text); })
  } satisfies HistoryFiles;
  async function restart() {
    const store = createSnapshotStore('live');
    await store.history.restore(files);
    store.update({});
    return store;
  }
  return { files, contents, restart };
}

test('rotates verified copies, restores the newest sighting and refreshes the same record on reconnect', async () => {
  const { files, contents, restart } = fakeFtp();
  const store = await restart();
  store.update({ sessions, playerstats: stats }, first);
  await store.history.persist(files);
  expect(store.update({}, second)).toMatchObject({ players: { state: 'stale' }, lastSeenPlayers: [] });
  const left = store.update({ sessions: nobody }, second)!;
  await store.history.persist(files);
  expect(files.upload).toHaveBeenCalledTimes(1);
  const original = contents.get(a);
  expect(left.players.value).toEqual({ count: 0, characters: [] });
  expect(left.lastSeenPlayers).toMatchObject([{ name: 'Example Character', lastSeenAt: first, x: 100,
    stats: { state: 'stale', at: first, value: { zombieKills: 3 } } }]);
  const restarted = await restart();
  expect(restarted.read()).toMatchObject({ players: { state: 'unavailable' }, lastSeenPlayers: left.lastSeenPlayers });
  const moved = { ...sessions.response.players[0], x: 450 };
  const returned = restarted.update({
    sessions: { ...sessions, response: { playerCount: 1, players: [moved] } },
    playerstats: { ...stats, response: { players: [{ ...stats.response.players[0], zombieKills: 10 }] } }
  }, third)!;
  expect(returned).toMatchObject({ players: { value: { count: 1, characters: [
    { x: 450, stats: { state: 'fresh', value: { zombieKills: 10 } } }
  ] } }, lastSeenPlayers: [] });
  await restarted.history.persist(files);
  expect(contents.get(a)).toBe(original);
  expect(contents.get(b)).toBeTruthy();
  const saved = (await restart()).read()!;
  expect(saved.lastSeenPlayers).toMatchObject([{ x: 450, lastSeenAt: third, stats: { value: { zombieKills: 10 } } }]);
  expect(JSON.stringify(saved)).not.toMatch(/characterKey|[a-f0-9]{64}|example-account/);
  expect(contents.get(b)).not.toContain(moved.username);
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

test('saves late privacy redactions and keeps only sanitized labels in the public snapshot', async () => {
  const { files, contents, restart } = fakeFtp();
  const store = await restart();
  store.update({ sessions, playerstats: stats }, first);
  await store.history.persist(files);
  store.update({ sessions: nobody }, second);
  store.update({ playerstats: { response: { players: [{ steamName: 'Example Character', steamDisplayName: 'Fitness' }] } } }, third);
  await store.history.persist(files);
  expect(contents.get(b)).not.toMatch(/Example Character|Fitness|example-account/);
  expect((await restart()).read()?.lastSeenPlayers).toMatchObject([
    { name: 'Unknown character', lastSeenAt: first, stats: { value: { skills: [] } } }
  ]);
});

test('recovers the last good copy after an interrupted overwrite and retries only the damaged slot', async () => {
  const { files, contents, restart } = fakeFtp();
  const store = await restart();
  for (const at of [first, second]) {
    store.update({ sessions }, at);
    await store.history.persist(files);
  }
  const lastGood = contents.get(b);
  files.upload.mockImplementationOnce(async (path, text) => { contents.set(path, text.slice(0, -8)); });
  store.update({ sessions }, third);
  await expect(store.history.persist(files)).rejects.toThrow('Incomplete');
  expect(contents.get(b)).toBe(lastGood);
  expect((await restart()).read()?.lastSeenPlayers[0].lastSeenAt).toBe(second);
  store.update({ sessions: nobody }, third);
  await store.history.persist(files);
  expect(contents.get(b)).toBe(lastGood);
  expect((await restart()).read()?.lastSeenPlayers[0].lastSeenAt).toBe(third);
});

test('an uncertain restore blocks writes and merges sightings observed before FTP recovers', async () => {
  const { files, restart } = fakeFtp();
  const saved = await restart();
  saved.update({ sessions, playerstats: stats }, first);
  await saved.history.persist(files);
  const store = createSnapshotStore('live');
  files.read.mockRejectedValueOnce(new Error('Permission denied'));
  await expect(store.history.restore(files)).rejects.toThrow();
  store.update({ sessions }, second);
  await store.history.persist(files);
  expect(files.upload).toHaveBeenCalledTimes(1);
  await store.history.restore(files);
  await store.history.persist(files);
  expect((await restart()).read()?.lastSeenPlayers).toMatchObject([{ lastSeenAt: second, stats: { at: first } }]);
});

test('accepts a legacy file as generation zero and falls back to it if newer JSON fails its checksum', async () => {
  const { files, contents, restart } = fakeFtp();
  const old = createSnapshotStore('live');
  old.update({ sessions, playerstats: stats }, first);
  contents.set(a, JSON.stringify({ version: 1, players: Object.fromEntries(old.history.entries) }));
  const store = await restart();
  expect(store.read()?.lastSeenPlayers[0].lastSeenAt).toBe(first);
  store.update({ sessions, playerstats: stats }, second);
  await store.history.persist(files);
  const saved = contents.get(b)!;
  expect(JSON.parse(saved).generation).toBe(1);
  contents.set(b, saved.replace('Example Character', 'Corrupt Name'));
  expect((await restart()).read()?.lastSeenPlayers).toMatchObject([{ lastSeenAt: first, name: 'Example Character' }]);
});

test('recovers from an interrupted first upload using the unused slot', async () => {
  const { files, contents, restart } = fakeFtp();
  contents.set(a, '{interrupted');
  const store = await restart();
  store.update({ sessions }, first);
  await store.history.persist(files);
  expect(contents.get(a)).toBe('{interrupted');
  expect((await restart()).read()?.lastSeenPlayers[0].lastSeenAt).toBe(first);
});

test('displays the readable copy but defers writes when the other copy cannot be read', async () => {
  const { files, restart } = fakeFtp();
  const saved = await restart();
  for (const at of [first, second]) {
    saved.update({ sessions }, at);
    await saved.history.persist(files);
  }
  const store = createSnapshotStore('live');
  files.read.mockRejectedValueOnce(new Error('Read failed'));
  await expect(store.history.restore(files)).rejects.toThrow();
  expect(store.update({})?.lastSeenPlayers[0].lastSeenAt).toBe(second);
  store.update({ sessions }, third);
  await store.history.persist(files);
  expect(files.upload).toHaveBeenCalledTimes(2);
});

test('protects two corrupt copies or an unsupported version and still serves fresh observations', async () => {
  const { files, contents } = fakeFtp();
  contents.set(a, '{broken');
  for (const text of ['{broken', '{"version":3}']) {
    contents.set(b, text);
    const store = createSnapshotStore('live');
    await expect(store.history.restore(files)).rejects.toThrow();
    expect(store.update({ sessions }, first)?.players.value?.count).toBe(1);
    await store.history.persist(files);
    expect(files.upload).not.toHaveBeenCalled();
  }
});
