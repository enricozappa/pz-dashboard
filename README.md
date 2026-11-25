# Project Zomboid server dashboard

A read-only dashboard for a Build 42 server. One Express process refreshes an in-memory snapshot at startup and every five minutes. The React page reads the snapshot every minute while visible. Any number of visitors can read the same observation.

## Run locally

Use Node.js 24 LTS and npm from the repository root.

```sh
npm ci
npm run build
npm start
```

Open [the local dashboard](http://localhost:3000). Both development and production-style starts default to mock mode, even when a real `.env` exists. The mock uses the sanitized occupied-session fixtures and synthetic configuration and world metadata.

For hot reload, run `npm run dev:server` and `npm run dev:client` in separate terminals. Open the local URL printed by Vite. Its `/api` proxy targets port 3000. Express serves the built client directly after `npm run build`. The `PORT` environment variable overrides the Express listening port.

## Live operation

For an approved live run, use one persistent backend process with exclusive ownership of the mod request file. Keep the existing root `.env` private. The backend reads `FTPS_HOST`, `FTPS_PORT`, `FTPS_USER`, `FTPS_PASSWORD` and `FTPS_TLS_MODE`. This G-Portal host requires `FTPS_TLS_MODE=none`. Plain FTP exposes credentials and payloads in transit. Explicit FTPS on another host uses certificate verification. Public hosting requires HTTPS at the public boundary.

This cooperative PvE dashboard shows every connected character with their character name, coordinates, zombie kills, hours survived, skills, levels and XP when available. The backend uses account identifiers privately to match statistics. A missing or identifying character name appears as **Unknown character**. Steam names and IDs, server account usernames, IP addresses and private settings stay out of the public snapshot.

With the dashboard as the sole queue producer, start live mode for this G-Portal instance with `FTPS_TLS_MODE=none npm start -- --live`. The per-run override preserves the saved transport setting. It contacts the game host immediately. For an explicit FTPS host, use `npm start -- --live` with its verified settings. Ordinary starts and tests use no FTP. Keep the source workspaces and the fixture files with the client build when running Express.

The backend checks the idle queue, uploads one fixed read-only batch and polls its response paths for up to 30 seconds. Transfers have a five-second socket timeout, a 45-second connection deadline, and a one-MiB cap per downloaded source (4 KiB for the queue). A busy queue or unresolved response defers new publication. The next cycle checks late responses by their original IDs. After a process interruption, reconcile any outstanding batch before starting a new live producer. Never clear the shared queue to force a refresh.

If the page shows **Dashboard unavailable**, check the backend terminal. A connection or login failure with `explicit FTPS, FTP 502` matches this host’s rejection of the TLS upgrade. Stop that instance and use the G-Portal command above. FTP 530 indicates a login rejection. After the first successful refresh, reload the page to see the snapshot immediately or wait for its next one-minute check.

The Node terminal logs each sync in UTC, from the startup or scheduled trigger through the elapsed time and freshness of each dashboard section. In live mode it also logs FTP connection attempts, batch submissions, and skipped or unresolved batches.

## Public observations

- `GET /api/v1/dashboard` returns a validated snapshot, including partial results. Until any section succeeds, it returns a sanitized 503.
- `GET /api/v1/health` reports local process health. Both endpoints read local state.
- Sessions establish count and membership. A confirmed empty roster clears prior characters. A failed read retains the last observed roster with its retrieval time. Statistics require a unique account and character-name match. A valid stats response with no match leaves that character’s stats unavailable.
- Only verified status responses establish that the game server was online. An upstream failure leaves the previous status stale or unavailable. The reported metadata build and explored-cell source date are displayed separately from exact game version. Exact version, restart time and uptime remain unavailable pending verification.

## Local verification

```sh
npm run typecheck
npm run lint
npm test
npm run build
```

The tests use fixtures, simulated queue files, fake timers and a loopback HTTP listener. Historical integration evidence and sanitized fixtures are in [the PoC findings](docs/poc-results.md).

<details>
<summary>Header artwork</summary>

The [local WebP](apps/client/kentucky-road.webp) was created with built-in ImageGen using this prompt.

> Wide cinematic rural Kentucky landscape for a Project Zomboid server dashboard header. Faded olive-green and muted cream two-ink woodcut illustration on charcoal, fine etched lines and subtle grain. An abandoned 1990s rural roadside, pines, telephone poles and an elevated water tower grouped on the right. Dark quiet tree silhouettes to the left for overlaid text. Long horizontal composition, no lettering, no UI, no people.

</details>
