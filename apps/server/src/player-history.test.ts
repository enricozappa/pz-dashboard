import { expect, test, vi } from 'vitest';
import sessions from '../../../docs/fixtures/admin-session/sessions.json' with { type: 'json' };
import stats from '../../../docs/fixtures/admin-session/playerstats.json' with { type: 'json' };
import { digest } from './deaths.ts';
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
  for (const text of ['{broken', '{"version":4}']) {
    contents.set(b, text);
    const store = createSnapshotStore('live');
    await expect(store.history.restore(files)).rejects.toThrow();
    expect(store.update({ sessions }, first)?.players.value?.count).toBe(1);
    await store.history.persist(files);
    expect(files.upload).not.toHaveBeenCalled();
  }
});

const death = { accountKey: digest(sessions.response.players[0].username), diedAt: '2026-12-01T10:03:00.000Z', hours: 12 };
const deadScore = { name: 'Example Character', zombieKills: 3, diedAt: death.diedAt };

test('migrates verified v2 history and restores the recovered record once, without changing the new life', async () => {
  const { files, contents, restart } = fakeFtp();
  const old = createSnapshotStore('live');
  const at = '2026-12-15T10:00:00.000Z';
  old.update({ sessions, playerstats: stats }, at);
  const data = { generation: 18, players: Object.fromEntries(old.history.entries) };
  contents.set(a, JSON.stringify({ version: 2, ...data, checksum: digest(JSON.stringify(data)) }));
  const store = await restart();
  expect(store.update({ deaths: [] }, at)?.deceasedCharacters.value).toEqual([]);
  const record = { ...death, hours: 1872, diedAt: '2026-12-14T17:20:50.076Z' };
  const expected = [{ name: 'Giamoco Poretti', zombieKills: 4303, diedAt: record.diedAt }];
  expect(store.update({ deaths: [record, record] }, at)?.deceasedCharacters.value).toEqual(expected);
  await store.history.persist(files);
  expect(JSON.parse(contents.get(b)!)).toMatchObject({ version: 3, generation: 19 });
  const again = await restart();
  expect(again.read()?.deceasedCharacters).toEqual({ value: expected, state: 'stale', at });
  expect(again.update({ deaths: [record] }, at)?.deceasedCharacters.value).toEqual(expected);
  expect(again.read()?.lastSeenPlayers).toMatchObject([{ name: 'Example Character' }]);
  await again.history.persist(files);
  expect(files.upload).toHaveBeenCalledTimes(1);
  contents.set(b, contents.get(b)!.replace('4303', '9999'));
  expect((await restart()).read()?.deceasedCharacters.value).toBeNull();
});

test('corrects only Giamoco’s imported score once even without the original death log', async () => {
  const { files, contents, restart } = fakeFtp();
  const original = { name: 'Giamoco Poretti', zombieKills: 4126, diedAt: '2026-12-14T17:20:50.076Z' };
  const namesake = { ...original, diedAt: '2026-12-15T10:00:00.000Z' };
  const other = { ...original, name: 'Another Character' };
  const deceased = { [digest('original')]: original, [digest('namesake')]: namesake, [digest('other')]: other };
  const data = { generation: 19, players: {}, archive: { deceased, pending: [], checkedAt: namesake.diedAt } };
  contents.set(a, JSON.stringify({ version: 3, ...data, checksum: digest(JSON.stringify(data)) }));
  const store = await restart();
  const expected = [{ ...original, zombieKills: 4303 }, namesake, other];
  expect(store.read()?.deceasedCharacters.value).toEqual(expected);
  await store.history.persist(files);
  expect(JSON.parse(contents.get(b)!)).toMatchObject({ version: 3, generation: 20 });
  const again = await restart();
  expect(again.read()?.deceasedCharacters.value).toEqual(expected);
  await again.history.persist(files);
  expect(files.upload).toHaveBeenCalledTimes(1);
});

test('archives an offline sighting once, drops the marker and redacts aliases discovered later', async () => {
  const { files, contents, restart } = fakeFtp();
  const store = await restart();
  store.update({ sessions, playerstats: stats }, first);
  const snapshot = store.update({ sessions: nobody, deaths: [death, death] }, second)!;
  expect(snapshot.deceasedCharacters).toEqual({ state: 'fresh', at: second, value: [deadScore] });
  expect(snapshot.lastSeenPlayers).toEqual([]);
  expect(snapshot.players.value).toEqual({ count: 0, characters: [] });
  expect(JSON.stringify(snapshot)).not.toMatch(/accountKey|example-account|[a-f0-9]{64}/);
  const stale = store.update({ playerstats: { response: { players: [{ steamName: deadScore.name }] } } }, third)!;
  expect(stale.deceasedCharacters).toEqual({ state: 'stale', at: second, value: [{ ...deadScore, name: 'Unknown character' }] });
  await store.history.persist(files);
  expect(contents.get(a)).not.toMatch(/Example Character|example-account/);
  expect((await restart()).read()?.deceasedCharacters).toEqual(stale.deceasedCharacters);
});

