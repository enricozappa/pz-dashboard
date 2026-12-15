import { Client, FileInfo, FileType } from 'basic-ftp';
import { Readable } from 'node:stream';
import { stripVTControlCharacters } from 'node:util';
import { pipeline } from 'node:stream/promises';
import { expect, test, vi } from 'vitest';
import { createLiveRefresh } from './live.ts';
import { createSnapshotStore } from './snapshot.ts';
import sessions from '../../../docs/fixtures/admin-session/sessions.json' with { type: 'json' };
import stats from '../../../docs/fixtures/admin-session/playerstats.json' with { type: 'json' };
import status from '../../../docs/fixtures/admin-session/status.json' with { type: 'json' };

test('writes sightings on the batch connection and serves them after a cold start with no players', async () => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  const queue = 'mod_storage/jsonapi/jsonapi-queue.json';
  const archive = 'Lua/pz-dashboard-last-seen-a.json';
  // Build 42.23 left the old mod files alongside the dashboard's active history.
  const legacyQueue = '[{"id":"old-batch"}]';
  const remote = new Map([
    ['Lua/jsonapi-queue.json', legacyQueue],
    ['Lua/jsonapi-resp-init.json', JSON.stringify({ status: 'ready', timestamp: Date.now() - 60_000 })],
    [queue, '[]'], ['mod_storage/jsonapi/jsonapi-resp-init.json', JSON.stringify({ status: 'ready', timestamp: Date.now() })],
    ['server-console.txt', 'LOG  : General      f:0 st:123> version=42.23.0 revision=example\n'],
    ['Server/servertest.ini', 'Mods=Demo'], ['gportal_zomboid_savemeta.json', '{}']]);
  let occupied = true;
  const login = vi.spyOn(Client.prototype, 'access').mockResolvedValue({ code: 230, message: '' });
  vi.spyOn(Client.prototype, 'list').mockImplementation(async path => {
    if (path === 'Logs') return [];
    expect(path).toBe('Lua');
    return Array.from(remote.keys()).filter(key => key.startsWith('Lua/')).map(key =>
      Object.assign(new FileInfo(key.slice(4)), { type: FileType.File, size: Buffer.byteLength(remote.get(key)!) }));
  });
  const download = vi.spyOn(Client.prototype, 'downloadTo').mockImplementation(async (target, path) => {
    if (typeof target === 'string' || !remote.has(path)) throw new Error('Unexpected read');
    await pipeline(Readable.from([Buffer.from(remote.get(path)!)]), target);
    return { code: 226, message: '' };
  });
  const upload = vi.spyOn(Client.prototype, 'uploadFrom').mockImplementation(async (source, path) => {
    if (typeof source === 'string') throw new Error('Unexpected local file');
    let text = '';
    for await (const chunk of source) text += chunk;
    if (path === queue) {
      expect(download.mock.calls.at(-2)?.[1]).toBe('mod_storage/jsonapi/jsonapi-resp-init.json');
      expect(download.mock.calls.at(-1)?.[1]).toBe(queue);
      const responses = { sessions: occupied ? sessions : { ...sessions, response: { playerCount: 0, players: [] } }, status, playerstats: stats };
      for (const request of JSON.parse(text) as { id: string; path: keyof typeof responses }[]) {
        remote.set(`mod_storage/jsonapi/jsonapi-resp-${request.id}.json`, JSON.stringify(responses[request.path]));
      }
    } else {
      expect(path).toBe(archive);
      remote.set(path, text);
    }
    return { code: 226, message: '' };
  });
  vi.spyOn(Client.prototype, 'remove').mockImplementation(async path => {
    expect(path).toMatch(/^mod_storage\/jsonapi\/jsonapi-resp-[a-f\d-]+\.json$/);
    remote.delete(path);
    return { code: 250, message: '' };
  });
  try {
    for (const online of [true, false]) {
      occupied = online;
      const sync = createLiveRefresh({ secure: false }, createSnapshotStore('live'));
      const pending = sync();
      await vi.advanceTimersByTimeAsync(2001);
      const snapshot = await pending;
      expect(snapshot?.deceasedCharacters).toMatchObject({ state: 'fresh', value: [] });
      expect(snapshot?.players.value?.count).toBe(online ? 1 : 0);
      expect(snapshot?.lastSeenPlayers.map(p => p.name)).toEqual(online ? [] : ['Example Character']);
      expect(download.mock.calls.at(-1)?.[1]).toBe('server-console.txt');
    }
    expect(login).toHaveBeenCalledTimes(2);
    expect(download.mock.calls.some(([, path]) => path.startsWith('Lua/jsonapi-'))).toBe(false);
    expect(remote.get('Lua/jsonapi-queue.json')).toBe(legacyQueue);
    expect([...remote.keys()].filter(path => path.startsWith('mod_storage/'))).toEqual([
      queue, 'mod_storage/jsonapi/jsonapi-resp-init.json'
    ]);
    expect(upload.mock.calls.map(call => call[1])).toEqual([queue, archive, queue]);
    expect(upload.mock.contexts[0]).toBe(upload.mock.contexts[1]);
  } finally {
    vi.restoreAllMocks();
    vi.useRealTimers();
  }
});

