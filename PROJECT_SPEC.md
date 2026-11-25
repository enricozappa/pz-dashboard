# Project Zomboid Server Dashboard — Project Specification

## 1. Goal

Build a small, public, read-only dashboard for a Project Zomboid Build 42 server hosted on G-Portal. This is a personal project and a full-stack portfolio piece, not a large monitoring platform.

Keep the code understandable, typed, secure within the hosting constraints, and easy to maintain. Prefer working features and small, useful tests over speculative abstractions. Use English for the interface, code and documentation.

## 2. MVP

Build one responsive page showing:

- Server status and the exact game version, if verified.
- Number and character names of connected players only.
- Player coordinates (X/Y, and Z if available).
- Zombie kills, hours survived and skills for connected characters, with expandable skill details.
- Configured mods and Workshop IDs.
- Reported explored cells, with the source date if known.
- Last game-server restart and uptime, if verified.
- Last successful synchronization and clear loading, empty, stale and unavailable states.

Missing or unverified information must not block the rest of the dashboard. Show it as unavailable. Zero connected players is a valid result, not an error. Never show disconnected players as currently online; if a refresh fails, label the retained list as last observed connected players.

No authentication, database, historical statistics, offline-player tracking, administrative features or interactive map in this release. The map and adaptive polling are future enhancements.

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
    T[Startup + 5-minute timer] --> S
    S --> C[Latest snapshot in memory]
    C --> E[Express GET endpoint]
    E --> R[React dashboard]
```

- Run one backend process and one external producer of the mod's request file.
- Refresh once at backend startup, then every five minutes, even with no visitors. Use a native timer and never overlap cycles.
- Store the latest validated results in ordinary in-memory state. No cache library, per-field TTL or HTTP-triggered refresh is needed.
- Preserve successful sections if another source fails. Retain prior valid data on failure and mark it stale with its last successful retrieval time.
- Express exposes `GET /api/v1/dashboard` (the snapshot) and `GET /api/v1/health` (local application health only). HTTP requests never initiate FTP operations. Return a usable partial snapshot with 200, or a sanitized 503 if none exists.
- React fetches the snapshot with TanStack Query every 60 seconds while visible; disable background interval polling.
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
| `gportal_zomboid_savemeta.json` | `active.stats.exploredCells`, build and source timestamp |
| `Lua/jsonapi-resp-init.json` | Candidate game-server startup timestamp |

Build `B42`, world format version and exact game version are different. Never substitute one for another. A recently downloaded metadata file can still contain old data. Do not guess its timezone or equate explored cells with chunks or exploration percentage. Exact running version and startup time remain optional until verified. Do not download the SQLite player databases or repeatedly download large logs.

## 6. Security and configuration

G-Portal support confirmed FTP only; the maintainer accepts the transport risk for this project. Use the existing backend-only `.env` configuration (`FTPS_HOST`, `FTPS_PORT`, `FTPS_USER`, `FTPS_PASSWORD`, `FTPS_TLS_MODE`). Set `FTPS_TLS_MODE=none` explicitly for the current host. Preserve verified explicit FTPS support for other hosts; never silently downgrade or disable certificate verification.

Plain FTP exposes credentials and data to interception and modification on the backend-to-host link. Public HTTPS does not fix this limitation. Keep credentials out of Git, logs, browser bundles and public responses; use `.env.example` with placeholders. Use limited FTP privileges if available.

The public API is read-only. Allow only fixed backend-controlled FTP paths and mod commands. Never expose raw upstream payloads, usernames, Steam IDs, IP addresses or private configuration. Publish character data only with players' agreement. Validate external data at runtime with Zod. Keep timeouts, transfer sizes and polling bounded. Use Helmet, HTTP rate limiting and sanitized errors. Mock development must never accidentally contact G-Portal.

## 7. Current progress and next steps

Do not restart the project or repeat completed tests. Keep `docs/poc-results.md` as the detailed evidence log.

Already reported successful:

- FTP login, directory listing and read-only configuration/metadata inspection.
- Installed mod request syntax inspection and direct upload of a 211-byte batch.
- `sessions`, `status` and `playerstats` with zero connected players, including `PauseEmpty` enabled; responses observed in about 2.3–2.5 seconds and test-owned responses cleaned up.

Next:

1. Repeat the existing probe with a consenting connected player to verify character name, coordinates, stats, skill fields, units and matching identifiers. Use the established read-only batch. If no player is available, record the limitation and use synthetic fixtures for local work; do not claim live player data is verified.
2. Implement the smallest working Express backend with the scheduled refresh, shared public schemas and snapshot endpoint. Supply simple synthetic data for offline development and testing.
3. Build the single-page React dashboard against that endpoint. Make it responsive, keyboard-accessible and readable. Use native disclosure controls for skills.
4. Verify the production build, static serving, documentation and local mock startup. Consider CI/CD and deployment after the application works. Hosting must support a persistent Node.js process and outbound FTP; do not deploy without approval.

Do not block implementation on exact version discovery, a server restart to verify uptime, or metadata freshness investigations. These can be addressed later without inventing values.

## 8. Quality and Codex instructions

Keep tests focused: normalization and sanitization, zero vs unknown player count, player membership and stats matching, refresh failures and stale data, nonoverlapping refreshes, bounded queue behavior and public API reads that never trigger FTP. Use fixtures and fake timers rather than live credentials for routine tests. Run type checking, lint, tests and the build when applicable. Report actual results and known limitations.

This specification supersedes the previous project specification. Inspect the existing repository before changing it. Retain useful working code and PoC findings; do not delete or rewrite working files merely to start over. Update obsolete instructions in `AGENTS.md` to match this document.

Proceed autonomously through local implementation within this scope, in small reviewable steps. Do not ask for approval for routine implementation details, ordinary local tests or use of the approved stack. Ask before new dependencies outside the stack, architectural changes, destructive changes, remote writes beyond the approved read-only probe, game-server configuration changes or restarts, and production deployment. Report blockers, but do not let optional features prevent delivery of a working MVP. Never claim unverified work is complete.

## 9. Later

- Interactive world map (verify imagery rights and coordinate mapping first).
- Adaptive polling: suspend FTP refresh after 15 minutes without dashboard API requests, resume on activity and refresh stale data. No extra infrastructure expected.
- Historical statistics and persistence only if an actual need arises.
