import { randomUUID } from 'node:crypto';
import { Readable, Writable } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
import { Client } from 'basic-ftp';
import { ftpsOptions } from '../../apps/server/src/config/ftps.ts';

const client = new Client(5000);
const queue = 'jsonapi-queue.json';
const paths = ['sessions', 'status', 'playerstats'] as const;
const batch = paths.map(path => ({ id: randomUUID(), path, ...(path === 'playerstats' && { username: 'all' }) }));
const filename = (id: string) => `jsonapi-resp-${id}.json`;
const object = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

async function read(name: string, limit: number) {
  const chunks: Buffer[] = [];
  let size = 0;
  await client.downloadTo(new Writable({ write(chunk: Buffer, _, done) {
    size += chunk.length;
    if (size > limit) return done(new Error('Size limit'));
    chunks.push(chunk);
    done();
  } }), name);
  return Buffer.concat(chunks).toString('utf8');
}

function validPlayer(v: unknown, stats: boolean) {
  if (!object(v) || typeof v.username !== 'string' || typeof v.name !== 'string') return false;
  if (!stats) return Number.isInteger(v.x) && Number.isInteger(v.y);
  return Number.isFinite(v.hoursSurvived) && Number.isInteger(v.zombieKills) && object(v.skills) &&
    Object.values(v.skills).every(s => object(s) && Number.isInteger(s.level) && Number.isFinite(s.xp));
}

const deadline = setTimeout(() => client.close(), 45000);
try {
  await client.access(ftpsOptions());
  if (client.ftp.hasTLS) await client.send('PROT P');
  await client.cd('Lua');
  const entries = await client.list();
  if (batch.some(r => entries.some(e => e.name === filename(r.id)))) throw Error();
  if (await read(queue, 4096) !== '[]') throw Error();
  const started = performance.now();
  const payload = JSON.stringify(batch);
  await client.uploadFrom(Readable.from([payload]), queue);
  console.log({ uploadedBytes: Buffer.byteLength(payload) });
  const pending = new Set(batch);
  const identities = new Map<string, { username: string; name: string }[]>();
  let polls = 0;
  while (pending.size && performance.now() - started < 30000) {
    await delay(2000);
    polls++;
    const present = await client.list();
    for (const r of pending) {
      const name = filename(r.id);
      if (!present.some(e => e.name === name)) continue;
      const raw = await read(name, 1048576);
      let envelope: unknown;
      try { envelope = JSON.parse(raw); } catch { continue; }
      const data = object(envelope) && envelope.response;
      const count = object(data) && data.playerCount;
      const players = object(data) && data.players;
      const valid = object(envelope) && Number.isSafeInteger(envelope.timestamp) && envelope.status === 'success' &&
        object(data) && (r.path === 'status' ? Number.isInteger(count) && Number(count) >= 0 && typeof data.serverName === 'string' :
        Array.isArray(players) && players.every(v => validPlayer(v, r.path === 'playerstats')) &&
        (r.path === 'playerstats' || count === players.length));
      console.log({ endpoint: r.path, valid, count: Array.isArray(players) ? players.length : typeof count === 'number' ? count : null,
        observedMs: Math.round(performance.now() - started), bytes: Buffer.byteLength(raw) });
      if (valid && Array.isArray(players)) {
        identities.set(r.path, players.map(p => ({ username: p.username, name: p.name })));
        if (r.path === 'sessions') console.log({
          zTypes: players.map(p => Object.hasOwn(p, 'z') ? typeof p.z : 'absent'),
          namesEqualUsernames: players.filter(p => p.name === p.username).length
        });
        if (r.path === 'playerstats') console.log({
          skillCounts: players.map(p => Object.keys(p.skills).length),
          includesFitness: players.some(p => Object.hasOwn(p.skills, 'Fitness'))
        });
      }
      if (!valid) process.exitCode = 1;
      await client.remove(name);
      pending.delete(r);
    }
  }
  const sessions = identities.get('sessions');
  const stats = identities.get('playerstats');
  if (sessions && stats) console.log({
    uniqueIdentityMatches: sessions.filter(s => stats.filter(p =>
      p.username === s.username && p.name === s.name).length === 1).length
  });
  const idle = await read(queue, 4096) === '[]';
  console.log({ polls, unresolved: pending.size, idle });
  if (pending.size || !idle) process.exitCode = 1;
} catch {
  console.error('Batch incomplete. Reconcile before another submission.');
  process.exitCode = 1;
} finally {
  clearTimeout(deadline);
  client.close();
}
