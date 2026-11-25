import { Writable } from 'node:stream';
import type { Client } from 'basic-ftp';

export async function readFile(client: Client, path: string, limit = 1024 * 1024) {
  const chunks: Buffer[] = [];
  let bytes = 0;
  await client.downloadTo(new Writable({
    write(chunk: Buffer, _encoding, done) {
      bytes += chunk.length;
      if (bytes > limit) return done(new Error('Source exceeds byte limit'));
      chunks.push(chunk);
      done();
    }
  }), path);
  return Buffer.concat(chunks).toString('utf8');
}
