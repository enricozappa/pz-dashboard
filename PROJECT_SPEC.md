# Project Zomboid Server Dashboard — Project Specification

## 1. Goal

Build a small, public, read-only dashboard for a Project Zomboid Build 42 server hosted on G-Portal. This is a personal project and a full-stack portfolio piece, not a large monitoring platform.

The README links to the public live dashboard. The local preview uses synthetic players.

Keep the code understandable, typed, secure within the hosting constraints, and easy to maintain. Prefer working features and small, useful tests over speculative abstractions. Use English for the interface, code and documentation.

## 2. MVP

The responsive dashboard shows the following observations.

- Server status. **Server & world** labels the build from world metadata **Game build** and the verified version **Game version**.
- Number and character names of all currently connected players on the cooperative PvE server.
- The player list opens expanded. Long rosters scroll within the panel, and selecting its heading collapses the list while keeping the observed count visible. The active group heading stays visible while scrolling. **Online players** uses a green background and **Previously seen** uses a red background.
- Show previously seen players below the connected roster, most recently seen first. Keep their latest confirmed coordinates, public name, gameplay stats and sighting time. A successful sessions observation updates returning players. A failed or skipped read preserves membership and timestamps. Only the sessions roster contributes to the connected count.
- The map shows player positions. Compact roster entries omit coordinates.
- An interactive isometric ground map of Knox Country with player markers at the centers of their reported X/Y squares and labels for 12 cities and towns.
- Zombie kills and **Days survived** for connected characters. The API preserves the mod’s fractional `hoursSurvived`. The dashboard rounds down to whole hours, displays completed 24-hour days and appends the remaining hours only when at least one remains. For example, 96.9 hours appears as “4 days” and 97 hours as “4 days and 1 hour.” Zombie kills and day counts use plain digits through `99999` and commas from `100,000` upward.
- **Leaderboard (Top 10)** sits to the left of **Mod configuration** on wider screens. The table grows with its rows up to the same height limit as the player list. Beyond that limit, rows scroll beneath the fixed **Player** and **Zombie kills** headings. A crown marks the first player with a recorded score. Rank connected, previously seen and deceased characters together by descending last recorded kills and then by public name. Place unavailable counts last. Show only the first ten rows after sorting, including when scores tie at the cutoff. Keep the roster, map, API snapshot and saved history uncapped. Mark each confirmed death with a small black SVG headstone with a white cross, an accessible label and a death time on hover. A deceased character can hold first place. Keep archived lives out of both roster groups, the map and its selectors.
- Character skills. The API keeps all validated skills with public names. Each character’s gray **Relevant skills** disclosure counts and shows skills with positive XP, sorted by descending level and then descending XP. Filtering and sorting use the original XP values. Each row displays the skill name and level. Long tables scroll, and a character with stats but no positive-XP skills shows “No skills with XP.”
- Configured mods and Workshop IDs.
- Estimated map exploration as a percentage of the configured map size, with the source date if known.
- Last game-server restart and uptime, if verified.
- Last successful synchronization and clear loading, empty, stale and unavailable states.

