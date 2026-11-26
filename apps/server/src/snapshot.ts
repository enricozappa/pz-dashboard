import { dashboardSchema, type Dashboard, type Observation, type Roster, type Stats } from '@pz/shared';
import { z } from 'zod';
import { configuredList, reportedWorld, sessionsSchema, statsSchema, statusSchema, type Sources } from './sources.ts';

function observed<T>(value: T | undefined, at: string, previous?: Observation<T>): Observation<T> {
  if (value !== undefined) return { state: 'fresh', at, value };
  if (previous && previous.state !== 'unavailable') return { ...previous, state: 'stale' };
  return { state: 'unavailable', at: null, value: null };
}

function identityKey(row: { username: string; name: string }) {
  return JSON.stringify([row.username, row.name]);
}

const playerRows = z.object({ response: z.object({ players: z.array(z.unknown()) }) });

function identityWords(value: string) {
  return value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
}

function privateNames(sources: Sources) {
  const names = new Set<string>();
  // Read aliases independently of stat validation so an invalid stat cannot disable redaction.
  for (const source of [sources.sessions, sources.playerstats]) {
    for (const row of playerRows.safeParse(source).data?.response.players ?? []) {
      if (!row || typeof row !== 'object') continue;
      for (const [field, value] of Object.entries(row)) {
        if (typeof value === 'string' && /^(username|steam(name|accountname|username|displayname))$/i.test(field.replaceAll('_', ''))) {
          const alias = identityWords(value);
          if (alias) names.add(alias);
        }
      }
    }
  }
  return names;
}

function publicLabel(text: string, accounts: Set<string>) {
  const label = text.normalize('NFKC').trim();
  if (!label || label.length > 100) return null;
  if (!/^[\p{L}\p{M}\p{N} ._()'’-]+$/u.test(label) || /\d{17}|\b(?:\d{1,3}\.){3}\d{1,3}\b/.test(label)) return null;
  const words = identityWords(label);
  if (!words || accounts.has(words)) return null;
  if (words.includes(' ')) {
    const phrase = ` ${words} `;
    for (const alias of accounts) {
      if (phrase.includes(` ${alias} `)) return null;
    }
  }
  return label;
}

export function createSnapshotStore(mode: Dashboard['mode']) {
  let snapshot: Dashboard | undefined;
  // Only keep stats keys for characters in the last confirmed roster.
  let previousStats = new Map<string, Observation<Stats>>();

  function update(sources: Sources, at = new Date().toISOString()) {
    const sessions = sessionsSchema.safeParse(sources.sessions).data?.response;
    const stats = statsSchema.safeParse(sources.playerstats).data?.response;
    let roster: Roster | undefined;
    if (sessions) {
      const accounts = privateNames(sources);
      const byIdentity = new Map<string, NonNullable<typeof stats>['players'][number] | null>();
      for (const row of stats?.players ?? []) {
        const key = identityKey(row);
        byIdentity.set(key, byIdentity.has(key) ? null : row);
      }
      const nextStats = new Map<string, Observation<Stats>>();
      const characters = [];
      for (const row of sessions.players) {
        const key = identityKey(row);
        const match = row.name.trim() ? byIdentity.get(key) : undefined;
        const value = match ? {
          zombieKills: match.zombieKills,
          hoursSurvived: match.hoursSurvived,
          skills: Object.entries(match.skills).flatMap(([key, skill]) => {
            const name = publicLabel(key, accounts);
            return name ? [{ name, level: skill.level, xp: skill.xp }] : [];
          })
        } : undefined;
        const observation = observed(value, at, stats ? undefined : previousStats.get(key));
        nextStats.set(key, observation);
        characters.push({ name: publicLabel(row.name, accounts) ?? 'Unknown character', x: row.x, y: row.y, z: row.z ?? null, stats: observation });
      }
      previousStats = nextStats;
      roster = { count: sessions.playerCount, characters };
    }
    const status = statusSchema.safeParse(sources.status).data;
    const server = observed<'online'>(status ? 'online' : undefined, at, snapshot?.server);
    const restart = sources.restartMs;
    const restartIso = restart === undefined ? undefined : new Date(restart).toISOString();
    const lastRestartAt = observed(restartIso, at, snapshot?.lastRestartAt);
    const previousBoot = restartIso === undefined || restartIso === snapshot?.lastRestartAt.value ? snapshot : undefined;
    const gameVersion = observed(sources.gameVersion, at, previousBoot?.gameVersion);
    const elapsed = status && restart !== undefined && status.timestamp >= restart && status.timestamp <= Date.parse(at)
      ? Math.floor((status.timestamp - restart) / 1000) : undefined;
    const uptimeSeconds = observed(elapsed, at, previousBoot?.uptimeSeconds);
    const players = observed(roster, at, snapshot?.players);
    if (players.state === 'stale') {
      players.value = { ...players.value, characters: players.value.characters.map(character => ({
        ...character, stats: observed(undefined, at, character.stats)
      })) };
    }
    const mods = observed(configuredList(sources.ini, 'Mods'), at, snapshot?.mods);
    const workshopIds = observed(configuredList(sources.ini, 'WorkshopItems'), at, snapshot?.workshopIds);
    const world = observed(reportedWorld(sources.metadata), at, snapshot?.world);
    const fresh = [server, players, mods, workshopIds, world, lastRestartAt, gameVersion, uptimeSeconds].some(section => section.state === 'fresh');
    const lastSyncedAt = fresh ? at : snapshot?.lastSyncedAt;
    if (lastSyncedAt) {
      snapshot = dashboardSchema.parse({
        mode, lastSyncedAt, server, players, mods, workshopIds, world,
        gameVersion, lastRestartAt, uptimeSeconds
      });
    }
    return snapshot;
  }
  return { read: () => snapshot, update };
}
