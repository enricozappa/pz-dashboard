import { z } from 'zod';
import type { World } from '@pz/shared';
import { iniList } from './config/ini.ts';
import type { Death } from './deaths.ts';

export interface Sources {
  deaths?: Death[];
  sessions?: unknown;
  status?: unknown;
  playerstats?: unknown;
  ini?: string;
  metadata?: unknown;
  restartMs?: number;
  gameVersion?: string;
}

export const readyMarkerSchema = z.object({
  status: z.literal('ready'),
  timestamp: z.int().min(1_000_000_000_000).refine(ms => ms <= Date.now())
});

export function startupVersion(log: string) {
  // Match the game's startup message, ignoring versions in chat, mod and Workshop output.
  return /^(?:\[[^\]\r\n]+\]\s*)?LOG\s*:\s*General[ \t]+f:0\b[^>\r\n]*>[ \t]*version=(\d{1,3}\.\d{1,3}\.\d{1,3})(?=[ \t,\r\n]|$)/m.exec(log)?.[1];
}

function envelope<T extends z.ZodType>(response: T) {
  return z.object({ timestamp: z.int(), status: z.literal('success'), response });
}

const count = z.int().nonnegative();
const identity = z.object({ username: z.string().min(1), name: z.string().nullish().transform(name => name ?? '') });
export const sessionsSchema = envelope(z.object({
  playerCount: count,
  players: z.array(identity.extend({ x: z.int(), y: z.int(), z: z.int().nullish() }))
}).refine(data => data.playerCount === data.players.length &&
  new Set(data.players.map(row => row.username)).size === data.playerCount));

export const statusSchema = envelope(z.object({ playerCount: count, serverName: z.string() }));

export const statsSchema = envelope(z.object({
  players: z.array(identity.extend({
    zombieKills: count,
    hoursSurvived: z.number().nonnegative(),
    skills: z.record(z.string(), z.object({ level: count, xp: z.number() }))
  }))
}));

export function configuredList(input: string | undefined, key: 'Mods' | 'WorkshopItems') {
  if (input === undefined) return undefined;
  const item = key === 'WorkshopItems'
    ? z.string().regex(/^\d{1,20}$/)
    : z.string().transform(id => id.replace(/^[\\/]/, '')).pipe(
        z.string().regex(/^[\p{L}\p{N} !._+()\[\]'’-]{1,120}$/u)
      );
  try {
    return z.array(item).safeParse(iniList(input, key)).data;
  } catch {
    return undefined;
  }
}

const metadataSchema = z.object({ active: z.object({ stats: z.object({
  exploredCells: z.unknown().optional(), build: z.unknown().optional(), modified: z.unknown().optional()
}) }) });

export function reportedWorld(input: unknown): World | undefined {
  const data = metadataSchema.safeParse(input).data?.active.stats;
  if (!data) return undefined;
  const exploredCells = count.safeParse(data.exploredCells).data ?? null;
  const build = z.string().regex(/^B\d{1,3}$/).safeParse(data.build).data ?? null;
  // Keep the upstream wall-clock timestamp, including its original precision.
  const sourceDate = z.iso.datetime({ local: true, offset: true }).safeParse(data.modified).data ?? null;
  if (exploredCells === null && build === null) return undefined;
  return { exploredCells, build, sourceDate };
}
