import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { lastSeenPlayerSchema } from '@pz/shared';
import { z } from 'zod';
import { logEvent } from './log.ts';

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const entrySchema = z.object({ characterKey: digest, player: lastSeenPlayerSchema });
const fileSchema = z.object({ version: z.literal(1), players: z.record(digest, entrySchema) });

// Only the live backend supplies a directory. Mock data stays in memory.
export function openPlayerHistory(directory?: string) {
  const entries = new Map<string, z.infer<typeof entrySchema>>();
  const file = directory && join(directory, 'last-seen.json');
  let writable = true;
  if (file) {
    try {
      const saved = fileSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
      for (const [key, entry] of Object.entries(saved.players)) entries.set(key, entry);
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) {
        writable = false; // Preserve an unreadable or newer file for recovery.
        logEvent('Could not load player history. Using memory until the backend restarts.', 'warn');
      }
    }
  }

  let dirty = false;
  function save(changed: boolean) {
    dirty ||= changed;
    if (!dirty || !directory || !file || !writable) return;
    const temporary = file + '.' + randomUUID() + '.tmp';
    try {
      mkdirSync(directory, { recursive: true, mode: 0o700 });
      writeFileSync(temporary, JSON.stringify({ version: 1, players: Object.fromEntries(entries) }),
        { flag: 'wx', mode: 0o600, flush: true });
      renameSync(temporary, file);
      dirty = false;
    } catch {
      logEvent('Could not save player history. The next sync will retry.', 'warn');
      try { rmSync(temporary, { force: true }); } catch { /* Leave the last complete file in place. */ }
    }
  }
  return { entries, save };
}
