import { Readable } from 'node:stream';
import { Client, type AccessOptions } from 'basic-ftp';
import { createBatchReader } from './queue.ts';
import { logEvent } from './log.ts';
import { readFile } from './transfer.ts';
import type { Sources } from './sources.ts';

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
    logEvent(`FTP refresh could not read ${source} (${failureCode(error)}).`, 'warn');
    return undefined;
  }
}

export function createLiveSource(options: AccessOptions) {
  const readBatch = createBatchReader();
  const transport = options.secure ? 'explicit FTPS' : 'plain FTP';
  return async (): Promise<Sources> => {
    const client = new Client(5000);
    const deadline = setTimeout(() => client.close(), 45_000);
    const result: Sources = {};
    const read = (path: string, limit?: number) => readFile(client, path, limit);
    let stage = 'connection or login';
    try {
      logEvent(`Connecting to the game server (${transport}).`);
      await client.access(options);
      stage = 'data protection setup';
      if (options.secure) await client.send('PROT P');
      result.ini = await readOptional('server configuration', () => read('Server/servertest.ini'));
      result.metadata = await readOptional('world metadata', async () => JSON.parse(await read('gportal_zomboid_savemeta.json')) as unknown);
      stage = 'mod queue';
      await readBatch({
        read,
        async upload(path, text) { await client.uploadFrom(Readable.from([text]), path); },
        async remove(path) { await client.remove(path); }
      }, result);
    } catch (error) {
      logEvent(`FTP refresh incomplete during ${stage} (${transport}, ${failureCode(error)}).`, 'warn');
    } finally {
      clearTimeout(deadline);
      client.close();
    }
    return result;
  };
}
