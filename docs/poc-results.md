# Phase 0 findings

**Current status, November 25, 2026.** The proof of concept is complete. The direct-upload and occupied admin-session observations below supersede the earlier pending items for publication, paused-world processing, membership and statistics. Exact game version, restart/uptime verification and world metadata freshness remain open. The earlier entries preserve the sequence of observations.

## Local evidence

With Node 24.0.2 and npm 11.3.0, `npm ci`, `npm run typecheck`, `npm test` (two tests), and `npm run poc` passed. The default probe uses inline synthetic inputs and opens zero FTPS sessions. Example INI input:

```ini
Mods=DemoA;DemoB
WorkshopItems=100
```

The probe reported two configured mods and one Workshop item. Missing settings produce null, empty settings produce zero, and duplicate settings fail. JSON inspection confirms only a complete object root. The synthetic startup and world objects provide no evidence about actual fields or timestamps.

## Live evidence pending

The optional `--live-read` mode requires explicit approval before execution. It reads the three operator-configured candidate paths sequentially over one verified FTPS control session. It uses a five-second socket timeout, a thirty-second cycle deadline, and a one-MiB limit per source. It reports completed source reads and byte counts and stops at the first failure. Live connectivity, protected transfers, path permissions, failure handling and performance still require measurement.

| Open question | Evidence needed |
| --- | --- |
| Mod and game compatibility | Installed mod revision, exact running build, correlated status, sessions and playerstats responses |
| Membership and statistics | Occupied and empty snapshots, character identity, coordinates, units and skill fields |
| Paused world | Queue consumption and timing while empty with PauseEmpty enabled |
| Startup, metadata and version | Marker before and after approved restart, metadata modified time versus file time, exploredCells semantics, current version source |
| Queue safety | Exclusive writer, empty and absent states, temporary upload and rename semantics, partial and late responses, safe cleanup |

Queue publication remains unimplemented pending evidence of safe ownership and publication. The next controlled observation is an approved read of the three candidate files with confirmed paths and TLS settings. Queue staging and restart each require separate coordination. Phase 1 awaits maintainer review.

## Authorized directory listing attempt

On 2026-11-23 the configured endpoint answered the explicit FTPS upgrade command (AUTH TLS) with FTP 502. The failure occurred before authentication. Certificate verification, protected data transfer, and directory contents remain unverified. No remote files were changed. Confirm the explicit-FTPS endpoint and port in the hosting panel before retrying.

Run `npm run poc -- --list` for the listing probe. The server-side configuration loader uses Node's built-in environment file support. Successful listing output contains aggregate counts only.

## Standard FTP listing, November 24, 2026

G-Portal support confirmed encrypted FTP is unavailable for this instance. The maintainer approved the plaintext transport described in PROJECT_SPEC.md section 6.1. With a per-command FTPS_TLS_MODE=none override, the probe authenticated and listed the login directory in one session. It returned 29 entries, including 17 directories, in 1,810 ms total. Only aggregate counts were printed. The probe stopped after the listing. File access, source schemas and queue behavior remain unverified.

## Read-only source inspection, November 24, 2026

The candidate paths resolved relative to the FTP login directory. The probe inspected the five files below in memory. It performed no remote writes and read no databases, logs or player response files.

| Source | Observed format and evidence | Update behavior |
| --- | --- | --- |
| Server/servertest.ini | Text key/value settings. Mods and WorkshopItems each contained six semicolon-separated entries, including the JSON API mod and its documented Workshop ID. PauseEmpty was true. | Configuration snapshot. Loaded revision and edit cadence remain unknown. |
| Server/servertest_SandboxVars.lua | Lua configuration specified a JSON API polling interval of 2 seconds. | Configured interval only. Actual processing with an active or paused world remains unmeasured. |
| gportal_zomboid_savemeta.json | Under active.stats, build was the string B42, worldVersion was 251, exploredCells was 699, and modified was the string 2026-11-20T10:50:26.409136. | Source date predates inspection and has no timezone. Refresh cadence and current exploration count remain unknown. Neither version field establishes the running game version. |
| Lua/jsonapi-resp-init.json | 44-byte JSON object with status and numeric timestamp. Interpreted as epoch milliseconds, the timestamp is 2026-11-24T05:10:47.970Z. | Upstream describes a startup marker. Regeneration on restart and uptime remain unverified. |
| Lua/jsonapi-queue.json | Two bytes. A second read confirmed an empty JSON array. No other response or JSON API artifact was visible besides the startup marker and queue. | These observations establish neither exclusive ownership nor safe replacement under concurrent access. |

