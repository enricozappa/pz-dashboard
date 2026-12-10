import { createHash } from 'node:crypto';
import { dashboardSchema, defaultMapTotalCells, type Dashboard, type Observation, type Roster, type Stats } from '@pz/shared';
import { z } from 'zod';
import { configuredList, reportedWorld, sessionsSchema, statsSchema, statusSchema, type Sources } from './sources.ts';
import { openPlayerHistory } from './player-history.ts';

function observed<T>(value: T | undefined, at: string, previous?: Observation<T>): Observation<T> {
  if (value !== undefined) return { state: 'fresh', at, value };
  if (previous && previous.state !== 'unavailable') return { ...previous, state: 'stale' };
  return { state: 'unavailable', at: null, value: null };
}

function identityKey(row: { username: string; name: string }) {
  return JSON.stringify([row.username, row.name]);
}

function digest(value: string) {
  return createHash('sha256').update(value).digest('hex');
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

// Later observations can reveal that a previously public label is a private alias.
function redactCharacter<T extends Roster['characters'][number]>(character: T, accounts: Set<string>): T {
  const name = publicLabel(character.name, accounts) ?? 'Unknown character';
  const stats = character.stats;
  if (stats.value) {
    const skills = stats.value.skills.filter(skill => publicLabel(skill.name, accounts));
    if (skills.length !== stats.value.skills.length) {
      return { ...character, name, stats: { ...stats, value: { ...stats.value, skills } } };
    }
  }
  return name === character.name ? character : { ...character, name };
}

export function createSnapshotStore(mode: Dashboard['mode'], history = openPlayerHistory(), mapTotalCells = defaultMapTotalCells) {
  let snapshot: Dashboard | undefined;
  let connected = new Set<string>();

  function observePlayers(sources: Sources, at = new Date().toISOString()) {
    const sessions = sessionsSchema.safeParse(sources.sessions).data?.response;
    const stats = statsSchema.safeParse(sources.playerstats).data?.response;
    let roster: Roster | undefined;
    let historyChanged = false;
    const accounts = privateNames(sources);
    for (const entry of history.entries.values()) {
      const redacted = redactCharacter(entry.player, accounts);
      if (redacted !== entry.player) {
        entry.player = redacted;
        historyChanged = true;
      }
    }
    if (sessions) {
      const byIdentity = new Map<string, NonNullable<typeof stats>['players'][number] | null>();
      for (const row of stats?.players ?? []) {
        const key = identityKey(row);
        byIdentity.set(key, byIdentity.has(key) ? null : row);
      }
      connected = new Set();
      const characters = [];
      for (const row of sessions.players) {
        const key = identityKey(row);
        const accountKey = digest(row.username);
        const characterKey = digest(key);
        const previous = history.entries.get(accountKey);
        const previousStats = previous?.characterKey === characterKey ? previous.player.stats : undefined;
        connected.add(accountKey);
        const match = row.name.trim() ? byIdentity.get(key) : undefined;
        const value = match ? {
          zombieKills: match.zombieKills,
          hoursSurvived: match.hoursSurvived,
          skills: Object.entries(match.skills).flatMap(([key, skill]) => {
            const name = publicLabel(key, accounts);
            return name ? [{ name, level: skill.level, xp: skill.xp }] : [];
          })
        } : undefined;
        const character = { name: publicLabel(row.name, accounts) ?? 'Unknown character', x: row.x, y: row.y,
          z: row.z ?? null, stats: observed<Stats>(value, at, stats ? undefined : previousStats) };
        characters.push(character);
        history.entries.set(accountKey, { characterKey, player: { ...character, lastSeenAt: at,
          stats: observed<Stats>(value, at, previousStats) } });
        historyChanged = true;
      }
      roster = { count: sessions.playerCount, characters };
    }
    if (historyChanged) history.markChanged();
    return { at, accounts, roster };
  }

  function publish(sources: Sources, { at, accounts, roster }: ReturnType<typeof observePlayers>) {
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
      players.value = { ...players.value, characters: players.value.characters.map(character => redactCharacter({
        ...character, stats: observed(undefined, at, character.stats)
      }, accounts)) };
    }
    const mods = observed(configuredList(sources.ini, 'Mods'), at, snapshot?.mods);
    const workshopIds = observed(configuredList(sources.ini, 'WorkshopItems'), at, snapshot?.workshopIds);
    const world = observed(reportedWorld(sources.metadata), at, snapshot?.world);
    const fresh = [server, players, mods, workshopIds, world, lastRestartAt, gameVersion, uptimeSeconds].some(section => section.state === 'fresh');
    const lastSeenPlayers = Array.from(history.entries)
      .filter(([key]) => !connected.has(key))
      .map(([, { player }]) => ({ ...player, stats: observed<Stats>(undefined, at, player.stats) }))
      .sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt));
    const lastSyncedAt = fresh ? at : snapshot?.lastSyncedAt ?? lastSeenPlayers[0]?.lastSeenAt;
    if (lastSyncedAt) {
      snapshot = dashboardSchema.parse({
        mode, mapTotalCells, lastSyncedAt, server, players, lastSeenPlayers, mods, workshopIds, world,
        gameVersion, lastRestartAt, uptimeSeconds
      });
    }
    return snapshot;
  }
  function update(sources: Sources, at?: string) {
    return publish(sources, observePlayers(sources, at));
  }
  return { read: () => snapshot, update, observePlayers, publish, history };
}