The client maps skill IDs to their Build 42 English names when rendering a row. For example, `PlantScavenging` displays as **Foraging** and `Sprinting` as **Running**. The public snapshot retains the original skill IDs, and the client displays the supplied name for an unknown or modded skill. See the [game’s skill-book definitions](https://github.com/Project-Zomboid-Community-Modding/ProjectZomboid-Vanilla-Lua/blob/main/server/XpSystem/XPSystem_SkillBook.lua) and [English game strings](https://raw.githubusercontent.com/escapepz/pz_translation_json_schema/main/media/lua/shared/Translate/EN/IG_UI.json).

Missing or unverified information must not block the rest of the dashboard. Show it as unavailable. Zero connected players is a valid result, not an error. Never show disconnected players as currently online; if a refresh fails, label the retained list as last observed connected players.

Show a single warning with the last successful sync time when the dashboard displays cached observations after a failed or skipped refresh. If only some data is stale, or some observations predate that sync, group the affected data by its actual retrieval time in the same warning.

Authentication, a database, time-series statistics and administrative features are outside the scope of this release.

## 3. Stack and repository

Use the existing npm workspaces monorepo:

```text
apps/client/      React, TypeScript, Vite, Tailwind CSS, TanStack Query
apps/server/      Node.js, Express, TypeScript, basic-ftp
packages/shared/  Shared public Zod schemas and inferred TypeScript types
scripts/poc/      Existing integration probes
docs/            Existing PoC results and useful notes
```

Use Node.js 24.x and the root npm lockfile. Use strict TypeScript, ESLint (including React Hooks rules), Vitest and tsx. Keep Helmet and express-rate-limit for the public backend. No Prettier. No new infrastructure, frameworks, scheduling or caching libraries. Do not create empty directories or elaborate provider hierarchies just to follow a pattern. Small functions and ordinary modules are sufficient.

Run `npm ci --include=dev`, `npm run build` and `npm start` from the repository root for a local preview with 12 connected and 8 previously seen synthetic survivors plus one deceased character on the leaderboard. For hot reload, run `npm run dev:server` and `npm run dev:client` in separate terminals. The Vite development proxy forwards `/api` to port 3000.

### World map

Use the installed game's paper-map palette for roads, water, railways and building types. Show a compact, always-visible legend beneath the map. Under **Player**, show a red dot for **Offline (last seen)** and a green dot for **Online**. Start **Buildings** on a separate row and let its labeled squares wrap on narrow screens. At wide zoom draw the pre-rendered terrain as one image. At close zoom draw visible vector cells over the woodland image. Register both images in absolute game squares and render player markers and town labels separately at every zoom. Keep camera bounds based on the registered vector cells.

One Express process serves the built client, API and map in both mock (`npm start`) and live (`npm start -- --live`) mode. Each build packages `apps/client/knox-country.json`, generated offline from the game files. **World map** starts expanded with **Whole map** selected when the dashboard first displays a snapshot and fetches the map asset from Express. Users can collapse or reopen it with its heading. The browser updates markers from the cached roster and saved sightings. Red markers show last-seen positions, including when the roster is empty or unavailable. Connected players have green markers and retained roster positions keep their stale styling. The mock survivors occupy fixed road and building squares across all 12 towns.

In the single-column layout, show **Players**, **World map**, **Server & world**, **Leaderboard (Top 10)**, then **Mod configuration**. Give the map a taller viewport and keep player dots at least 18 CSS pixels across as the user zooms. On wider screens, the map spans both columns beneath **Players** and **Server & world**.

Clicking or tapping a marker shows the character's public name and, for saved sightings, the last-seen time. Both groups are available in **Center on**. If the pointer hits multiple markers, their names and X/Y coordinates appear below the map. Keyboard users can focus a visible marker and press Enter or Space to identify the character.

Drag with the mouse or one finger to pan. Using the mouse wheel or a two-finger pinch keeps the point under the cursor or between the fingers fixed while zooming. These gestures switch to **Free view**, which stays in place as the roster updates. Use **Center on** to follow a character again or select **Whole map**. The zoom buttons work in every view. At either zoom limit, further wheel input in the same direction scrolls the page.

The offline converter includes the installed game's 12 city and town annotations in the map asset. The client projects their absolute X/Y coordinates with the terrain and draws the labels beneath the player markers. On crowded views it keeps the location dots and shows as many names as fit without overlap.

When a game update or map mod changes the terrain or town annotations, refresh the source files, verify their coordinate alignment and rebuild the client. [Map update instructions](docs/isometric-map.md#update-the-base-map)

## 4. How it works

```mermaid
flowchart LR
    G[G-Portal / JSON API mod] <-->|FTP| S[Node refresh function]
    L[Live backend starts listening] --> S
    V{Any visible watch connections?} -->|Yes| T[Next regular backend tick]
    V -->|No| I[Each full idle interval]
    T --> S
    I --> S
    S --> C[Latest snapshot in memory]
    C --> E[Express GET endpoint]
    E --> R[React dashboard]
```

- Start in mock mode by default, even when FTP credentials are present. In live mode (`--live`), the single backend process is the sole external producer of the mod's request file.
- Once the backend binds its port, run one immediate sync in live mode even with no visible tabs. Use the same FTP reader and in-flight guard for startup, watched and idle syncs. Start the regular timer at listen time, using `BACKEND_REFRESH_SECONDS` (10 seconds in `.env.example`). On each tick, refresh only if a visible dashboard is connected and the previous cycle has finished. A started cycle finishes its response cleanup even if the last viewer leaves.
- Each visible tab holds a same-origin server-sent events connection to `GET /api/v1/dashboard/watch`. Hidden or closed tabs release it. The backend tracks open connections in memory. Opening, reloading or reconnecting a tab preserves the regular timer’s schedule. While the watch connection count is zero, a separate backend timer attempts a sync every `IDLE_REFRESH_SECONDS` (300 by default). It starts at listen time if there are no viewers. The first visible tab cancels it, and the last disconnect starts a full idle interval. An idle sync already in progress finishes normally.
- The stream emits a `schedule` event with `remainingMs` and `syncing` on connection and when startup or scheduled syncs begin and end. Visible tabs use sync completion events to read the updated cache, including when a viewer connects during an idle sync. The banner displays the configured watched sync interval as a fixed sentence. Use whole minutes and any remaining seconds, with singular or plural units as appropriate. While watched, the Node terminal displays a one-second countdown in place and redirected logs report the remaining time once per minute.
- Store the latest validated results in ordinary in-memory state. No cache library, per-field TTL or HTTP-triggered refresh is needed.
- In live mode, restore last-seen history from the game server during startup sync. Track one latest sighting per account and separate confirmed deaths using private matching digests and sanitized gameplay data. Keep the digests out of public responses. Confirmed sessions from either watched or idle syncs establish membership and advance sighting times. A player who joins and leaves between syncs can go unobserved.
- Preserve successful sections if another source fails. Failed syncs retain prior observations as stale with their original retrieval times. A skipped regular tick marks cached observations stale. A completed idle sync has one regular interval before a skipped tick can mark its observations stale. A returning viewer can read this cached snapshot while waiting for the next scheduled sync.
- Log startup, watched and idle syncs, elapsed time and section freshness with UTC timestamps. In live mode, also log FTP connection attempts, batch submissions and skipped or unresolved batches. Log each idle timer transition once on standard output. Use yellow on start, green on cancellation by the first visible viewer, and the default color on shutdown with an active idle timer. Additional tabs and recurring idle syncs do not repeat transition messages. [Backend log messages](README.md#backend-logs)
- When a confirmed game server restart allows the backend to retire unresolved requests and submit a fresh batch, log the recovery and the number of outstanding requests from the previous startup.
- Route warnings and errors to standard error. Use red for all backend errors, including invalid startup configuration, port binding failures, FTP read or write failures, unresolved requests at the polling deadline, and failed refreshes. Use the default color for warnings such as skipped overlapping syncs or a busy queue. Color only the message text when the output stream supports it. Redirected output defaults to plain text. Keep player data, credentials and raw upstream messages out of logs.
- Express exposes `GET /api/v1/dashboard` (the snapshot) and `GET /api/v1/health` (local application health only). HTTP requests never initiate FTP operations. Return a usable partial snapshot with 200, or a sanitized 503 if none exists.
- React polls the cached snapshot while visible using `BROWSER_REFRESH_SECONDS` (5 seconds in `.env.example`). Both the snapshot and the initial HTTP 503 response carry the browser polling interval in `X-Dashboard-Refresh-Seconds` and the backend sync interval in `X-Backend-Refresh-Seconds`. The client uses the latter for the banner as soon as the first valid value arrives. Keep the browser polling interval shorter than the backend interval so a tab that misses a sync-completion notification can pick up new data sooner. On live startup, incoming viewers can read the first usable snapshot as soon as the FTP sync completes. If it yields no usable data, a later watched or idle sync retries. Mock mode starts with the fixture snapshot available immediately.
- For live hosting, keep the workspaces and fixtures with the client build and run `npm start -- --live` from the root. Express serves the React build and API on the same origin. It uses port 3000 by default, with a `PORT` override. Serve HTTPS at the public boundary and configure the reverse proxy to stream the watch endpoint and forward disconnects.

## 5. Data integration

Use the existing RoboJanus [zomboid-json-api](https://github.com/RoboJanus/zomboid-json-api) mod and direct FTP file reads. Reuse the existing probe and configuration code where useful.

### Dynamic data

On the verified Build 42.23.0 host, the mod reads and writes its queue, ready marker and UUID responses in `mod_storage/jsonapi/`. Ignore legacy JSON API files under `Lua/` even when the new queue is missing or busy. Keep dashboard history in `Lua/` as described in section 6.

The mod uses a file-based request/response protocol, not HTTP. Do not implement a separate queueing system. The mod's existing shared file is enough.

1. Connect with `basic-ftp`. Confirm `mod_storage/jsonapi/jsonapi-queue.json` contains `[]`. If it is busy, missing or ambiguous, skip the batch.
2. Directly upload one small JSON batch with fresh unique IDs, `id` before `path`, containing `sessions`, `status` and `playerstats` with top-level `username: "all"` on the latter. Only these fixed read-only commands are permitted.
3. Poll the three UUID-specific response paths at two-second intervals with a 30-second polling deadline. The live reader uses a five-second socket timeout and closes the connection after 45 seconds. Validate each response independently. A successful empty `sessions` result replaces the previous player list.
4. Use `sessions` for membership and count. Attach stats only when the account username and nonblank character name match a unique stats row. Characters with missing or ambiguous matches stay on the roster. A failed stats read can retain previously matched stats as stale for the same character. The three handlers can observe different game states.
5. Remove only response files belonging to this batch when safe, and close the connection in `finally`.

Direct upload is deliberately accepted: G-Portal rejected rename-over-existing-file with FTP 550. The installed dispatcher can consume a partial write, but the tested fixed batch contains only read-only commands. Treat missing or invalid responses as failures. Do not immediately replay failed batches, overwrite pending requests or delete the shared queue.

On later scheduled cycles, collect any late responses for the previous batch and discard their data. Submit fresh IDs once all previous responses are resolved and the shared queue is idle. If a game server restart interrupted the batch, a strictly newer validated ready marker and an idle queue allow the backend to retire the outstanding IDs and resume. Compare each marker with the one read before submitting the interrupted batch. If that marker was unavailable, require a ready timestamp later than the batch submission time. While the batch remains unresolved, keep the affected observations stale.

### Death records

Read perk logs after response cleanup on the same connection. List `Logs/` and inspect only dated `YYYY-MM-DD_HH-MM_PerkLog.txt` files there and in the six newest `logs_YYYY-MM-DD[_HH-MM]` directories. Also include the December 14 recovery directory described below when present. Cache parsed archives in memory while they remain in this set. Limit transfers to four logs per directory, 512 KiB per file and 2 MiB per sync with the existing socket and sync deadlines. Never write game logs. The backend does not scan player databases or ZIP backups during operation.

Accept complete `[Died][Hours Survived: N]` perk records. Interpret the game host’s Central European wall clock with `Europe/Rome` daylight saving rules. Skip impossible and ambiguous local timestamps. Hash the account for private matching and discard the other identifiers and coordinates. Deduplicate by account and UTC death timestamp. A death must follow a known sighting and precede or coincide with its replacement. Reject events with fewer survival hours than the observed whole hours. Disconnection, a name change or a drop in survival hours alone cannot confirm a death.

Before replacing a character, apply matching deaths to the prior life. Use the sessions timestamp when it falls within the 45 seconds before receipt. A death during response transfer then belongs to the sampled life on the next sync. Never inherit its stats on respawn. If the log arrives later, keep the previous score and time window privately when the name changes or survival hours decrease. Defer retirement of a retained connected player until sessions succeed. A life absent from all syncs, an unavailable or rotated log, or an indistinguishable same-name respawn can leave gaps. Scores reflect the latest matched stats, which can predate death.

The public `deceasedCharacters` observation contains only sanitized names, nullable zombie kill counts and UTC death times. An empty successful check differs from an unavailable check. Preserve the previous list and observation time as stale after failed reads. Apply later alias redactions to archived and pending entries too.

For the verified world, the death at 2026-12-14 18:20:50.076 local time after 1,872 hours identifies **Giamoco Poretti**. Import the maintainer-confirmed final count of **4,303 zombie kills** once when that event is available in `Logs/logs_2026-12-14_19-39/`. On restore, correct the earlier 4,126 score only for this name and death timestamp, even if the log has rotated away. [Recovery evidence](docs/poc-results.md#death-records-december-15-2026)

### Configuration and metadata

Read these known paths as needed during refreshes, preferably over the same control session:

| File | Information |
| --- | --- |
| `Server/servertest.ini` | Read `Mods` and `WorkshopItems` independently. Strip one leading slash or backslash from a mod ID. Keep numeric Workshop IDs as strings, including leading zeros. |
| `gportal_zomboid_savemeta.json` | `active.stats.exploredCells`, `active.stats.build` and `active.stats.modified` |
| `mod_storage/jsonapi/jsonapi-resp-init.json` | The JSON API mod's ready timestamp in epoch milliseconds, written during `OnServerStarted` |
| `server-console.txt` | The game's startup version line in the first 64 KiB |

**Map explored (est.)** uses the raw count in `world.value.exploredCells` and the reference total in the public snapshot’s `mapTotalCells`. The backend reads `MAP_TOTAL_CELLS` from the root `.env` at startup in mock and live mode. It accepts a positive whole number and defaults to 4,065, a published count for vanilla Build 42. The exact total for the installed build and G-Portal’s cell counting method remain unverified. [Build 42 map export](https://github.com/hcbt/zmap)

The client divides the reported count by the reference total and displays the percentage with at most one decimal place, capped at 100%. For example, 898 out of 4,065 displays as **22.1%**. A confirmed zero displays as **0%** and a missing count displays as **Unavailable**.

**World source date** shows G-Portal’s `active.stats.modified` timestamp for the reported count. The API preserves the original timestamp. The dashboard displays the date and time to whole seconds and includes a timezone only when the source supplies one. **Last successful sync** records when the backend last refreshed at least one dashboard section. The source date can stay the same across many syncs. The in-game clock has no verified source in this MVP.

During the scheduled FTP sync, read the ready marker on the same connection used for the mod batch. Cache the version from the console header for that startup. Read the header as the final transfer when a validated marker has no cached version. Retry a missing version on the next eligible sync. A changed marker invalidates the previous boot's version and uptime.

Last server restart means the time the game became ready. Calculate uptime in whole seconds from that marker to the successful status response's timestamp. Preserve a stale observation at its original retrieval time if either source is unavailable. Build, save format, and Steam build ID have distinct meanings. Keep player databases and full console logs out of the dashboard.

## 6. Security and configuration

The live backend owns two fixed files on the game server, `Lua/pz-dashboard-last-seen-a.json` and `Lua/pz-dashboard-last-seen-b.json`. On startup it lists `Lua/` (1 MiB limit), validates the schema and SHA-256 checksum of each available copy (4 MiB limit), and restores the highest valid generation. An older local-format file is accepted as generation zero. Read existing version 2 generations with their original checksum. Version 3 covers the current sightings, deceased scores, pending matches and last death check time with one checksum. Migrate on the next verified write. Run only one writer and avoid downgrading an active history to older software. Failed reads or an unknown format defer writes while the dashboard continues serving available observations. A later successful restore merges sightings gathered in memory.

Changed records are uploaded on the same FTP connection before the optional final console-header transfer. The single writer replaces the alternate copy and checks its contents by reading it back. A failed transfer leaves the last verified copy intact and the pending changes in memory for the next eligible sync. Empty sessions retain past sightings. Include both files in game-server backups. Render uses ephemeral storage safely for this feature, and mock mode uses only memory.

The backend reads all three refresh intervals from the root `.env` at startup in mock and live mode. Use positive whole seconds. Mock mode defaults to a 10-second backend interval and a 5-second browser interval. Live mode defaults to 60 and 30 seconds, respectively. The idle interval defaults to 300 seconds in both modes. Each setting can be overridden independently. Restart the backend to apply timer changes. The browser receives its interval at runtime and can use the same client build.

G-Portal support confirmed FTP only. The maintainer accepts the transport risk for this project. Use the existing backend-only root `.env` configuration (`FTPS_HOST`, `FTPS_PORT`, `FTPS_USER`, `FTPS_PASSWORD`, `FTPS_TLS_MODE`). Restart the backend after changing it. Set `FTPS_TLS_MODE=none` explicitly for the current host. For hosts that support explicit FTPS, `FTPS_TLS_MODE=explicit` enables certificate verification and protected data transfers. An unsuccessful TLS negotiation must never trigger a downgrade.

Plain FTP exposes credentials and data to interception and modification on the backend-to-host link. Public HTTPS does not fix this limitation. Keep credentials out of Git, logs, browser bundles and public responses; use `.env.example` with placeholders. Use limited FTP privileges if available.

The public API is read-only. Allow only fixed backend-controlled FTP paths and mod commands. Share gameplay fields for every connected character. Keep raw upstream payloads, server account usernames, Steam account names and IDs, IP addresses and private configuration out of the API and browser. Match stats privately and use only the mod's character-name field as a candidate public name. Use “Unknown character” when the name is missing or identifies an account. Validate external data at runtime with Zod. Keep timeouts, transfer sizes and polling bounded. Use Helmet, HTTP rate limiting and sanitized errors. Mock development must never accidentally contact G-Portal.

## 7. Implementation and verification history

| Date (2026) | Commits | Result |
| --- | --- | --- |
| Nov 23–25 | `c6dc510`, `ce9992d`, `2c3308d` | The specification, completed integration PoC and working dashboard landed. Two live snapshots 300.409 seconds apart matched the rendered page for one connected character, 42 skills, configured mods, Workshop IDs and world metadata. |
| Nov 25 | `666f7fb`, `8c00a90`, `d6edf24` | Visible tabs began sharing a scheduled refresh through the watch endpoint. The page displays world timestamps to whole seconds and groups stale observations in one warning. |
| Nov 26 | `12bd439`, `a176fff` | The backend normalized mod ID prefixes and added exact game version, last restart and observed uptime. For the observed boot, console and debug logs agreed on `42.22.2`, and the mod's ready marker followed the listening log entry by three milliseconds. |
| Nov 26 | `42da054`, `d2ffcc5` | The client began filtering and sorting displayed skills by XP. Mock mode gained a second character. This release introduced countdowns on the page and in the Node console. The page has since switched to a fixed message showing the interval configured by `BACKEND_REFRESH_SECONDS`. |
| Nov 28–29 | `bd48678`, `25e9ebc`, `e682e5a`, `30dd8e2` | The isometric player map shipped with mouse and touch navigation, selectable player markers and 12 city and town labels. |

The world metadata update cadence remains unknown. The reported explored-cell count belongs to the source date. Use sanitized fixtures for routine development and the running dashboard’s scheduled observations for approved live validation. See the [dated PoC and startup observations](docs/poc-results.md).

## 8. Quality and Codex instructions

Run `npm run typecheck`, `npm run lint`, `npm test` and `npm run build` from the root. The test command runs the Node probe tests followed by the Vitest server and client suites. Use fixtures, local HTTP and fake timers for routine verification. Cover identity sanitization, death parsing and rotation, per-life score recovery, same-name respawns, history migration, confirmed empty rosters, stats matching, stale data, bounded queue operations, per-startup version caching, watched and idle scheduling and the public API. Report actual results and known limitations.

Keep the README concise and update the corresponding specification section whenever the README changes. Keep the dated PoC findings as the record of what was observed on the game host.

Proceed autonomously with local implementation, ordinary offline tests and use of the approved stack. Ask before adding dependencies outside that stack, making significant architecture or destructive changes, performing unapproved remote operations, changing or restarting the game server, or deploying to production. Reserve the standalone batch probe for an approved window in which it is the sole queue producer.

## 9. Later

- Compare a connected player's marker with a recognizable in-game square to complement the existing street and fixture checks. [Map accuracy checks](docs/isometric-map.md#accuracy-in-use)
- Historical trend reporting only if an actual need arises.
