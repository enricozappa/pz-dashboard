import sessions from '../../../docs/fixtures/admin-session/sessions.json' with { type: 'json' };
import status from '../../../docs/fixtures/admin-session/status.json' with { type: 'json' };
import playerstats from '../../../docs/fixtures/admin-session/playerstats.json' with { type: 'json' };
import type { Sources } from './sources.ts';

const mockRestartMs = Date.now() - 7_440_000;
const survivor = { username: 'mock-account-two', name: 'Morgan Reed' };
const survivorStats = {
  ...survivor, zombieKills: 128, hoursSurvived: 96.5,
  skills: {
    Fitness: { level: 5, xp: 1850 }, Strength: { level: 5, xp: 2100 },
    Sprinting: { level: 2, xp: 230 }, Lightfooted: { level: 1, xp: 85 },
    Nimble: { level: 2, xp: 175 }, Sneaking: { level: 3, xp: 420 },
    Axe: { level: 3, xp: 480 }, Spear: { level: 1, xp: 90 },
    Aiming: { level: 1, xp: 80 }, Reloading: { level: 0, xp: 24 },
    Carpentry: { level: 4, xp: 890 }, Cooking: { level: 3, xp: 510 },
    Maintenance: { level: 2, xp: 225 }, Mechanics: { level: 2, xp: 195 },
    Tailoring: { level: 1, xp: 120 }, FirstAid: { level: 0, xp: 42.5 },
    Fishing: { level: 3, xp: 465 }, Trapping: { level: 1, xp: 105 }
  }
};

export function mockSource(): Sources {
  // Synthetic positions near Oak St let the preview exercise the actual base map.
  const players = [...sessions.response.players.map(player => ({ ...player, x: 10961, y: 6684 })),
    { ...survivor, x: 10961, y: 6712 }];
  return {
    sessions: { ...sessions, response: { playerCount: players.length, players } },
    status: { ...status, timestamp: Date.now(), response: { ...status.response, playerCount: players.length } },
    playerstats: { ...playerstats, response: { players: [...playerstats.response.players, survivorStats] } },
    restartMs: mockRestartMs,
    gameVersion: '42.22.2',
    ini: 'Mods=DemoA;DemoB\nWorkshopItems=100',
    metadata: { active: { stats: { build: 'B42', exploredCells: 64, modified: '2023-11-14T18:30:00' } } }
  };
}