test('reports the transport and FTP rejection without leaking upstream messages or retrying login', async () => {
  const access = vi.spyOn(Client.prototype, 'access').mockRejectedValue(
    Object.assign(new Error('private host and upstream response'), { code: 502 })
  );
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const info = vi.spyOn(console, 'info').mockImplementation(() => {});
  try {
    const sync = createLiveRefresh({ secure: true, host: 'private.invalid', user: 'private-login', password: 'private-password' }, createSnapshotStore('live'));
    expect(await sync()).toBeUndefined();
    expect(access).toHaveBeenCalledTimes(1);
    expect(info.mock.calls).toEqual([[expect.stringMatching(/^\S+Z Connecting to the game server \(explicit FTPS\)\.$/)]]);
    expect(error.mock.calls.map(([line]) => stripVTControlCharacters(line))).toEqual([expect.stringMatching(/^\S+Z FTP refresh incomplete during connection or login \(explicit FTPS, FTP 502\)\.$/)]);
  } finally {
    vi.restoreAllMocks();
  }
});

test('reuses the version for one startup and retries a missing header on the next scheduled read', async () => {
  const boot = Date.UTC(2023, 0, 1);
  let marker: unknown = { status: 'ready', timestamp: boot };
  let log = 'LOG  : General      f:0 st:123> version=42.22.2 revision=example\n' + 'x'.repeat(128 * 1024);
  let logReads = 0;
  const login = vi.spyOn(Client.prototype, 'access').mockResolvedValue({ code: 230, message: '' });
  vi.spyOn(Client.prototype, 'list').mockResolvedValue([]);
  vi.spyOn(console, 'info').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(Client.prototype, 'downloadTo').mockImplementation(async (target, path) => {
    if (typeof target === 'string') throw new Error('Unexpected file download');
    let content = '';
    if (path === 'gportal_zomboid_savemeta.json') content = '{}';
    if (path === 'mod_storage/jsonapi/jsonapi-queue.json') content = '[{"id":"busy"}]';
    if (path === 'mod_storage/jsonapi/jsonapi-resp-init.json') content = JSON.stringify(marker);
    if (path === 'server-console.txt') { logReads++; content = log; }
    await pipeline(Readable.from([Buffer.from(content)]), target);
    return { code: 226, message: '' };
  });
  const load = createLiveRefresh({ secure: false }, createSnapshotStore('live'));
  try {
    const startup = { lastRestartAt: { value: new Date(boot).toISOString() }, gameVersion: { value: '42.22.2' } };
    expect(await load()).toMatchObject(startup);
    expect(await load()).toMatchObject(startup);
    expect(logReads).toBe(1);
    for (const bad of [{ status: 'error', timestamp: boot }, { status: 'ready', timestamp: boot / 1000 },
      { status: 'ready', timestamp: Date.now() + 86_400_000 }]) {
      marker = bad;
      const result = await load();
      expect(result?.lastRestartAt.state).toBe('stale');
      expect(result?.gameVersion.state).toBe('stale');
    }
    expect(logReads).toBe(1);
    marker = { status: 'ready', timestamp: boot + 1000 };
    log = 'LOG  : General      f:0 st:123> mod version=12.34.56\n';
    const reboot = await load();
    expect(reboot?.lastRestartAt.value).toBe(new Date(boot + 1000).toISOString());
    expect(reboot?.gameVersion.state).toBe('unavailable');
    log = 'LOG  : General      f:0 st:123> version=42.22.3\n';
    expect((await load())?.gameVersion.value).toBe('42.22.3');
    expect(logReads).toBe(3);
    expect(login).toHaveBeenCalledTimes(7);
  } finally {
    vi.restoreAllMocks();
  }
});
