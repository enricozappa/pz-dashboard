# Project Zomboid server dashboard

[Live dashboard](https://pz-dashboard.onrender.com)

This project is a public, read-only dashboard for a Project Zomboid Build 42 server. It shows connected characters, coordinates and zombie kills.

**Server & world** shows **Game build** from world metadata and **Game version** when verified. The panel also shows the world source date, when the server became ready, and uptime at the last successful status observation. Mod IDs and Workshop IDs are listed separately.

**Map explored (est.)** shows the share of the map explored as of the **World source date**. For example, 898 explored cells out of the default 4,065 display as **22.1%**. To use a different reference total, set `MAP_TOTAL_CELLS` in the root `.env` and restart the backend.

As you scroll the roster, the green **Online players** or red **Previously seen** heading stays visible for its group. Previously seen players appear most recently seen first, with their latest stats. Expand **Relevant skills** to see skill names and levels. The map shows their last known positions. Returning players move back to the connected list. Idle syncs also record sightings while all dashboard tabs are hidden or closed. A player who joins and leaves between syncs can go unobserved.

**Leaderboard (Top 10)** shows up to ten characters with the most recorded zombie kills across all lives. A crown marks first place and a black headstone with a white cross marks a confirmed death. The limit applies only to the leaderboard. The roster, map and saved history keep their full lists. Ties sort by name and missing counts come last. A character can earn more kills between the last observation and death.

## Run locally

Use Node.js 24.x. From the repository root, install the workspace dependencies and start a preview at [localhost:3000](http://localhost:3000).

```sh
npm ci --include=dev
npm run build
npm start
```

The default preview needs no credentials. It uses 12 connected, 8 previously seen and one deceased synthetic character. For development, run `npm run dev:server` and `npm run dev:client` in separate terminals, then open the URL printed by Vite. Its `/api` proxy expects the backend on port 3000.

## World map

The map uses the game's road, water and building colors over its woodland background. The legend beneath the map shows offline and online dots under **Player**, with **Buildings** on a separate row.

**World map** opens by default and shows the latest observed character positions on an isometric ground map of Knox Country. Select its heading to collapse or reopen it. Connected players have green markers. Red markers show last-known positions. Click or tap a red marker to see the player’s name and last-seen time. When markers overlap, the map lists their names and X/Y coordinates below it. Use **Center on** to follow a character, or choose **Whole map** to see the 12 cities and towns marked at their in-game positions.

Drag with the mouse or one finger to pan. Zoom with the mouse wheel, a two-finger pinch, or the **+** and **−** buttons. On mobile, the taller map sits directly below **Players**, followed by **Server & world**, **Leaderboard (Top 10)** and **Mod configuration**. Larger player markers are easier to tap. Zoom in to reveal town names where the labels are crowded.

The same Node process serves the dashboard, API, and bundled map in mock and live mode. Player markers update with each roster snapshot. If the game's terrain or town annotations change, regenerate the map asset and rebuild. [Map update instructions](docs/isometric-map.md#update-the-base-map)

## Live refresh

- **Backend sync** runs every N seconds with the example configuration while at least one dashboard tab is visible. All viewers share that sync, and a running sync finishes before another can start.
- The dashboard displays the configured backend interval. With `BACKEND_REFRESH_SECONDS=10`, it reads “Dashboard data are synced every 10 seconds.” With `300`, it reads “Dashboard data are synced every 5 minutes.” The text stays fixed during syncs, and visible tabs read the updated cache when each sync finishes.
- **Browser refresh** reads the cached snapshot every N seconds with the example configuration while the tab is visible. Opening or reloading a tab also reads the cache and preserves the regular backend schedule.
- **Idle refresh** syncs every N minutes while all tabs are hidden or closed. The first visible tab cancels the idle timer and reads the latest snapshot. When the last visible tab leaves, a full idle interval starts again.
- **On every live dashboard startup**, the backend starts an FTP sync as soon as it binds its port, even with no tabs open. The first snapshot is available as soon as that sync returns usable data. If it fails, the next watched or idle sync tries again.
- **After a game server restart**, the dashboard resumes player and status updates once the mod reports a new startup and its request queue is empty, even if a response from the previous startup was lost.

Set the intervals in whole seconds in the root `.env`. With no overrides, the mock preview syncs every 10 seconds and the browser reads the cache every 5 seconds. Live mode falls back to 60 and 30 seconds, respectively. The idle interval defaults to 300 seconds in both modes. Restart the backend to apply changes. The same client build picks up the browser setting from its next snapshot response.

```dotenv
BROWSER_REFRESH_SECONDS=5
BACKEND_REFRESH_SECONDS=10
IDLE_REFRESH_SECONDS=300
```

We recommend keeping the browser interval shorter than the backend interval. If a tab misses a sync-completion notification, its next poll picks up the updated snapshot sooner. These polls read the backend cache and add no FTP traffic.

### Backend logs

The backend prints one UTC-timestamped message each time the idle timer starts or stops. The idle countdown stays hidden.

| When | Message | Terminal color |
| --- | --- | --- |
| The backend starts with no viewers, or the last visible tab disconnects | `No dashboard viewers. Idle refresh timer started.` | Yellow |
| The first visible tab connects | `Dashboard viewer connected. Idle refresh timer stopped.` | Green |
| The backend shuts down with the idle timer active | `Backend shutting down. Idle refresh timer stopped.` | Default |

All backend errors appear in red, including configuration, startup, FTP and refresh failures. A skipped sync because the previous one is still running is a warning in the default color. Redirected logs use plain text by default.

`FTP batch skipped. Previous responses are still unresolved.` means the backend is waiting for replies to an earlier batch. After a confirmed game server restart, look for `Game server restarted. Resuming FTP batches.` once the queue is empty. The same line reports how many requests were still pending.

## Run against a game server

- Run one persistent Node.js process with npm and outbound access to the game host’s FTP or explicit FTPS service. Express serves both the React page and the API.
- Enable the [zomboid-json-api mod](https://github.com/RoboJanus/zomboid-json-api) on the game server. The dashboard must be the only process submitting requests to the mod’s queue.
- On Build 42.23.0, give the FTP account permission to read the ready marker, read and write the queue, and read and remove its own responses in `mod_storage/jsonapi/`. Leave old JSON API files and dashboard history in `Lua/`.
- Allow read-only access to `Logs/`, its dated archive directories and `*_PerkLog.txt` files. The backend interprets their timestamps in the game host’s Central European time zone.
- Serve the public dashboard over HTTPS. Configure your reverse proxy to stream server-sent events on `/api/v1/dashboard/watch` and forward client disconnects.

Create a private `.env` in the repository root from [.env.example](.env.example). Fill in `FTPS_HOST`, `FTPS_PORT`, `FTPS_USER`, and `FTPS_PASSWORD`. Set the connection type with `FTPS_TLS_MODE` in that same file.

- `FTPS_TLS_MODE=explicit` uses encrypted FTPS with certificate verification. Use this when your game host supports it.
- `FTPS_TLS_MODE=none` uses plain FTP. G-Portal confirmed this is the only option for this project’s game server. Credentials and game data travel unencrypted between the backend and the game host.

Keep the workspaces and fixture files on the host. After installing dependencies and building as above, start the backend from the repository root. Restart it after changing `.env`.

```sh
npm start -- --live
```

- **Port** defaults to `3000`. Set `PORT` to override it.
- **Health check** uses `GET /api/v1/health` for the dashboard process. Read `GET /api/v1/dashboard` for game observations. It returns HTTP 503 until the first usable snapshot. The Node console reports sync results and FTP errors.

### Keeping player history

Live mode keeps one current sighting per account and separate scores for confirmed deaths on the Project Zomboid server. The dashboard uses its existing FTP connection to alternate between `Lua/pz-dashboard-last-seen-a.json` and `Lua/pz-dashboard-last-seen-b.json`. It reads each upload back before switching copies. On startup it loads the newest valid copy, so history survives Render restarts and redeploys without a persistent disk. Mock mode keeps history in memory.

The backend matches death events privately to observed lives, including characters who reuse a name. A disconnect or a name change alone never confirms death. The dashboard can miss deaths during extended downtime or when a life falls entirely between syncs. [Death tracking and the recovered record](PROJECT_SPEC.md#death-records)

Give the dashboard FTP account permission to list `Lua/` and read and write both files. Include both in your game-server backups before a wipe or reinstall. If you have history from the earlier local-file version, stop the dashboard and copy `last-seen.json` to the A path before the first live run, provided both remote paths are unused.

## Development

The React/Vite client uses TypeScript, Tailwind CSS and TanStack Query. The Express backend uses `basic-ftp`, and both workspaces use shared Zod contracts. Run `npm run typecheck`, `npm run lint`, `npm test` and `npm run build` from the root. Tests use fixtures and local services.

For the refresh protocol, source fields and dated live observations, see the [project specification](PROJECT_SPEC.md) and [PoC results](docs/poc-results.md).
