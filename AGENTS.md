# Project instructions

Read the [project specification](PROJECT_SPEC.md) and [PoC results](docs/poc-results.md) before implementation. The November 25 occupied-player observation completed the PoC. The November 26 follow-up records the evidence for the exact game version and ready timestamp. Reuse the probe, verified schemas and sanitized fixtures. Write code, documentation and the interface in English.

Whenever you update `README.md`, update the corresponding section of `PROJECT_SPEC.md` in the same change. Keep the README concise and the specification consistent with it.

Keep one npm workspace repository with a React/Vite/Tailwind/TanStack Query client, an Express backend and shared public Zod contracts. Use strict TypeScript, ESLint, Vitest, tsx and the root lockfile.

One backend process owns the refresh schedule, the shared mod queue, credentials and the latest snapshot in memory. Visible watch connections enable regular backend syncs. Start the idle timer when the watch connection count reaches zero, including at startup. Cancel it on the first visible connection and keep its countdown private to the backend. Both timers share the same in-flight sync guard. Configure watched syncs, idle syncs and browser cache reads with `BACKEND_REFRESH_SECONDS`, `IDLE_REFRESH_SECONDS` and `BROWSER_REFRESH_SECONDS` in the root `.env`. The frontend displays the configured watched sync interval as static text and uses watch events to pick up completed syncs. HTTP reads serve cached observations. Follow sections 4–6 of the spec for transport, queue ownership, validation and privacy.

Use the backend logger for idle timer transitions and errors. Emit one message per transition. Use yellow when the idle timer starts, green when a viewer stops it, and the default color when shutdown stops it. Log backend errors in red and preserve plain text by default for redirected output. [Backend log messages](README.md#backend-logs)

Persist live last-seen records only in the two dashboard-owned FTP files documented in section 6. Use the existing live sync connection and verify each alternate copy before reusing the previous one. Mock history stays in memory.

Publish the gameplay fields of every connected character. Apply the positive-XP skill filter in the client. Keep account usernames, Steam names and IDs, IP addresses and private configuration out of public records. Use “Unknown character” when the character name is missing or would reveal an identifier. Preserve partial results and distinguish stale, unavailable and confirmed empty observations.

Proceed autonomously with ordinary local implementation and offline verification. Run type checking, lint, tests and the build. Ask before significant architecture changes, dependencies outside the approved stack, destructive changes, unapproved remote operations or production deployment. Use fixtures for routine tests.
