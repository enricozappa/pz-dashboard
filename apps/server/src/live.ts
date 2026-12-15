import { Readable } from 'node:stream';
import { Client, type AccessOptions } from 'basic-ftp';
import { createDeathReader } from './deaths.ts';
import { createBatchReader, jsonApiDirectory } from './queue.ts';
import { logEvent } from './log.ts';
import { readFile, readLogHeader } from './transfer.ts';
import { readyMarkerSchema, startupVersion, type Sources } from './sources.ts';
import type { createSnapshotStore } from './snapshot.ts';

function failureCode(error: unknown) {
  if (error instanceof SyntaxError) return 'invalid JSON';
  if (!(error instanceof Error) || !('code' in error)) return 'operation failed';
  const code = error.code;
  if (typeof code === 'number' && Number.isInteger(code) && code >= 400 && code <= 599) return `FTP ${code}`;
  const safeCodes = ['ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'EAI_AGAIN', 'ETIMEDOUT',
    'ENETUNREACH', 'EHOSTUNREACH', 'ERR_TLS_CERT_ALTNAME_INVALID', 'CERT_HAS_EXPIRED', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE'];
  return typeof code === 'string' && safeCodes.includes(code) ? code : 'operation failed';
}

async function readOptional<T>(source: string, read: () => Promise<T>) {
  try {
    return await read();
  } catch (error) {
    logEvent(`FTP refresh could not read ${source} (${failureCode(error)}).`, 'error');
    return undefined;
  }
}

export function createLiveRefresh(options: AccessOptions, store: ReturnType<typeof createSnapshotStore>) {
  const readDeaths = createDeathReader();
  const readBatch = createBatchReader();
  let versionForBoot: { restartMs: number; version: string } | undefined;
  const transport = options.secure ? 'explicit FTPS' : 'plain FTP';
  return async () => {
    const client = new Client(5000, { maxListingBytes: 1024 * 1024 });
    const deadline = setTimeout(() => client.close(), 45_000);
    const result: Sources = {};
    const read = (path: string, limit?: number) => readFile(client, path, limit);
    const upload = async (path: string, text: string) => { await client.uploadFrom(Readable.from([text]), path); };
    const historyFiles = { read, upload, list: () => client.list('Lua') };
    let players: ReturnType<typeof store.observePlayers> | undefined;
    let stage = 'connection or login';
    try {
      logEvent(`Connecting to the game server (${transport}).`);
      await client.access(options);
      stage = 'data protection setup';
      if (options.secure) await client.send('PROT P');
      await readOptional('player history', () => store.history.restore(historyFiles));
      if (!store.read() && (store.history.entries.size || store.history.deceased.size)) store.update({});
      result.ini = await readOptional('server configuration', () => read('Server/servertest.ini'));
      result.metadata = await readOptional('world metadata', async () => JSON.parse(await read('gportal_zomboid_savemeta.json')) as unknown);
      const marker = await readOptional('server ready marker', async () =>
        readyMarkerSchema.parse(JSON.parse(await read(`${jsonApiDirectory}/jsonapi-resp-init.json`, 1024))));
      result.restartMs = marker?.timestamp;
      stage = 'mod queue';
      await readOptional('mod queue', () => readBatch({
        read, upload,
        async remove(path) { await client.remove(path); }
      }, result));
      const observedAt = new Date().toISOString();
      result.deaths = await readOptional('death logs', () => readDeaths(client));
      stage = 'server startup metadata';
      players = store.observePlayers(result, observedAt);
      try {
        await store.history.persist(historyFiles);
      } catch (error) {
        logEvent(`FTP player history save incomplete (${failureCode(error)}). The next sync will retry.`, 'error');
      }
      if (marker) {
        if (versionForBoot?.restartMs !== marker.timestamp) {
          versionForBoot = undefined;
          const version = await readOptional('game version', async () => startupVersion(await readLogHeader(client)));
          if (version) versionForBoot = { restartMs: marker.timestamp, version };
        }
        result.gameVersion = versionForBoot?.version;
      }
    } catch (error) {
      logEvent(`FTP refresh incomplete during ${stage} (${transport}, ${failureCode(error)}).`, 'error');
    } finally {
      clearTimeout(deadline);
      client.close();
    }
    return players ? store.publish(result, players) : store.update(result);
  };
}
