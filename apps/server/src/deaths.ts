import { createHash } from 'node:crypto';
import type { Client } from 'basic-ftp';
import { readFile } from './transfer.ts';

export function digest(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

// The maintainer confirmed the final kill count after the dashboard stopped syncing.
export const recoveredLife = {
  directory: 'logs_2026-12-14_19-39', diedAt: '2026-12-14T17:20:50.076Z',
  hours: 1872, name: 'Giamoco Poretti', zombieKills: 4303
};

export interface Death {
  accountKey: string;
  diedAt: string;
  hours: number;
}

// The game logs local wall time. Match both offsets and reject impossible or
// ambiguous clock readings at the daylight saving transition.
const clock = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', fractionalSecondDigits: 3
});

function utc(day: string, month: string, year: string, time: string) {
  const local = `20${year}-${month}-${day} ${time}`;
  const candidates = ['+01:00', '+02:00'].map(offset => Date.parse(local.replace(' ', 'T') + offset))
    .filter(ms => Number.isFinite(ms) && clock.format(ms).replace(',', '.') === local);
  return candidates.length === 1 ? new Date(candidates[0]).toISOString() : undefined;
}

const died = /^\[(\d\d)-(\d\d)-(\d\d) (\d\d:\d\d:\d\d\.\d{3})\] \[\d{1,20}\]\[([^\[\]\r\n]{1,128})\]\[-?\d+,-?\d+,-?\d+\]\[Died\]\[Hours Survived: (\d+)\]\.$/;

export function parseDeaths(text: string): Death[] {
  const deaths: Death[] = [];
  for (const line of text.split(/\r?\n/)) {
    const match = died.exec(line);
    if (!match) continue;
    const [, day, month, year, time, account, hours] = match;
    const diedAt = utc(day, month, year, time);
    if (diedAt && Number.isSafeInteger(Number(hours))) {
      deaths.push({ accountKey: digest(account), diedAt, hours: Number(hours) });
    }
  }
  return deaths;
}

const logName = /^\d{4}-\d{2}-\d{2}_\d{2}-\d{2}_PerkLog\.txt$/;
const archiveName = /^logs_\d{4}-\d{2}-\d{2}(?:_\d{2}-\d{2})?$/;

// Only the active logs grow. Revisit recent rotations on a cold start or
// restart, including the archive that identifies this world's recovered score.
export function createDeathReader() {
  const cached = new Map<string, Death[]>();
  return async (client: Client) => {
    const root = await client.list('Logs');
    const archives = root.filter(f => f.isDirectory && archiveName.test(f.name)).map(f => f.name).sort().reverse();
    const recent = new Set(archives.slice(0, 6));
    if (archives.includes(recoveredLife.directory)) recent.add(recoveredLife.directory);
    for (const path of cached.keys()) if (!recent.has(path)) cached.delete(path);

    let remaining = 2 * 1024 * 1024;
    async function readLogs(dir: string, listing: typeof root) {
      const logs = listing.filter(f => f.isFile && logName.test(f.name));
      if (logs.length > 4) throw new Error('Too many perk logs');
      const events: Death[] = [];
      for (const file of logs) {
        const limit = Math.min(remaining, 512 * 1024);
        if (file.size > limit) throw new Error('Perk log too large');
        const text = await readFile(client, dir + '/' + file.name, limit);
        remaining -= Buffer.byteLength(text);
        events.push(...parseDeaths(text));
      }
      return events;
    }
    const deaths = await readLogs('Logs', root);
    for (const dir of recent) {
      const path = 'Logs/' + dir;
      const events = cached.get(dir) ?? await readLogs(path, await client.list(path));
      cached.set(dir, events);
      deaths.push(...events);
    }
    return deaths.sort((a, b) => a.diedAt.localeCompare(b.diedAt));
  };
}
