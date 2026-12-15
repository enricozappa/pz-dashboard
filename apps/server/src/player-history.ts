import { deceasedCharacterSchema, lastSeenPlayerSchema, type DeceasedCharacter, type LastSeenPlayer } from '@pz/shared';
import { z } from 'zod';
import { digest, recoveredLife, type Death } from './deaths.ts';
import { logEvent } from './log.ts';

const paths = ['Lua/pz-dashboard-last-seen-a.json', 'Lua/pz-dashboard-last-seen-b.json'] as const;
const maxBytes = 4 * 1024 * 1024;
const keySchema = z.string().regex(/^[a-f0-9]{64}$/);
const entrySchema = z.object({ characterKey: keySchema, player: lastSeenPlayerSchema });
const playersSchema = z.record(keySchema, entrySchema);
const pendingSchema = z.object({
  accountKey: keySchema, lastSeenAt: z.iso.datetime(), until: z.iso.datetime(),
  name: z.string().min(1), zombieKills: z.int().nonnegative().nullable(), hours: z.number().nonnegative().nullable()
});
const archiveSchema = z.object({
  deceased: z.record(keySchema, deceasedCharacterSchema),
  pending: z.array(pendingSchema),
  checkedAt: z.iso.datetime().nullable()
});
const fileSchema = z.object({
  version: z.union([z.literal(2), z.literal(3)]), generation: z.int().positive(),
  players: z.unknown(), archive: z.unknown().optional(), checksum: keySchema
});
const legacySchema = z.object({ version: z.literal(1), players: playersSchema });
type SavedHistory = { generation: number; players: z.infer<typeof playersSchema>; archive?: z.infer<typeof archiveSchema> };

export interface HistoryFiles {
  list(): Promise<{ name: string; size: number; isFile: boolean }[]>;
  read(path: string, limit: number): Promise<string>;
  upload(path: string, text: string): Promise<void>;
}

function checksum(generation: number, players: unknown, archive?: unknown) {
  return digest(JSON.stringify({ generation, players, archive }));
}

function decode(text: string): SavedHistory | undefined {
  let data: unknown;
  try { data = JSON.parse(text); } catch { return undefined; }
  if (data && typeof data === 'object' && 'version' in data) {
    if (data.version === 1) {
      const legacy = legacySchema.safeParse(data).data;
      return legacy && { generation: 0, players: legacy.players };
    }
    if (data.version !== 2 && data.version !== 3) throw new Error('Unsupported player history version');
  }
  const file = fileSchema.safeParse(data).data;
  if (!file || checksum(file.generation, file.players, file.archive) !== file.checksum) return undefined;
  const players = playersSchema.safeParse(file.players).data;
  const archive = archiveSchema.safeParse(file.archive).data;
  if (file.version === 3 ? !archive : file.archive !== undefined) return undefined;
  return players && { generation: file.generation, players, archive };
}

function candidate(accountKey: string, player: LastSeenPlayer, until: string) {
  const stats = player.stats.value;
  return { accountKey, lastSeenAt: player.lastSeenAt, until, name: player.name,
    zombieKills: stats?.zombieKills ?? null, hours: stats?.hoursSurvived ?? null };
}

function deathId(accountKey: string, diedAt: string) {
  return digest(JSON.stringify([accountKey, diedAt]));
}

