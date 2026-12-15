import { Client, FileInfo, FileType } from 'basic-ftp';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { expect, test, vi } from 'vitest';
import { createDeathReader, digest, parseDeaths } from './deaths.ts';

const line = '[01-12-26 11:03:00.000] [12345678901234567][private user][1,2,0][Died][Hours Survived: 12].';
const event = { accountKey: digest('private user'), diedAt: '2026-12-01T10:03:00.000Z', hours: 12 };

test('only accepts complete perk deaths, discards private fields and handles the server clock', () => {
  const events = parseDeaths([line, line.replace('Died', 'Login'), line.slice(0, -3), 'chat ' + line,
    line.replace('01-12', '31-02'), line.replace('01-12-26 11', '25-10-26 02'),
    line.replace('01-12-26 11', '29-03-26 02'), line.replace('01-12', '01-07')].join('\r\n'));
  expect(events).toEqual([event, { ...event, diedAt: '2026-07-01T09:03:00.000Z' }]);
  expect(JSON.stringify(events)).not.toMatch(/private user|12345678901234567|1,2,0/);
});

test('only reads bounded perk logs, follows rotations and caches completed archives', async () => {
  const client = new Client();
  const file = (name: string, type = FileType.File, size = 100) => Object.assign(new FileInfo(name), { type, size });
  const dir = 'logs_2026-12-01_14-30';
  const name = '2026-12-01_11-00_PerkLog.txt';
  const root = [file(name), file('2026-12-01_11-00_chat.txt'), file('../' + name), file('logs_../', FileType.Directory)];
  const list = vi.spyOn(client, 'list').mockImplementation(async path => path === 'Logs' ? root : [file(name)]);
  const download = vi.spyOn(client, 'downloadTo').mockImplementation(async target => {
    if (typeof target === 'string') throw new Error();
    await pipeline(Readable.from([Buffer.from(line)]), target);
    return { code: 226, message: '' };
  });
  const read = createDeathReader();
  try {
    expect(await read(client)).toEqual([event]);
    root[0] = file(dir, FileType.Directory);
    expect(await read(client)).toEqual([event]);
    expect(await read(client)).toEqual([event]);
    expect(list.mock.calls.map(([path]) => path)).toEqual(['Logs', 'Logs', 'Logs/' + dir, 'Logs']);
    expect(download.mock.calls.map(([, path]) => path)).toEqual(['Logs/' + name, 'Logs/' + dir + '/' + name]);
    root[0] = file(name, FileType.File, 1024 * 1024);
    await expect(read(client)).rejects.toThrow('too large');
    expect(download).toHaveBeenCalledTimes(2);
  } finally {
    client.close();
  }
});
