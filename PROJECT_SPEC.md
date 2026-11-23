# Project Zomboid Server Dashboard — Project Specification

**Status:** Agreed architecture; implementation pending proof of concept (PoC).  
**Audience:** Project maintainer and Codex.  
**Language:** English for source code, identifiers, comments, documentation, tests, and user interface.

## 1. Purpose

Build a public, read-only web dashboard for a real Project Zomboid Build 42 multiplayer server hosted on G-Portal. The dashboard should expose useful game and server information without requiring players to enter the game.

The project is also a full-stack portfolio project. Demonstrate React, TypeScript, Node.js, REST API design, external-system integration, caching, concurrency management, security, accessibility, and testing through justified engineering decisions rather than unnecessary tooling.

The first release is a single-page dashboard. An interactive world map is a separate future milestone.

## 2. Scope and requirements

### 2.1 MVP features

| Feature | Expected behavior | Candidate source |
| --- | --- | --- |
| Server status | Distinguish a confirmed response from unavailable or outdated information. | JSON API `status` and response timestamp |
| Game version | Display the exact server version when verified. | Current startup log or another verified source; backup metadata only as historical data |
| Connected players | Show the count and character names of connected players only. | JSON API `sessions` |
| Player coordinates | Show X and Y from the latest successful observation; include Z only if available and verified. | JSON API `sessions` |
| Zombie kills | Show per-character kills for connected players. | JSON API `playerstats` |
| Survival time | Show hours survived, respecting the source's time semantics. | JSON API `playerstats` |
| Skills | Show available skill levels for connected players in expandable details. | JSON API `playerstats` |
| Last restart / uptime | Show the last verified startup time and, when possible, elapsed wall-clock time since startup. | `jsonapi-resp-init.json` or verified startup log |
| Mods | List configured mods and Workshop IDs; distinguish configured from confirmed loaded mods. | `Server/servertest.ini`, `Mods` and `WorkshopItems` |
| Explored cells | Display the reported count with its source date and limitations. | `gportal_zomboid_savemeta.json` or another verified source |
| Data freshness | Indicate when information was retrieved, whether it is stale, and its source date if known. | Backend metadata |

All candidate sources are subject to PoC verification. A missing field must remain unavailable rather than be fabricated or silently substituted with a misleading value. Optional features that cannot be supported safely may be deferred with the maintainer's approval.

### 2.2 Online players only

- Do not enumerate disconnected players or persist their last positions or statistics.
- Replace the connected-player list on each successful sessions refresh. Players absent from the new snapshot must no longer appear.
- A successful empty sessions response means zero connected players.
- An unavailable response does not mean zero players. Cached sessions can be shown as **last observed connected players**, clearly marked stale, not as confirmed currently online.
- Do not download `players.db` or `db/servertest.db` in the MVP. SQLite snapshots while a game server is writing may be inconsistent, and these files contain unnecessary account information.

### 2.3 Out of scope

Authentication or authorization, offline-player tracking, database persistence, historical charts, administrative commands, real-time streaming, interactive map, custom Lua mod, public API for arbitrary game commands, and multi-instance backend deployment.

## 3. Agreed technology stack

