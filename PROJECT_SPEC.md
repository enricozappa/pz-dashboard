# Project Zomboid Server Dashboard — Project Specification

## 1. Goal

Build a small, public, read-only dashboard for a Project Zomboid Build 42 server hosted on G-Portal. This is a personal project and a full-stack portfolio piece, not a large monitoring platform.

Keep the code understandable, typed, secure within the hosting constraints, and easy to maintain. Prefer working features and small, useful tests over speculative abstractions. Use English for the interface, code and documentation.

## 2. MVP

Build one responsive page showing:

- Server status and the exact game version, if verified.
- Number and character names of all currently connected players on the cooperative PvE server.
- Player coordinates (X/Y, and Z if available).
- Zombie kills and hours survived for connected characters, with expandable skill levels and XP.
- Configured mods and Workshop IDs.
- Reported explored cells, with the source date if known.
- Last game-server restart and uptime, if verified.
- Last successful synchronization and clear loading, empty, stale and unavailable states.

Missing or unverified information must not block the rest of the dashboard. Show it as unavailable. Zero connected players is a valid result, not an error. Never show disconnected players as currently online; if a refresh fails, label the retained list as last observed connected players.

Show a single warning with the last successful sync time when the dashboard displays cached observations after a failed or skipped refresh. If only some data is stale, or some observations predate that sync, group the affected data by its actual retrieval time in the same warning.

No authentication, database, historical statistics, offline-player tracking, administrative features or interactive map in this release.

## 3. Stack and repository

Use the existing npm workspaces monorepo:

```text
apps/client/      React, TypeScript, Vite, Tailwind CSS, TanStack Query
apps/server/      Node.js, Express, TypeScript, basic-ftp
packages/shared/  Shared public Zod schemas and inferred TypeScript types
scripts/poc/      Existing integration probes
docs/            Existing PoC results and useful notes
```

Use strict TypeScript, ESLint (including React Hooks rules), Vitest and tsx. Keep Helmet and express-rate-limit for the public backend. Use a supported Node.js LTS release and the root npm lockfile. No Prettier. No new infrastructure, frameworks, scheduling or caching libraries. Do not create empty directories or elaborate provider hierarchies just to follow a pattern. Small functions and ordinary modules are sufficient.

## 4. How it works

```mermaid
flowchart LR
    G[G-Portal / JSON API mod] <-->|FTP| S[Node refresh function]
    T[5-minute timer] --> V{Visible dashboard connected?}
    V -->|Yes| S
    S --> C[Latest snapshot in memory]
    C --> E[Express GET endpoint]
    E --> R[React dashboard]
```

- Start in mock mode by default, even when FTP credentials are present. In live mode (`--live`), the single backend process is the sole external producer of the mod's request file.
- Start one fixed five-minute timer when the backend begins listening. On each tick, refresh only if a visible dashboard is connected and the previous cycle has finished. A started cycle finishes its response cleanup even if the last viewer leaves.
- Each visible tab holds a same-origin server-sent events connection to `GET /api/v1/dashboard/watch`. Hidden or closed tabs release it. The backend tracks open connections in memory. Opening, reloading or reconnecting a tab preserves the timer's schedule.
- The stream sends the time remaining on connection and at scheduled sync transitions. The dashboard counts down locally, shows when a sync is in progress, and reads the cached result on completion. The Node terminal displays a one-second countdown in place. Redirected logs report the remaining time once per minute.
- Store the latest validated results in ordinary in-memory state. No cache library, per-field TTL or HTTP-triggered refresh is needed.
- Preserve successful sections if another source fails. On failure or a tick skipped for lack of viewers, retain prior observations as stale with their original retrieval times. A returning viewer can read this cached snapshot while waiting for the next scheduled sync.
- Log scheduled syncs, pauses for lack of viewers, elapsed time and section freshness in the Node terminal with UTC timestamps. In live mode, log FTP connection attempts, batch submissions and skipped or unresolved batches. Keep player data, credentials and raw upstream messages out of logs.
- Express exposes `GET /api/v1/dashboard` (the snapshot) and `GET /api/v1/health` (local application health only). HTTP requests never initiate FTP operations. Return a usable partial snapshot with 200, or a sanitized 503 if none exists.
- React fetches the cached snapshot with TanStack Query every 60 seconds while visible. After a live restart, the first viewer waits for a successful scheduled sync. Mock mode starts with the fixture snapshot available immediately.
- During development use the Vite `/api` proxy. In production Express serves the React build and API on the same origin, over HTTPS at the public boundary.

## 5. Data integration

