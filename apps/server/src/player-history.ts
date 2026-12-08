import { createHash } from 'node:crypto';
import { lastSeenPlayerSchema } from '@pz/shared';
import { z } from 'zod';
import { logEvent } from './log.ts';

const paths = ['Lua/pz-dashboard-last-seen-a.json', 'Lua/pz-dashboard-last-seen-b.json'] as const;
const maxBytes = 4 * 1024 * 1024;
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const entrySchema = z.object({ characterKey: digest, player: lastSeenPlayerSchema });
const playersSchema = z.record(digest, entrySchema);
const fileSchema = z.object({ version: z.literal(2), generation: z.int().positive(), players: z.unknown(), checksum: digest });
const legacySchema = z.object({ version: z.literal(1), players: playersSchema });
type SavedHistory = { generation: number; players: z.infer<typeof playersSchema> };

export interface HistoryFiles {
  list(): Promise<{ name: string; size: number; isFile: boolean }[]>;
  read(path: string, limit: number): Promise<string>;
  upload(path: string, text: string): Promise<void>;
}

function checksum(generation: number, players: unknown) {
  return createHash('sha256').update(JSON.stringify({ generation, players })).digest('hex');
}

function decode(text: string): SavedHistory | undefined {
  let data: unknown;
  try { data = JSON.parse(text); } catch { return undefined; }
  if (data && typeof data === 'object' && 'version' in data) {
    if (data.version === 1) {
      const legacy = legacySchema.safeParse(data).data;
      return legacy && { generation: 0, players: legacy.players };
    }
    if (data.version !== 2) throw new Error('Unsupported player history version');
  }
  const file = fileSchema.safeParse(data).data;
  if (!file || checksum(file.generation, file.players) !== file.checksum) return undefined;
  const players = playersSchema.safeParse(file.players).data;
  return players && { generation: file.generation, players };
}

export function openPlayerHistory() {
  const entries = new Map<string, z.infer<typeof entrySchema>>();
  let ready = false;
  let dirty = false;
  let nextSlot = 0;
  let generation = 0;

  async function restore(files: HistoryFiles) {
    if (ready) return;
    // A successful directory listing distinguishes a first run from an unreadable file.
    const listing = await files.list();
    let newest: SavedHistory | undefined;
    let missingSlot: number | undefined;
    let uncertain = false;
    for (const [slot, path] of paths.entries()) {
      const file = listing.find(item => item.name === path.slice('Lua/'.length));
      if (!file) {
        missingSlot ??= slot;
        continue;
      }
      let saved: SavedHistory | undefined;
      try {
        if (!file.isFile) throw new Error('Expected a regular FTP player history file');
        if (file.size <= maxBytes) saved = decode(await files.read(path, maxBytes));
      } catch {
        // The other copy can be displayed, but this could be a newer valid file.
        uncertain = true;
        continue;
      }
      if (!saved) {
        logEvent('One FTP player history copy is invalid.', 'error');
      } else if (!newest || saved.generation > newest.generation) {
        newest = saved;
        nextSlot = 1 - slot;
      }
    }
    if (newest) {
      generation = newest.generation;
      for (const [key, remote] of Object.entries(newest.players)) {
        const local = entries.get(key);
        if (!local || remote.player.lastSeenAt > local.player.lastSeenAt) {
          entries.set(key, remote);
        } else if (remote.characterKey === local.characterKey && remote.player.stats.at &&
          (!local.player.stats.at || remote.player.stats.at > local.player.stats.at)) {
          local.player.stats = { ...remote.player.stats, state: 'stale' };
        }
      }
    }
    if (uncertain) throw new Error('Could not establish the latest FTP player history');
    if (!newest && missingSlot !== undefined) {
      nextSlot = missingSlot;
    } else if (!newest) {
      throw new Error('Neither FTP player history copy is readable');
    }
    ready = true;
  }

  async function persist(files: HistoryFiles) {
    if (!ready || !dirty) return;
    const path = paths[nextSlot];
    const nextGeneration = generation + 1;
    if (!Number.isSafeInteger(nextGeneration)) throw new Error('Invalid FTP player history generation');
    const players = Object.fromEntries(entries);
    const payload = JSON.stringify({ version: 2, generation: nextGeneration, players, checksum: checksum(nextGeneration, players) });
    if (Buffer.byteLength(payload) > maxBytes) throw new Error('Player history exceeds size limit');
    await files.upload(path, payload);
    // Keep the previous good slot until the FTP server returns the complete new copy.
    if (await files.read(path, maxBytes) !== payload) throw new Error('Incomplete FTP player history');
    generation = nextGeneration;
    nextSlot = 1 - nextSlot;
    dirty = false;
  }
  return { entries, restore, persist, markChanged() { dirty = true; } };
}
