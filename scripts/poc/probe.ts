import { jsonApiDirectory } from '../../apps/server/src/queue.ts';
import { ftpsOptions } from '../../apps/server/src/config/ftps.ts';
import { Client } from 'basic-ftp';
import { Writable } from 'node:stream';
import { inspect, type Source } from './inspect.ts';

const sources: Source[] = ['ini', 'startup', 'world'];
const samples = ['Mods=DemoA;DemoB\nWorkshopItems=100', '{}', '{"active":{"stats":{}}}'];
const started = performance.now();
const args = process.argv.slice(2);

function setting(key: string) {
  const value = process.env[key];
  if (!value || /[\r\n\0]/.test(value)) throw new Error('Invalid setting');
  return value;
}

async function probe() {
  if (!args.length) {
    return sources.map((source, i) => ({ source, synthetic: true, ...inspect(source, samples[i]) }));
  }
  if (args.length !== 1 || !['--list', '--live-read'].includes(args[0])) throw new Error('Unknown option');
  const options = ftpsOptions();
  const client = new Client(5000);
  const deadline = setTimeout(() => client.close(), 30000);
  try {
    await client.access(options);
    if (options.secure) await client.send('PROT P');
    if (args[0] === '--list') {
      const entries = await client.list();
      console.log({ entries: entries.length, directories: entries.filter(entry => entry.isDirectory).length });
      return;
    }
    const paths = [setting('ZOMBOID_SERVER_INI_PATH'), `${jsonApiDirectory}/jsonapi-resp-init.json`, setting('ZOMBOID_SAVEMETA_PATH')];
    for (const [i, source] of sources.entries()) {
      const chunks: Buffer[] = [];
      let bytes = 0;
      const sink = new Writable({ write(chunk: Buffer, _encoding, done) {
        bytes += chunk.length;
        if (bytes > 1024 * 1024) return done(new Error('Source exceeds byte limit'));
        chunks.push(chunk);
        done();
      } });
      await client.downloadTo(sink, paths[i]);
      console.log({ source, bytes, ...inspect(source, Buffer.concat(chunks).toString('utf8')) });
    }
  } finally {
    clearTimeout(deadline);
    client.close();
  }
}

try {
  const result = await probe();
  if (result) console.log(result);
} catch (error) {
  const code = error instanceof Error && "code" in error ? error.code : undefined;
  if (["ERR_TLS_CERT_ALTNAME_INVALID", "CERT_HAS_EXPIRED", "ECONNREFUSED", "ENOTFOUND", "ETIMEDOUT", "UNABLE_TO_VERIFY_LEAF_SIGNATURE", 530].includes(code as string | number)) console.error(code);
  console.error('Probe incomplete. Check options, configuration, transfer limits and source format.');
  process.exitCode = 1;
} finally {
  console.log({ elapsedMs: Math.round(performance.now() - started) });
}
