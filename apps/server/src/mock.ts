import sessions from '../../../docs/fixtures/admin-session/sessions.json' with { type: 'json' };
import status from '../../../docs/fixtures/admin-session/status.json' with { type: 'json' };
import playerstats from '../../../docs/fixtures/admin-session/playerstats.json' with { type: 'json' };
import { digest } from './deaths.ts';
import type { Sources } from './sources.ts';

const mockRestartMs = Date.now() - 7_440_000;
const mockMods = [
  { modId: 'jsonapi', workshopId: '3727256572' },
  { modId: 'MapLegendUI', workshopId: '2710167561' },
  { modId: 'RealisticDash', workshopId: '3635591071' },
  { modId: 'errorMagnifier', workshopId: '2896041179' },
  { modId: 'ChuckleberryFinnAlertSystem', workshopId: '3077900375' },
  { modId: 'SkillRecoveryJournal', workshopId: '2503622437' }
];

const morganSkills = {
    Fitness: { level: 5, xp: 1850 }, Strength: { level: 5, xp: 2100 },
    Sprinting: { level: 2, xp: 230 }, Lightfooted: { level: 1, xp: 85 },
    Nimble: { level: 2, xp: 175 }, Sneaking: { level: 3, xp: 420 },
    Axe: { level: 3, xp: 480 }, Spear: { level: 1, xp: 90 },
    Aiming: { level: 1, xp: 80 }, Reloading: { level: 0, xp: 24 },
    Carpentry: { level: 4, xp: 890 }, Cooking: { level: 3, xp: 510 },
    Maintenance: { level: 2, xp: 225 }, Mechanics: { level: 2, xp: 195 },
    Tailoring: { level: 1, xp: 120 }, FirstAid: { level: 0, xp: 42.5 },
    Fishing: { level: 3, xp: 465 }, Trapping: { level: 1, xp: 105 }
};

function skill(level: number, xp: number) {
  return { level, xp };
}

