import { Client } from 'basic-ftp';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { expect, test, vi } from 'vitest';
import { createLiveSource } from './live.ts';

test('reports the transport and FTP rejection without leaking upstream messages or retrying login', async () => {
  const access = vi.spyOn(Client.prototype, 'access').mockRejectedValue(
    Object.assign(new Error('private host and upstream response'), { code: 502 })
  );
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const info = vi.spyOn(console, 'info').mockImplementation(() => {});
  try {
    expect(await createLiveSource({ secure: true, host: 'private.invalid', user: 'private-login', password: 'private-password' })()).toEqual({});
    expect(access).toHaveBeenCalledTimes(1);
    expect(info.mock.calls).toEqual([[expect.stringMatching(/^\S+Z Connecting to the game server \(explicit FTPS\)\.$/)]]);
    expect(warn.mock.calls).toEqual([[expect.stringMatching(/^\S+Z FTP refresh incomplete during connection or login \(explicit FTPS, FTP 502\)\.$/)]]);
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
  vi.spyOn(console, 'info').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(Client.prototype, 'downloadTo').mockImplementation(async (target, path) => {
    if (typeof target === 'string') throw new Error('Unexpected file download');
    let content = '';
    if (path === 'gportal_zomboid_savemeta.json') content = '{}';
    if (path === 'Lua/jsonapi-queue.json') content = '[{"id":"busy"}]';
    if (path === 'Lua/jsonapi-resp-init.json') content = JSON.stringify(marker);
    if (path === 'server-console.txt') { logReads++; content = log; }
    await pipeline(Readable.from([Buffer.from(content)]), target);
    return { code: 226, message: '' };
  });
  const load = createLiveSource({ secure: false });
  try {
    expect(await load()).toMatchObject({ restartMs: boot, gameVersion: '42.22.2' });
    expect(await load()).toMatchObject({ restartMs: boot, gameVersion: '42.22.2' });
    expect(logReads).toBe(1);
    for (const bad of [{ status: 'error', timestamp: boot }, { status: 'ready', timestamp: boot / 1000 },
      { status: 'ready', timestamp: Date.now() + 86_400_000 }]) {
      marker = bad;
      const result = await load();
      expect(result.restartMs).toBeUndefined();
      expect(result.gameVersion).toBeUndefined();
    }
    expect(logReads).toBe(1);
    marker = { status: 'ready', timestamp: boot + 1000 };
    log = 'LOG  : General      f:0 st:123> mod version=12.34.56\n';
    const reboot = await load();
    expect(reboot.restartMs).toBe(boot + 1000);
    expect(reboot.gameVersion).toBeUndefined();
    log = 'LOG  : General      f:0 st:123> version=42.22.3\n';
    expect((await load()).gameVersion).toBe('42.22.3');
    expect(logReads).toBe(3);
    expect(login).toHaveBeenCalledTimes(7);
  } finally {
    vi.restoreAllMocks();
  }
});
