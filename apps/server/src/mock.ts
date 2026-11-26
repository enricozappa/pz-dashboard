import sessions from '../../../docs/fixtures/admin-session/sessions.json' with { type: 'json' };
import status from '../../../docs/fixtures/admin-session/status.json' with { type: 'json' };
import playerstats from '../../../docs/fixtures/admin-session/playerstats.json' with { type: 'json' };
import type { Sources } from './sources.ts';

const mockRestartMs = Date.now() - 7_440_000;

export function mockSource(): Sources {
  return {
    sessions, status: { ...status, timestamp: Date.now() }, playerstats,
    restartMs: mockRestartMs,
    gameVersion: '42.22.2',
    ini: 'Mods=DemoA;DemoB\nWorkshopItems=100',
    metadata: { active: { stats: { build: 'B42', exploredCells: 64, modified: '2023-11-14T18:30:00' } } }
  };
}
