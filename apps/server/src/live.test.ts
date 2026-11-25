import { Client } from 'basic-ftp';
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