test('separates same-name lives, never passing kills across a confirmed death, even when stats fail', () => {
  const store = createSnapshotStore('live');
  store.update({ sessions, playerstats: stats }, first);
  const respawn = store.update({ sessions, deaths: [death] }, second)!;
  expect(respawn.players.value?.characters[0].stats.state).toBe('unavailable');
  expect(respawn.deceasedCharacters.value).toEqual([deadScore]);
  const next = { ...death, diedAt: '2026-12-01T10:30:00.000Z', hours: 0 };
  const after = store.update({ sessions: nobody, deaths: [death, next] }, third)!;
  expect(after.lastSeenPlayers).toEqual([]);
  expect(after.deceasedCharacters.value).toEqual([deadScore, { ...deadScore, diedAt: next.diedAt, zombieKills: null }]);
});

test.each(['Example Character', 'New Character'])('a delayed death after restart preserves both scores for %s', async name => {
  const { files, restart } = fakeFtp();
  const store = await restart();
  store.update({ sessions, playerstats: stats }, first);
  const next = {
    sessions: { ...sessions, response: { playerCount: 1, players: [{ ...sessions.response.players[0], name }] } },
    playerstats: { ...stats, response: { players: [{ ...stats.response.players[0], name, zombieKills: 0, hoursSurvived: 0.1 }] } }
  };
  expect(store.update(next, second)?.deceasedCharacters.state).toBe('unavailable');
  await store.history.persist(files);
  const recovered = await restart();
  const snapshot = recovered.update({ deaths: [death] }, third)!;
  expect(snapshot.deceasedCharacters.value).toEqual([deadScore]);
  expect(snapshot.lastSeenPlayers).toMatchObject([{ name, stats: { value: { zombieKills: 0 } } }]);
  await recovered.history.persist(files);
  expect((await restart()).read()?.deceasedCharacters.value).toEqual([deadScore]);
});

test('ignores unobserved, incompatible, old and future deaths and defers changes to stale membership', () => {
  const store = createSnapshotStore('live');
  store.update({ sessions, playerstats: stats }, first);
  const stale = store.update({ deaths: [death] }, second)!;
  expect(stale.players.state).toBe('stale');
  expect(stale.deceasedCharacters.value).toEqual([]);
  const ignored = store.update({ sessions: nobody, deaths: [
    { ...death, accountKey: digest('another') }, { ...death, hours: 1 },
    { ...death, diedAt: first }, { ...death, diedAt: third }
  ] }, second)!;
  expect(ignored.deceasedCharacters.value).toEqual([]);
  expect(ignored.lastSeenPlayers).toHaveLength(1);
  expect(store.update({ sessions: nobody, deaths: [death] }, third)?.deceasedCharacters.value).toEqual([deadScore]);
});

test('a death during FTP polling belongs to the life sampled just before it', () => {
  const store = createSnapshotStore('live');
  store.update({ sessions, playerstats: stats }, first);
  const updatedStats = { ...stats, response: { players: [{ ...stats.response.players[0], zombieKills: 4 }] } };
  const last = store.update({ sessions: { ...sessions, timestamp: Date.parse(death.diedAt) - 500 },
    playerstats: updatedStats, deaths: [death] }, '2026-12-01T10:03:01.000Z')!;
  expect(last.deceasedCharacters.value).toEqual([]);
  const after = store.update({ sessions: nobody, deaths: [death] }, second)!;
  expect(after.deceasedCharacters.value).toEqual([{ ...deadScore, zombieKills: 4 }]);
  expect(after.lastSeenPlayers).toEqual([]);
});

test('a late death clears stale stats from a same-name respawn without removing its new sighting', () => {
  const store = createSnapshotStore('live');
  store.update({ sessions, playerstats: stats }, first);
  store.update({ sessions }, second);
  const snapshot = store.update({ sessions: nobody, deaths: [death] }, third)!;
  expect(snapshot.deceasedCharacters.value).toEqual([deadScore]);
  expect(snapshot.lastSeenPlayers).toMatchObject([{ lastSeenAt: second, stats: { state: 'unavailable' } }]);
});
