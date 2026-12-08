import { afterEach, expect, test, vi } from 'vitest';
import { createBatchReader, type QueueFiles } from './queue.ts';
import type { Sources } from './sources.ts';
import { mockSource } from './mock.ts';

const queue = 'Lua/jsonapi-queue.json';
const responsePath = (id: string) => `Lua/jsonapi-resp-${id}.json`;
type Request = { id: string; path: 'sessions' | 'status' | 'playerstats'; username?: string };

function filesystem() {
  const source = mockSource();
  const files = new Map([[queue, '[]'], ['Lua/jsonapi-resp-init.json', '{}']]);
  const batches: Request[][] = [];
  const remote = {
    async read(path: string) {
      const value = files.get(path);
      if (value === undefined) throw new Error('Missing');
      return value;
    },
    async upload(path: string, payload: string) {
      expect(path).toBe(queue);
      const batch: Request[] = JSON.parse(payload);
      batches.push(batch);
      for (const item of batch) files.set(responsePath(item.id), JSON.stringify(source[item.path]));
    },
    async remove(path: string) { files.delete(path); }
  } satisfies QueueFiles;
  return { files, batches, remote, source };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

test.each(['[{"pending":true}]', '', '{}', undefined])('skips busy, ambiguous or missing queues (%s)', async value => {
  const { files, batches, remote } = filesystem();
  if (value === undefined) files.delete(queue);
  else files.set(queue, value);
  await createBatchReader()(remote, {}).catch(() => {});
  expect(batches).toHaveLength(0);
  expect(files.get(queue)).toBe(value);
});

test('publishes one fixed batch in dispatcher order and cleans only its three parsed responses', async () => {
  vi.useFakeTimers();
  const { files, batches, remote, source } = filesystem();
  const result: Sources = {};
  const refresh = createBatchReader()(remote, result);
  await vi.advanceTimersByTimeAsync(2000);
  await refresh;
  expect(batches).toHaveLength(1);
  expect(batches[0].map(row => [Object.keys(row), row.path, row.username])).toEqual([
    [['id', 'path'], 'sessions', undefined], [['id', 'path'], 'status', undefined],
    [['id', 'path', 'username'], 'playerstats', 'all']
  ]);
  expect(new Set(batches[0].map(row => row.id)).size).toBe(3);
  expect(result).toMatchObject({ sessions: source.sessions, status: source.status, playerstats: source.playerstats });
  expect([...files.keys()]).toEqual([queue, 'Lua/jsonapi-resp-init.json']);
});

test('bounds polling and reconciles an incomplete response before publishing fresh IDs', async () => {
  vi.useFakeTimers();
  const info = vi.spyOn(console, 'info').mockImplementation(() => {});
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const { files, batches, remote } = filesystem();
  const run = createBatchReader();
  const first: Sources = {};
  const refresh = run(remote, first);
  await vi.advanceTimersByTimeAsync(0);
  const latePath = responsePath(batches[0][2].id);
  files.set(latePath, '{');
  await vi.advanceTimersByTimeAsync(30_000);
  await refresh;
  expect(first.sessions).toBeDefined();
  expect(first.playerstats).toBeUndefined();
  await run(remote, {});
  expect(batches).toHaveLength(1);
  expect(info.mock.calls).toEqual([[expect.stringMatching(/^\S+Z Sending FTP batch \(sessions, status, playerstats\)\.$/)]]);
  expect(error.mock.calls).toEqual([[expect.stringContaining('1 of 3 requests unresolved')]]);
  expect(warn.mock.calls).toEqual([[expect.stringContaining('Previous responses are still unresolved')]]);
  files.set(latePath, JSON.stringify({ late: true }));
  const next: Sources = {};
  const recovered = run(remote, next);
  await vi.advanceTimersByTimeAsync(2000);
  await recovered;
  expect(next.playerstats).toEqual(mockSource().playerstats);
  expect(files.has(latePath)).toBe(false);
  expect(new Set(batches.flat().map(row => row.id)).size).toBe(6);
});