Directory listings supplied no parsed modification timestamps and separate FTP modification-time queries yielded no usable timestamps for these files. Comparison of metadata source time against file modification time remains open.

### Proposed queue test, pending approval

The [upstream README](https://github.com/RoboJanus/zomboid-json-api/blob/HEAD/README.md) documents a shared JSON array and one timestamped response file per request. Its generic table describes an args object, while its playerstats example places username at the top level. Inspect the installed revision or its matching source to settle argument placement and clearing semantics before staging a batch.

1. Confirm the installed revision, exact game build, sole queue writer and an agreed test window. Verify temporary upload and rename semantics in an isolated test location with permission. Stop if publishing over the mod's verified idle queue cannot be coordinated safely.
2. Under one process-wide lock, recheck the queue and abort on pending or ambiguous content. Assign separate UUIDs to sessions, status and playerstats (username all). Stage once to a unique temporary path and publish using the verified rename procedure.
3. Poll only the three UUID-specific response paths, initially every two seconds with a proposed 30-second deadline. Correlate by filename, validate complete success/error envelopes and timestamps, and record sanitized shapes, duration, bytes and operation counts. Keep partial results independent. On timeout, reconcile late files and queue state before retrying.
4. With players connected, verify character names, X/Y, any Z, count consistency, kills, survival-time units and skill levels. Match stats privately by account and character identity. Repeat in an agreed empty window with PauseEmpty enabled. Record a confirmed empty result separately from a paused-world timeout.
5. Verify consumption and remove only test-owned artifacts under the approved cleanup scope. Preserve the startup marker. Restart-based validation needs separate coordination.

No runtime endpoint has been exercised. Phase 0 remains open.

### Controlled test preflight, November 24, 2026

Read the installed Build 42 Workshop dispatcher and the three requested handlers under item 3727256572. Dispatcher SHA-256: `7c91d378aeb91c77e8a11fb97a44f4b481c4eab53ece22b363ae2c81275c5190`. These are source observations. No batch was published.

The dispatcher matches adjacent string fields in the order id, path, then scans the entire batch for string arguments and passes them to each handler. Use a top-level username string with value all after the playerstats path. The argument is effectively shared across this batch. The installed sessions and status handlers ignore it. The dispatcher clears nonempty input to an empty array before invoking handlers. Queue emptiness alone therefore cannot establish that prior handlers have finished.

The installed sources predict a success envelope with a numeric millisecond timestamp. Sessions returns playerCount and players with username, name, x and y. Name can fall back to the account username, which requires a privacy check before publishing character names. Status returns playerCount and serverName. All-player statistics returns an object containing a players array. Empty arrays are valid. The mod registers its polling callback on OnTickEvenPaused. Live paused-world responses and timings remain unmeasured.

Publication stopped before staging. The maintainer authorized this test, but sole external writer status for the test window has not been confirmed. A read immediately before rename cannot prevent another producer from publishing between those operations. Atomic replace semantics for this FTP host also remain unverified. Once exclusivity is established, evaluate rename-over-existing with disposable test-owned files, verify server-side atomicity, then recheck the shared queue immediately before any authorized publication. Stop if atomicity remains uncertain. There are no artifacts from this test to clean up.

### FTP replacement preflight with exclusive producer confirmed

The maintainer confirmed this probe was the sole external queue producer for the test window. In the Lua directory the probe checked two UUID-derived temporary names for collisions, uploaded distinct test contents, and requested a rename of the staged file over the existing test target. The server returned FTP 550 during the rename operation. Both test files were subsequently deleted successfully. The shared queue was untouched.

This result blocks publication over the existing idle queue on the tested connection. The numeric reply does not identify the underlying permission or server policy. Deleting the queue first or uploading directly into it would invalidate the publication safety condition. No endpoint requests were submitted, so paused-world behavior, empty response schemas and timings remain unverified. Phase 0 remains open pending a supported atomic replacement mechanism.

### Direct upload and empty-world result (supersedes the rename gate)

The maintainer approved direct upload with one exclusive producer. The installed dispatcher skips empty input, clears other input to [] before scanning it, and matches only complete quoted ID/path pairs. For this fixed 211-byte batch, a truncated prefix can lose requests or invoke a subset of the three read-only handlers. If the username argument is incomplete, playerstats may report an application error inside a success envelope. No prefix supplies an administrative path or arbitrary filename. Handler calls are protected by Lua pcall. This assessment covers truncation of this controlled payload. No malformed requests were deliberately sent.

The probe confirmed the queue contained exactly [] immediately before one upload. All three UUID-specific files contained valid success envelopes with numeric timestamps on the first poll after a two-second wait. Times below include transfer and sequential observation from the start of upload.

| Endpoint | Sanitized response payload | Observed after | Envelope bytes |
| --- | --- | ---: | ---: |
| sessions | playerCount 0, players [] | 2,288 ms | 88 |
| status | playerCount 0, serverName string (value withheld) | 2,404 ms | 101 |
| playerstats | players [] | 2,525 ms | 72 |

One authenticated session, one batch upload, three response reads, three owned response deletions, and two queue reads. The final queue contained []. No requests remained unresolved. This verifies empty-world operation with PauseEmpty configured true for this observation. The script in scripts/poc/batch.ts is a live probe for approved test windows only. No offline data or raw identities were retained.

At this point, occupied-player data and identity matching had yet to be observed. Exact game version, startup marker regeneration, and world metadata freshness remained open.

### Occupied admin-session observation, November 25, 2026

The maintainer reported being connected as admin. One controlled batch returned one sessions row, one status player and one playerstats row. Exactly one stats row matched the session by username and name. The character name differed from the account name. This observation is consistent with the admin being included; the responses do not establish the player's role or a general admin visibility rule.

All three envelopes passed validation: timestamp was a JSON integer, status was the string success, and response was an object.

| Endpoint | Observed response schema | First observed after upload |
| --- | --- | ---: |
| sessions | playerCount (integer), players (array). Each observed row had username and name (strings), x and y (integers). No z field. | 2,240 ms |
| status | playerCount (integer), serverName (string). | 2,328 ms |
| playerstats | players (array). The row had username and name (strings), zombieKills (integer), hoursSurvived (finite number), and skills (object keyed by skill name). All 42 skill entries had level (integer) and xp (finite number). Fitness was present. | 2,431 ms |

Use username only inside the backend, with character name as a cross-check. The values matched in this single batch. Character identity across reconnects and the accuracy of game-reported values were not tested. The installed source obtains hoursSurvived from getHoursSurvived().

Sanitized example envelopes: [sessions](fixtures/admin-session/sessions.json), [status](fixtures/admin-session/status.json), [playerstats](fixtures/admin-session/playerstats.json). All timestamps, identities, positions, server names and gameplay values are synthetic. The stats example includes one representative skill for brevity.

All responses were present on the first poll. Only the three test-owned responses were deleted; the queue returned to []. No second batch was submitted.

## Live dashboard validation, November 25, 2026

The running Express application produced fresh snapshots at 08:41:24.367 and 08:46:24.776 UTC, 300.409 seconds apart. Both reported one connected character with matched stats and 42 skills, six configured mods, six Workshop IDs and 699 explored cells. Both API responses matched the public schema, including the set of returned fields.

In Chrome, the character name, X/Y coordinates, zombie kills, survival hours and all 42 skill levels and XP values matched the live snapshot. The native skill disclosure opened and displayed its table. The displayed mods, Workshop IDs, build B42 and world source date also matched. The world source timestamp was 2026-11-20T10:50:26.409136 with no timezone supplied. The observed session supplied no Z coordinate. Exact running version, restart and uptime remain unverified.
