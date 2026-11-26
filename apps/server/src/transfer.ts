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

// FTP has no end offset. Use this only for the last read on a control session:
// truncating the data stream also closes basic-ftp's connection.
export async function readLogHeader(client: Client) {
  const limit = 64 * 1024;
  const header = Buffer.alloc(limit);
  let used = 0;
  const complete = new Error('Log header collected');
  try {
    await client.downloadTo(new Writable({
      write(chunk: Buffer, _encoding, done) {
        used += chunk.copy(header, used);
        done(used === limit ? complete : undefined);
      }
    }), 'server-console.txt');
  } catch (error) {
    if (error !== complete) throw error;
  }
  const text = header.toString('utf8', 0, used);
  return used === limit ? text.slice(0, text.lastIndexOf('\n') + 1) : text;
}