export function openPlayerHistory() {
  const entries = new Map<string, z.infer<typeof entrySchema>>();
  const deceased = new Map<string, DeceasedCharacter>();
  const pending = new Map<string, z.infer<typeof pendingSchema>>();
  const archivedDuringRestore = new Map<string, string>();
  let checkedAt: string | null = null;
  let ready = false;
  let dirty = false;
  let nextSlot = 0;
  let generation = 0;

  // Keep the last score across a replacement until a log confirms the boundary.
  function remember(accountKey: string, player: LastSeenPlayer, until: string) {
    pending.set(accountKey + player.lastSeenAt, candidate(accountKey, player, until));
    dirty = true;
  }

  function applyDeaths(events: Death[], at: string, protectedAccounts: Set<string>) {
    checkedAt = at;
    for (const { accountKey, diedAt, hours } of events) {
      const id = deathId(accountKey, diedAt);
      if (diedAt > at || deceased.has(id)) continue;
      const current = entries.get(accountKey)?.player;
      const earlier = Array.from(pending.values()).find(p => p.accountKey === accountKey &&
        p.lastSeenAt < diedAt && diedAt <= p.until);
      // A same-name respawn can advance membership while both log and stats
      // reads fail. Only the retained pre-death score belongs to the old life.
      const priorStats = current?.stats.state === 'stale' && current.stats.at < diedAt;
      const active = current && (current.lastSeenAt < diedAt || priorStats) && !protectedAccounts.has(accountKey)
        ? candidate(accountKey, current, at) : undefined;
      // The December 11 snapshot predates per-life history. Only import it on
      // the world with the matching death event, even after backups rotate.
      const recovered = diedAt === recoveredLife.diedAt && hours === recoveredLife.hours;
      const score = recovered ? recoveredLife : earlier ?? active;
      if (!score || (score.hours !== null && Math.floor(score.hours) > hours)) continue;
      if (earlier) pending.delete(accountKey + earlier.lastSeenAt);
      else if (active && current) {
        if (current.lastSeenAt < diedAt) entries.delete(accountKey);
        else current.stats = { state: 'unavailable', at: null, value: null };
      }
      if (!ready) archivedDuringRestore.set(accountKey, diedAt);
      deceased.set(id, { name: score.name, zombieKills: score.zombieKills, diedAt });
      dirty = true;
    }
  }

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
      if (newest.archive) {
        checkedAt ??= newest.archive.checkedAt;
        for (const [id, score] of Object.entries(newest.archive.deceased)) {
          if (deceased.has(id)) continue;
          // Correct the original import even after the matching perk log rotates away.
          if (score.diedAt === recoveredLife.diedAt && score.name === recoveredLife.name && score.zombieKills === 4126) {
            score.zombieKills = recoveredLife.zombieKills;
            dirty = true;
          }
          deceased.set(id, score);
        }
        for (const p of newest.archive.pending) pending.set(p.accountKey + p.lastSeenAt, p);
      }
      for (const [key, remote] of Object.entries(newest.players)) {
        const local = entries.get(key);
        if ((archivedDuringRestore.get(key) ?? '') > remote.player.lastSeenAt) continue;
        if (!local || remote.player.lastSeenAt > local.player.lastSeenAt) {
          entries.set(key, remote);
        } else if (remote.characterKey !== local.characterKey ||
          (local.player.stats.value && remote.player.stats.value &&
            local.player.stats.value.hoursSurvived < remote.player.stats.value.hoursSurvived)) {
          remember(key, remote.player, local.player.lastSeenAt);
        } else if (remote.player.stats.at &&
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
    archivedDuringRestore.clear();
    ready = true;
  }

  async function persist(files: HistoryFiles) {
    if (!ready || !dirty) return;
    const path = paths[nextSlot];
    const nextGeneration = generation + 1;
    if (!Number.isSafeInteger(nextGeneration)) throw new Error('Invalid FTP player history generation');
    const players = Object.fromEntries(entries);
    const archive = { deceased: Object.fromEntries(deceased), pending: [...pending.values()], checkedAt };
    const payload = JSON.stringify({ version: 3, generation: nextGeneration, players, archive,
      checksum: checksum(nextGeneration, players, archive) });
    if (Buffer.byteLength(payload) > maxBytes) throw new Error('Player history exceeds size limit');
    await files.upload(path, payload);
    // Keep the previous good slot until the FTP server returns the complete new copy.
    if (await files.read(path, maxBytes) !== payload) throw new Error('Incomplete FTP player history');
    generation = nextGeneration;
    nextSlot = 1 - nextSlot;
    dirty = false;
  }
  return { entries, deceased, pending, remember, applyDeaths, get checkedAt() { return checkedAt; },
    restore, persist, markChanged() { dirty = true; } };
}