| Area | Technology |
| --- | --- |
| Frontend | React, TypeScript, Vite |
| Styling | Tailwind CSS |
| HTTP fetching and frontend server state | TanStack Query |
| Backend | Node.js, Express standalone, TypeScript |
| FTPS | `basic-ftp` |
| External game integration | RoboJanus [zomboid-json-api](https://github.com/RoboJanus/zomboid-json-api) |
| Runtime validation and shared contracts | Zod and inferred TypeScript types |
| Backend caching | Native JavaScript `Map` and Promises |
| HTTP security | Helmet and `express-rate-limit` |
| Monorepo | npm workspaces |
| Linting | ESLint |
| Testing | Vitest |
| TypeScript development execution | `tsx` |
| Version control | Git / GitHub |

Use compatible stable dependency releases and an actively supported Node.js LTS release. Record the selected versions in the repository and commit one root `package-lock.json`. Use `npm ci` for reproducible installations.

**ESLint is required. Prettier is explicitly excluded.** Use a minimal ESLint configuration for TypeScript and React, including React Hooks rules. Do not install ESLint formatting plugins as a substitute for Prettier. Maintain consistent readable formatting through editor settings and existing code conventions.

Enable TypeScript `strict` mode and prefer `unknown` over `any` for external data. Use type checking in addition to linting; Vite and `tsx` transpilation do not replace `tsc` checks.

Do not add NestJS, Next.js, Redis, ORM, Redux, GraphQL, WebSockets, Nx, Turborepo, Lerna, or dependency injection frameworks. React Router, structured logging libraries, Docker, GitHub Actions, Playwright, Swagger/OpenAPI generation, and map libraries are deferred until justified. No new dependency without a concrete reason and maintainer approval.

## 4. Repository and architecture

Use a single Git repository with npm workspaces. The following layout is a target, not a requirement to create empty files or directories in advance.

```text
pz-dashboard/
├── apps/
│   ├── client/
│   │   ├── src/
│   │   │   ├── api/
│   │   │   ├── components/
│   │   │   ├── features/
│   │   │   └── utils/
│   │   └── package.json
│   └── server/
│       ├── src/
│       │   ├── config/
│       │   ├── routes/
│       │   ├── services/
│       │   ├── integrations/
│       │   │   ├── ftps/
│       │   │   └── zomboid/
│       │   ├── cache/
│       │   ├── middleware/
│       │   ├── app.ts
│       │   └── server.ts
│       └── package.json
├── packages/
│   └── shared/
│       ├── src/
│       └── package.json
├── scripts/
│   └── poc/
├── docs/
├── .env.example
├── .gitignore
├── eslint.config.js
├── package.json
├── package-lock.json
├── tsconfig.base.json
├── PROJECT_SPEC.md
└── README.md
```

Root workspace patterns: `apps/*` and `packages/*`. The root package is private. Define root commands for development, build, type checking, linting, and testing once the corresponding workspaces exist. A single development command is desirable if it can be provided without unnecessary orchestration dependencies; two terminal commands are acceptable.

### 4.1 Responsibility boundaries

```mermaid
flowchart TD
    B[Browser: React / TanStack Query] -->|HTTPS REST| R[Express routes / middleware]
    R --> D[Dashboard service]
    D <--> C[In-memory cache]
    D --> J[JSON API provider]
    D --> F[Game files provider]
    J --> T[FTPS client]
    F --> T
    T --> G[G-Portal / Project Zomboid]
    D -. alternative in mock mode .-> M[Mock provider]
    S[Shared Zod schemas and types] -.-> B
    S -.-> R
```

- **Routes:** HTTP request handling and response mapping only.
- **Dashboard service:** coordinates providers, caching, normalization, and public response construction.
- **JSON API provider:** implements the file-based request/response protocol and validates external envelopes.
- **Game files provider:** reads approved configuration and metadata files and extracts only required fields.
- **FTPS client:** manages connection lifetime, TLS, file operations, and timeouts.
- **Cache:** owns TTL, in-flight refresh tracking, stale fallback and retry cooldown.
- **Mock provider:** deterministic synthetic data with no dependency on G-Portal, for development, tests and portfolio demonstrations.
- **Shared workspace:** public API schemas, inferred types and genuinely shared constants only. Do not expose FTPS configuration, raw game responses or server-only logic to the client. Design package exports/build order so both Node.js production output and Vite can resolve the shared package.

Use simple functions, modules, and explicit dependency passing. Create interfaces only when a useful substitution or testing boundary exists. Do not impose a heavyweight architecture or duplicate DTOs merely to satisfy a pattern.

## 5. Phase 0 — Proof of concept (mandatory first step)

Build a small terminal script in TypeScript before scaffolding React or Express. Initial dependencies should be limited to `typescript`, `tsx`, `@types/node` and `basic-ftp`. Use npm scripts and Node.js built-ins where practical. ESLint and Vitest can be configured in the next phase.

Do not change the live game server without explicit maintainer approval. Installing the mod, changing its settings, restarting the server and staging test requests must be coordinated with the maintainer. Prefer a test instance or a maintenance window if available.

### 5.1 Test matrix

| Test | Evidence / acceptance condition |
| --- | --- |
| FTPS connectivity | Connect using verified TLS; confirm mode, host, port, paths and access rights. |
| Session reuse | Read multiple permitted files sequentially in one authenticated control session. |
| Mod compatibility | Record installed mod revision, exact game build and successful documented responses. |
| `sessions` | Test one or more connected players and a successful empty response. Verify character names and coordinates. |
| `status` | Verify actual fields and how the response relates to server availability. |
| `playerstats` | Test the all-connected-player request, actual result shape, units and identity matching. |
| Startup marker | Inspect `jsonapi-resp-init.json`, its contents, timestamp and whether it is regenerated on approved server restart. |
| Idle / paused world | Verify queue processing with no players connected and `PauseEmpty` enabled. Do not assume a response timeout means the server is offline. |
| File configuration | Identify actual `servertest.ini` path and confirm parsing of mod entries. |
| Version | Identify a trustworthy version source; distinguish current version from backup version. |
| World metadata | Compare internal `modified`, file modification time and `exploredCells`; assess freshness and semantics. |
| Queue publishing | Check empty/absent queue behavior, FTPS temporary upload and rename, consumption, and response cleanup. |
| Error handling | Exercise bounded timeouts, invalid or incomplete JSON and unavailable files safely. |
| Performance | Record elapsed time, approximate bytes transferred, and number of FTPS sessions/operations. |

Record findings and sanitized example payloads in `docs/poc-results.md` or an equivalent small report. Replace credentials, account identifiers, private host information and real player data in fixtures. Record failures and unresolved fields explicitly.

**Gate:** Do not implement the full application until the maintainer has reviewed PoC findings and agreed which sources and fields to support. If the mod is incompatible, does not process requests when paused, or queue writes cannot be safely coordinated, stop and propose a limited alternative rather than silently changing the architecture.

## 6. External data integration

### 6.1 Hybrid strategy

Use the documented RoboJanus mod for runtime game data; use direct FTPS reads for configuration, startup information and world metadata where available. The mod is a file-based protocol, not an HTTP API. Both providers use FTPS.

Open a connection for each bounded refresh cycle, reuse the control connection for sequential transfers where practical, and close it in `finally`. FTP data transfers may use separate data connections. Never fall back to plaintext FTP or disable certificate verification to make a connection succeed.

### 6.2 JSON API protocol

The upstream README documents a shared queue under the game's cache directory (`Lua/`) and request-specific response files. Candidate batch endpoints are `sessions`, `status`, and `playerstats` with `username: all` for all connected players. Confirm argument placement, envelope schemas and actual batch results against the installed revision during PoC; do not assume an undocumented response shape.

Implement the protocol with these constraints:

1. Generate server-controlled unique request IDs (e.g. `crypto.randomUUID()`). Use an internal allowlist of read-only endpoints and arguments. No HTTP input may be forwarded as a mod command.
2. Serialize all queue transactions with a process-wide lock. A cache single-flight operation alone is not a guarantee of exclusive queue access.
3. Confirm that this backend is the only queue writer, or establish a verified coordination mechanism before use. Never overwrite another tool's pending queue.
4. Upload the batch to a unique temporary file and publish it by rename only after confirming safe queue semantics during PoC. Do not replace a pending queue. If safe publication is not supported, block live integration pending a decision.
5. Poll for the expected response files with bounded intervals and a total deadline aligned with the mod's actual polling interval. Distinguish a missing response from connection failure. Do not busy-loop.
6. Parse and validate complete response envelopes and correlate by request ID. Handle success and error separately. Allow for incomplete writes if observed; never treat partial JSON as valid data.
7. Delete only response files and temporary files owned by this transaction, when safe. Never delete the startup marker or unrelated files. Handle late responses and abandoned queues without blindly resubmitting or overwriting requests.
8. Release the lock only after a safe terminal state, or mark the queue integration unavailable until an unresolved pending transaction can be safely reconciled. Close the FTPS connection even on failure.

Batch the dynamic endpoints into one queue write when verified. Associate player statistics with sessions using internal account identifiers and additional character identity checks if needed. Drop unmatched statistics; never join by display name alone or publish raw account identifiers. Batching is not an atomic game snapshot: players may connect or disconnect while responses are produced.

A timeout, partial response or invalid statistics payload must not erase a valid sessions result. The latest successfully validated sessions list defines membership.

### 6.3 Configuration and metadata files

The original project notes identified these candidates; paths are relative to the remote layout and must be verified.

- `Server/servertest.ini`: allowlisted extraction of `Mods` and `WorkshopItems`. These lists need not map one-to-one. Do not serve the INI or assume human-readable mod labels are available. Use IDs where labels cannot be verified.
- `gportal_zomboid_savemeta.json`: the supplied example includes `active.stats.build`, `worldVersion`, `exploredCells`, `modified`, and historical backup headers. The example's active metadata was dated October 28, 2026, despite later manual backups. Treat it as potentially historical, not a live source.
- `Lua/jsonapi-resp-init.json`: candidate startup marker. Verify that it corresponds to game-server startup, not the web backend's startup.
- Game startup logs: optional version/startup fallback only if a bounded, safe read is practical. Do not repeatedly download large logs or expose raw contents.

`build: B42`, `worldVersion: 249`, and a backup `serverVersion` are distinct concepts. Never use world format version as game version. Do not label `exploredCells` as chunks, visited tiles or percentage of the map without evidence. Do not calculate an exploration percentage for the MVP.

## 7. Backend cache and rate control

Initial configuration (tunable after PoC):

| Parameter | Default |
| --- | --- |
| Dynamic refresh TTL | 300 seconds (5 minutes) |
| Static refresh TTL | 3600 seconds (60 minutes) |
| Frontend polling interval | 60 seconds, visible page only |
| Minimum retry cooldown after remote failure | 60 seconds |
| Backend instances | 1 |

Group runtime sessions, player stats and status into a dynamic refresh cycle. Include startup-marker checks in that cycle if verified. Group configuration, version and world metadata into static refresh work. Keep validity and failure states separately for individual results even when they share a refresh cycle.

- **Lazy refresh:** only dashboard HTTP demand may trigger a remote refresh. No scheduled FTPS background jobs. A bounded refresh already underway may finish after the page closes.
- **Cache hit:** return valid cached data without FTPS operations.
- **Cache miss/expiry:** start at most one refresh per group. Concurrent callers await the same in-flight Promise (single-flight), including on a cold cache. Clear settled in-flight state safely.
- **FTPS coordination:** coalesce due work into a single session where practical; avoid overlapping remote cycles and keep queue transactions serialized. Do not start a new successful dynamic refresh just because another visitor arrives.
- **Stale-if-error:** retain last successful validated data if refresh fails; never advance its successful retrieval timestamp. Mark it stale. If no successful value exists, mark unavailable.
- **Retry cooldown:** suppress repeat attempts for at least the configured cooldown after failure; the 60-second recovery attempt is an explicit exception to the normal successful-refresh TTL. Avoid nested/unbounded retries and retry storms from the browser.
- **Public HTTP rate limit:** independent from caching; use `express-rate-limit`, configure it to allow normal frontend polling, and reject excessive requests with HTTP 429. Do not permit cache bypass or forced remote refresh via query parameters or UI controls.

An in-memory cache is shared within the sole backend process, not across replicas. Restarting the web process clears its cache. Do not introduce distributed caching or persistence.

## 8. REST API and shared data contracts

MVP endpoints:

| Method | Path | Behavior |
| --- | --- | --- |
| GET | `/api/v1/dashboard` | Aggregated, sanitized dashboard snapshot; partial data permitted. |
| GET | `/api/v1/health` | Local application health only; never initiates FTPS requests or exposes credentials or upstream details. |

Return JSON. Use 200 for a usable snapshot, including partial or stale data; use 503 when no usable dashboard data can be provided, with a consistent sanitized error contract. Use 429 for rate limiting and suitable 5xx responses for unexpected internal failures. Prevent caching of dashboard responses by intermediaries or browsers outside the intended TanStack Query behavior (e.g. `Cache-Control: no-store`).

Define runtime Zod schemas in the shared workspace and infer TypeScript types. Raw integration schemas remain server-only. The following is illustrative, to be finalized after PoC, not a claim about upstream field names or types:

```ts
type DataSnapshot<T> = {
  data: T | null;
  fetchedAt: string | null;
  sourceUpdatedAt: string | null;
  expiresAt: string | null;
  status: 'fresh' | 'stale' | 'unavailable';
};

type Player = {
  name: string;
  position: { x: number; y: number; z?: number } | null;
  zombieKills: number | null;
  hoursSurvived: number | null;
  skills: Record<string, number> | null;
};
```

Use independently tracked sections such as `sessions`, `playerStats` (or per-player freshness information), `serverStatus`, `gameVersion`, `startup`, `mods`, and `world`. Exact contract structure should follow PoC evidence, not speculative fields. Include only fields needed by the UI. Do not publish usernames or account identifiers to facilitate joins; perform joins on the server.

Use ISO 8601 timestamps in the public API. `fetchedAt` is the last successful retrieval; `sourceUpdatedAt` is the actual observation or source modification time when known; `expiresAt` describes cache expiry, not evidence that a historical source is current. A newly fetched old metadata file may still be stale. If source freshness cannot be established, communicate that uncertainty. Never invent a timezone for ambiguous source timestamps; confirm its interpretation or mark it unknown.

## 9. Frontend and accessibility

Implement a single responsive React page in English. Use Tailwind CSS and semantic HTML. No router is needed initially.

Display server summary cards, a connected-player count, character cards with coordinates, zombie kills and survival time, expandable skill details, configured mods, and synchronization/source timestamps. Display uptime based on verified startup time; it may be formatted locally without querying G-Portal every second.

Use TanStack Query for the dashboard query, with a 60-second refetch interval while the document is visible. Disable background interval polling; use sensible revalidation on return to the page and reconnect, and bounded/disabled automatic retries as appropriate. Backend cache rules remain authoritative regardless of frontend behavior. Validate the public response against the shared contract and handle non-2xx responses.

UI states:

- Loading with no prior snapshot.
- Fresh section data.
- Stale data with the last successful observation time.
- Unavailable sections, without hiding otherwise usable sections.
- Confirmed zero connected players (distinct from unavailable player information).
- Last observed connected players if the latest list is stale; clearly not live or an offline roster.
- Initial connection error and subsequent refresh error without unnecessarily clearing usable data.

Use native accessible disclosure controls or an accessible button/panel pattern for skill details. Provide keyboard support, visible focus, sufficient contrast, semantic headings and readable labels. Do not rely on color alone to distinguish statuses. A restrained survival-themed design is optional; do not add a component library or animation package solely for visual polish.

## 10. Security and configuration

The site is publicly accessible without authentication by design. It is read-only **at the HTTP interface**; the internal FTPS protocol necessarily writes request files. No public administrative action is allowed.

- Confirm players agree to publishing character names, coordinates and statistics. Never publish account usernames, Steam IDs, IP addresses, passwords, private configuration values or raw upstream responses.
- Keep FTPS credentials on the backend only. Use environment configuration; never put secrets into Vite public variables, shared packages, source code, committed logs or fixtures.
- Require TLS with verified server identity for FTPS, including protected data transfers. Serve the public app via HTTPS. If certificate trust requires configuration, resolve it properly; never use `rejectUnauthorized: false`.
- Use least-privilege FTPS credentials if the host supports them. Only backend-defined paths, commands and read-only mod endpoints are allowed. No arbitrary file reads, directory listings exposed via HTTP, path traversal, mod commands or forced saves.
- Use Helmet, a suitable HTTP rate limiter, sanitized error responses and minimal logging. Configure proxy trust only for the actual deployment topology, not indiscriminately. Bound input/response sizes, transfer times and polling duration.
- Ignore real `.env` files and sensitive diagnostic output in Git. Provide `.env.example` with placeholders only. Do not include real host details in public examples unless explicitly approved.
- Validate configuration at startup with Zod; fail clearly on invalid live-mode settings. Provide an explicit mock mode that can start with no real FTPS credentials and never accidentally fall through to live connections.

Candidate configuration names: `PORT`, `DATA_MODE`, `FTPS_HOST`, `FTPS_PORT`, `FTPS_USER`, `FTPS_PASSWORD`, `FTPS_TLS_MODE`, `ZOMBOID_LUA_DIR`, `ZOMBOID_SERVER_INI_PATH`, `ZOMBOID_SAVEMETA_PATH`, `DYNAMIC_TTL_MS`, `STATIC_TTL_MS`, `RETRY_COOLDOWN_MS`, and bounded connection/transaction timeout settings. Names and remote paths may be refined during implementation; never invent real values.

## 11. Testing and quality

Use Vitest for unit and integration tests. Prefer deterministic fixtures, fake clocks and injectable mock integrations. Do not require a running G-Portal server for routine automated tests.

Critical coverage:

- Cache hits, expiry, independent TTLs, concurrency/single-flight, stale fallback, cooldown and cold-cache failures.
- Queue serialization, unique IDs, safe publication, response correlation, timeouts, cleanup scope, and lock handling on unresolved transactions.
- Malformed/partial responses, upstream errors, missing timestamps, old metadata, unknown version, and zero-versus-unknown player count.
- Player/session aggregation, absence of offline players after a successful refresh, identity mismatches, missing stats and partial failures.
- HTTP contracts, rate limiting, local-only health endpoint, public data sanitization and mock mode with remote connections disabled.
- Frontend loading, empty, stale, partial and error behavior; expandable skill details and basic accessibility checks. Add a frontend testing library only when approved and useful.
- Production build, shared-package resolution, static asset serving and API routing.

Before completing implementation milestones, run relevant tests, lint and type checks. Use meaningful test assertions rather than an arbitrary coverage percentage. Document known limitations. Never claim that tests ran if they did not.

## 12. Development and deployment

Development: Vite frontend and Express backend run as separate local processes. Configure the Vite development proxy for `/api` so the browser uses relative API URLs.

Production: build the shared package, frontend and backend in dependency order. Express serves the generated React static assets and `/api/v1/*` routes under the same public origin. Ensure missing API paths return API errors, never the HTML application fallback. Run one persistent Node.js process with environment-based configuration. HTTPS may terminate at the hosting platform or a correctly configured reverse proxy.

Hosting is undecided. Verify support for a persistent process and outbound FTPS control and passive data connections. Avoid serverless and autoscaling for the MVP because the cache and queue coordination are process-local.

Add CI/CD after repeatable build, lint, type-check and test commands exist. Docker and browser-based E2E tooling are optional later steps, not setup prerequisites. Document local mock-mode setup so reviewers can run the portfolio project without game-server credentials.

## 13. Implementation roadmap and gates

| Phase | Deliverable | Completion gate |
| --- | --- | --- |
| 0 — PoC | FTPS/JSON API terminal script and evidence report | Maintainer reviews real source compatibility, data availability and safe queue behavior. |
| 1 — Setup | npm workspaces, strict TypeScript, minimal ESLint, Vitest and build/dev scripts | Workspace resolution and checks pass. No Prettier. |
| 2 — Backend MVP | Providers, cache, schemas, public routes, mock mode and security | Critical tests pass; bounded read-only live integration verified with permission. |
| 3 — Frontend MVP | Single-page React dashboard | Mock and approved live data render correctly, including partial, stale and empty states. |
| 4 — Production readiness | Reproducible build, deployment documentation, security review and CI when ready | Same-origin app works; secrets are absent from public artifacts; maintainer approves deployment. |
| 5 — Interactive map | Separate future specification | Verify Build 42 map imagery/tiles, usage rights and coordinate mapping before choosing a map library. Leaflet with a custom planar CRS is a candidate, not a current dependency. |

Historical statistics, persistence, additional world information (e.g. game time or season) and offline-player tracking require separate decisions and are not automatic follow-up work.

## 14. Codex working instructions

This specification is the agreed project direction. Current authorization is to begin **Phase 0 only** when requested by the maintainer.

- Read this file before implementation. Do not generate the entire application in one pass.
- Work incrementally, make small reviewable changes, and stop at each phase gate. Present results, trade-offs, changed files, checks run and outstanding blockers to the maintainer.
- Prefer KISS, YAGNI, cohesive modules and explicit data boundaries. Do not add speculative abstractions, unused features or dependencies.
- Preserve the selected stack, including ESLint and the exclusion of Prettier. If an official scaffolding template introduces an unapproved tool, omit it or remove it deliberately.
- Ask for approval before adding dependencies, altering architecture, expanding public fields, changing the live game server or proceeding to the next phase. Never guess credentials, server paths, response schemas or successful runtime behavior.
- Protect secrets and player privacy, and maintain a public read-only HTTP interface. Never invoke administrative mod endpoints even for convenience or tests on the live server.
- Keep the implementation understandable for the maintainer; explain non-obvious decisions and avoid unnecessary generated boilerplate.
- Update the project documentation when an approved decision changes. Keep verified facts distinct from assumptions and proposals.

## 15. References and unresolved decisions

- Original project brief: `Dashboard PZ.pdf` (provided by the maintainer). It identifies candidate G-Portal files, their sample metadata, database paths, the proposed FTPS access and the initial dashboard/map roadmap.
- Upstream mod documentation: <https://github.com/RoboJanus/zomboid-json-api>. Review the actual installed revision rather than relying solely on an evolving README.
- FTPS client: <https://github.com/patrickjuchli/basic-ftp>.

The architecture and scope are agreed. The exact game/mod versions, actual remote paths, upstream response schemas, paused-world behavior, metadata freshness, queue coordination, connection deadlines, hosting provider and final visual layout remain to be verified or refined. The defaults and illustrative contracts in this document are implementation starting points, not evidence that the live integration works.