// Fixed squares on mapped roads and building footprints keep survivors in place across refreshes.
const survivors = [
  // West Point
  { name: 'Morgan Reed', x: 10961, y: 6684, zombieKills: 128, hoursSurvived: 96.5, skills: morganSkills },
  { name: "Dot 'Duct Tape' Dwyer", x: 11661, y: 6876, zombieKills: 67, hoursSurvived: 154.2,
    skills: { Maintenance: skill(4, 880), Tailoring: skill(3, 510), SmallBlunt: skill(2, 185) } },
  // Louisville
  { name: 'Nina Alvarez', x: 13090, y: 2183, zombieKills: 32, hoursSurvived: 78.4,
    skills: { Doctor: skill(4, 930), Sprinting: skill(2, 190) } },
  { name: 'Leon Price', x: 13906, y: 3191, zombieKills: 416, hoursSurvived: 283.7,
    skills: { Axe: skill(5, 2100), Woodwork: skill(3, 520), Maintenance: skill(3, 460) } },
  { name: "Ruth 'Night Shift' Bell", x: 12298, y: 1298, zombieKills: 154, hoursSurvived: 201.3,
    skills: { Sneak: skill(4, 960), Lightfoot: skill(3, 490), SmallBlade: skill(2, 210) } },
  // Riverside
  { name: 'Calvin Brooks', x: 6531, y: 5342, zombieKills: 18, hoursSurvived: 115.6,
    skills: { Fishing: skill(4, 910), Cooking: skill(2, 200) } },
  { name: 'June Park', x: 5765, y: 5475, zombieKills: 5, hoursSurvived: 19.8,
    skills: { Mechanics: skill(3, 475), Electricity: skill(1, 84) } },
  // Muldraugh
  { name: 'Wade Pritchard', x: 10762, y: 9905, zombieKills: 213, hoursSurvived: 247.1,
    skills: { Woodwork: skill(5, 2250), Blunt: skill(3, 530), Maintenance: skill(2, 220) } },
  { name: "Artie 'Half-Tank' Wells", x: 11093, y: 9236, zombieKills: 79, hoursSurvived: 133.5,
    skills: { Mechanics: skill(5, 2170), MetalWelding: skill(3, 490) } },
  // Brandenburg and Ekron
  { name: 'Mae Sutton', x: 2048, y: 6112, zombieKills: 44, hoursSurvived: 302.8,
    skills: { Farming: skill(5, 2300), Cooking: skill(4, 940), Trapping: skill(2, 190) } },
  { name: 'Isaac Cole', x: 2704, y: 6067, zombieKills: 2, hoursSurvived: 9.3,
    skills: { Sprinting: skill(1, 85), SmallBlunt: skill(0, 18) } },
  { name: 'Benji Pike', x: 636, y: 9738, zombieKills: 23, hoursSurvived: 64.9,
    skills: { Husbandry: skill(3, 510), Woodwork: skill(2, 195) } },
  // Irvington
  { name: 'Sadie Whitlock', x: 2418, y: 14182, zombieKills: 308, hoursSurvived: 390.4,
    skills: { Aiming: skill(5, 2150), Reloading: skill(4, 930), Trapping: skill(3, 490) } },
  { name: "Earl 'Biscuits' Boone", x: 2884, y: 14414, zombieKills: 51, hoursSurvived: 169.2,
    skills: { Cooking: skill(5, 2210), SmallBlade: skill(2, 197) } },
  // March Ridge and Fallas Lake
  { name: 'Teresa Moss', x: 10140, y: 12808, zombieKills: 93, hoursSurvived: 186.7,
    skills: { Tailoring: skill(4, 915), Sneak: skill(3, 480) } },
  { name: 'Evelyn Tran', x: 7252, y: 8285, zombieKills: 16, hoursSurvived: 142.1,
    skills: { Fishing: skill(4, 895), PlantScavenging: skill(3, 470) } },
  // Rosewood
  { name: 'Curtis Shaw', x: 8155, y: 11680, zombieKills: 562, hoursSurvived: 428.6,
    skills: { Axe: skill(6, 3900), Sprinting: skill(3, 495), Maintenance: skill(4, 920) } },
  { name: 'Molly Finch', x: 7898, y: 11404, zombieKills: 0, hoursSurvived: 4.2,
    skills: { Doctor: skill(2, 175), Sneak: skill(0, 12.5) } },
  // Valley Station and Echo Creek
  { name: 'Dale Rourke', x: 13404, y: 5339, zombieKills: 105, hoursSurvived: 198.8,
    skills: { Electricity: skill(4, 905), Mechanics: skill(3, 515) } },
  { name: "Hattie 'Possum' Green", x: 3528, y: 10986, zombieKills: 11, hoursSurvived: 265.4,
    skills: { PlantScavenging: skill(5, 2180), Trapping: skill(4, 935), Sneak: skill(3, 525) } }
].map((survivor, index) => ({ ...survivor, username: `mock-account-${index + 1}` }));

const connectedSurvivors = survivors.slice(0, 12);

export function mockSource(roster = connectedSurvivors): Sources {
  const players = roster.map(({ username, name, x, y }) => ({ username, name, x, y }));
  const stats = roster.map(({ username, name, zombieKills, hoursSurvived, skills }) =>
    ({ username, name, zombieKills, hoursSurvived, skills }));
  return {
    deaths: [],
    sessions: { ...sessions, response: { playerCount: players.length, players } },
    status: { ...status, timestamp: Date.now(), response: { ...status.response, playerCount: players.length } },
    playerstats: { ...playerstats, response: { players: stats } },
    restartMs: mockRestartMs,
    gameVersion: '42.22.2',
    ini: [
      'Mods=' + mockMods.map(mod => mod.modId).join(';'),
      'WorkshopItems=' + mockMods.map(mod => mod.workshopId).join(';')
    ].join('\n'),
    metadata: { active: { stats: { build: 'B42', exploredCells: 64, modified: '2023-11-14T18:30:00' } } }
  };
}

const fallen = { ...survivors[0], name: 'Iris Walker', zombieKills: 614, hoursSurvived: 476.8 };

export function mockDeath() {
  return { accountKey: digest(fallen.username), diedAt: new Date(Date.now() - 1_800_000).toISOString(), hours: 477 };
}

export function previousMockObservation() {
  const source = mockSource([...survivors.slice(12), fallen]);
  return { sessions: source.sessions, playerstats: source.playerstats };
}
