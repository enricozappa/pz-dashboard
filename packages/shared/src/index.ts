import { z } from 'zod';

export const browserRefreshHeader = 'X-Dashboard-Refresh-Seconds';
export const backendRefreshHeader = 'X-Backend-Refresh-Seconds';
export const defaultMapTotalCells = 4065;
export const defaultBrowserRefreshSeconds = 5;
// Both Node and browser timers accept at most a signed 32-bit delay in milliseconds.
export const refreshSecondsSchema = z.coerce.number().int().positive().max(Math.floor(2_147_483_647 / 1000));

export const refreshScheduleSchema = z.object({
  remainingMs: z.int().nonnegative(),
  syncing: z.boolean()
});
export type RefreshSchedule = z.infer<typeof refreshScheduleSchema>;

export function formatCountdown(milliseconds: number) {
  const seconds = Math.max(0, Math.ceil(milliseconds / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

// All public observations distinguish a verified empty value from a failed read.
function observation<T extends z.ZodType>(value: T) {
  return z.union([
    z.object({ state: z.enum(['fresh', 'stale']), at: z.iso.datetime(), value }),
    z.object({ state: z.literal('unavailable'), at: z.null(), value: z.null() })
  ]);
}

export type Observation<T> =
  | { state: 'fresh' | 'stale'; at: string; value: T }
  | { state: 'unavailable'; at: null; value: null };

const count = z.int().nonnegative();
const statsSchema = z.object({
  zombieKills: count,
  hoursSurvived: z.number().nonnegative(),
  skills: z.array(z.object({ name: z.string(), level: count, xp: z.number() }))
});
export type Stats = z.infer<typeof statsSchema>;

const characterSchema = z.object({
  name: z.string().min(1),
  x: z.int(),
  y: z.int(),
  z: z.int().nullable(),
  stats: observation(statsSchema)
});
export const lastSeenPlayerSchema = characterSchema.extend({ lastSeenAt: z.iso.datetime() });
export type LastSeenPlayer = z.infer<typeof lastSeenPlayerSchema>;

export const deceasedCharacterSchema = z.object({
  name: z.string().min(1).max(100),
  zombieKills: count.nullable(),
  diedAt: z.iso.datetime()
});
export type DeceasedCharacter = z.infer<typeof deceasedCharacterSchema>;

const rosterSchema = z.object({ count, characters: z.array(characterSchema) });
export type Roster = z.infer<typeof rosterSchema>;

const worldSchema = z.object({
  exploredCells: count.nullable(),
  build: z.string().nullable(),
  sourceDate: z.string().nullable()
});
export type World = z.infer<typeof worldSchema>;

export const dashboardSchema = z.object({
  mapTotalCells: z.int().positive().default(defaultMapTotalCells),
  mode: z.enum(['mock', 'live']),
  lastSyncedAt: z.iso.datetime(),
  server: observation(z.literal('online')),
  gameVersion: observation(z.string().regex(/^\d{1,3}\.\d{1,3}\.\d{1,3}$/)),
  lastRestartAt: observation(z.iso.datetime()),
  uptimeSeconds: observation(count),
  players: observation(rosterSchema),
  lastSeenPlayers: z.array(lastSeenPlayerSchema).default([]),
  deceasedCharacters: observation(z.array(deceasedCharacterSchema)).default({ state: 'unavailable', at: null, value: null }),
  mods: observation(z.array(z.string())),
  workshopIds: observation(z.array(z.string())),
  world: observation(worldSchema)
});
export type Dashboard = z.infer<typeof dashboardSchema>;