Use the existing RoboJanus [zomboid-json-api](https://github.com/RoboJanus/zomboid-json-api) mod and direct FTP file reads. Reuse the existing probe and configuration code where useful.

### Dynamic data

The mod uses a file-based request/response protocol, not HTTP. Do not implement a separate queueing system. The mod's existing shared file is enough.

1. Connect with `basic-ftp`. Confirm `Lua/jsonapi-queue.json` contains `[]`. If it is busy, missing or ambiguous, skip the batch.
2. Directly upload one small JSON batch with fresh unique IDs, `id` before `path`, containing `sessions`, `status` and `playerstats` with top-level `username: "all"` on the latter. Only these fixed read-only commands are permitted.
3. Poll the expected response files with a finite deadline, using the installed mod's polling interval (configured to two seconds) as a guide. Validate each response independently. A successful empty `sessions` result replaces the previous player list.
4. Join stats and sessions using verified internal identifiers, not display names alone. Drop unmatched data and never publish account identifiers. Do not assume the batch is an atomic game-state snapshot.
5. Remove only response files belonging to this batch when safe, and close the connection in `finally`.

Direct upload is deliberately accepted: G-Portal rejected rename-over-existing-file with FTP 550. The installed dispatcher can consume a partial write, but the tested fixed batch contains only read-only commands. Treat missing or invalid responses as failures. Do not immediately replay failed batches, overwrite pending requests or delete the shared queue. On later scheduled cycles, resume with fresh IDs once the previous batch is resolved and the queue is idle; otherwise skip and keep stale data. No dedicated transaction framework or atomic-write workaround is required.

### Configuration and metadata

Read these known paths as needed during refreshes, preferably over the same control session:

| File | Information |
| --- | --- |
| `Server/servertest.ini` | `Mods` and `WorkshopItems` only; do not expose the raw file |
| `gportal_zomboid_savemeta.json` | `active.stats.exploredCells`, `active.stats.build` and `active.stats.modified` |
| `Lua/jsonapi-resp-init.json` | The JSON API mod's ready timestamp in epoch milliseconds, written during `OnServerStarted` |
| `server-console.txt` | The game's startup version line in the first 64 KiB |

**World source date** shows G-Portal's `active.stats.modified` timestamp alongside the reported explored-cell count. The API preserves the original timestamp. The dashboard displays the date and time to whole seconds and includes a timezone only when the source supplies one. **Last successful sync** records when the backend last refreshed at least one dashboard section. The source date can stay the same across many syncs. The in-game clock has no verified source in this MVP.

During the scheduled FTP sync, read the ready marker on the same connection used for the mod batch. Cache the version from the console header for that startup. Read the header as the final transfer when a validated marker has no cached version. Retry a missing version on the next eligible sync. A changed marker invalidates the previous boot's version and uptime.

Last server restart means the time the game became ready. Calculate uptime in whole seconds from that marker to the successful status response's timestamp. Preserve a stale observation at its original retrieval time if either source is unavailable. Build, save format, and Steam build ID have distinct meanings. Keep player databases and full console logs out of the dashboard.

## 6. Security and configuration

G-Portal support confirmed FTP only; the maintainer accepts the transport risk for this project. Use the existing backend-only `.env` configuration (`FTPS_HOST`, `FTPS_PORT`, `FTPS_USER`, `FTPS_PASSWORD`, `FTPS_TLS_MODE`). Set `FTPS_TLS_MODE=none` explicitly for the current host. Preserve verified explicit FTPS support for other hosts; never silently downgrade or disable certificate verification.

Plain FTP exposes credentials and data to interception and modification on the backend-to-host link. Public HTTPS does not fix this limitation. Keep credentials out of Git, logs, browser bundles and public responses; use `.env.example` with placeholders. Use limited FTP privileges if available.

The public API is read-only. Allow only fixed backend-controlled FTP paths and mod commands. Share gameplay fields for every connected character. Keep raw upstream payloads, server account usernames, Steam account names and IDs, IP addresses and private configuration out of the API and browser. Match stats privately and use only the mod's character-name field as a candidate public name. Use “Unknown character” when the name is missing or identifies an account. Validate external data at runtime with Zod. Keep timeouts, transfer sizes and polling bounded. Use Helmet, HTTP rate limiting and sanitized errors. Mock development must never accidentally contact G-Portal.

## 7. Current progress and next steps

The PoC verified queue publication, response cleanup and empty-player responses with `PauseEmpty` enabled. On November 25, 2026, two fresh snapshots from the live dashboard arrived 300.409 seconds apart. The rendered page matched the API for one connected character's name, X/Y coordinates, zombie kills, hours survived, and the level and XP of each of 42 skills. Configured mods, Workshop IDs and world metadata also matched. See the [live validation record](docs/poc-results.md#live-dashboard-validation-november-25-2026).

Use sanitized fixtures for routine development. Validate live changes through the running dashboard's scheduled observations. Hosting must support a persistent Node.js process and outbound FTP. Production deployment requires approval.

On November 26, the game reported version `42.22.2` in both the console and debug logs. The mod's ready marker at `2026-11-26T05:10:44.839Z` was three milliseconds after the game logged that it was listening. World metadata update cadence remains unverified.

## 8. Quality and Codex instructions

Keep tests focused: normalization and sanitization, zero vs unknown player count, player membership and stats matching, refresh failures and stale data, nonoverlapping refreshes, bounded queue behavior and public API reads that never trigger FTP. Use fixtures and fake timers rather than live credentials for routine tests. Run type checking, lint, tests and the build when applicable. Report actual results and known limitations.

This specification supersedes the previous project specification. Inspect the existing repository before changing it. Retain useful working code and PoC findings; do not delete or rewrite working files merely to start over. Update obsolete instructions in `AGENTS.md` to match this document.

Proceed autonomously through local implementation within this scope, in small reviewable steps. Do not ask for approval for routine implementation details, ordinary local tests or use of the approved stack. Ask before new dependencies outside the stack, architectural changes, destructive changes, remote writes beyond the approved read-only probe, game-server configuration changes or restarts, and production deployment. Report blockers, but do not let optional features prevent delivery of a working MVP. Never claim unverified work is complete.

## 9. Later

- Interactive world map (verify imagery rights and coordinate mapping first).
- Historical statistics and persistence only if an actual need arises.
