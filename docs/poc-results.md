# Project Zomboid integration findings

The November 25, 2026 occupied-player observation completed the PoC. The live tests established that the mod processed a single-producer batch in both empty and occupied worlds and that the dashboard could match a connected character to their stats. A November 26 follow-up identified the exact version and the ready timestamp used for restart and uptime. G-Portal's world metadata update cadence remains unknown.

## Initial offline probe

At the PoC stage, `npm ci`, `npm run typecheck`, `npm test` (then two tests) and `npm run poc` passed with Node 24.0.2 and npm 11.3.0. The default probe uses inline synthetic inputs and opens zero FTP sessions. It inspected the following INI settings.

```ini
Mods=DemoA;DemoB
WorkshopItems=100
```

The probe reported two configured mods and one Workshop item. Missing settings produce null, empty settings produce zero, and duplicate settings fail. JSON inspection confirms only a complete object root. The synthetic startup and world objects provide no evidence about actual fields or timestamps.

## Transport observations, November 23–24, 2026

On November 23 the configured endpoint answered the explicit FTPS upgrade command (`AUTH TLS`) with FTP 502 before authentication.

On November 24, G-Portal support confirmed that this instance supports only plain FTP. The maintainer approved that transport. With `FTPS_TLS_MODE=none`, the probe authenticated and listed 29 entries, including 17 directories, in one session lasting 1,810 ms. The listing probe (`--list`) printed only aggregate counts. Its optional `--live-read` mode uses the configured transport, a five-second socket timeout, a 30-second deadline and a one-MiB limit for each of three operator-configured paths. Both live modes require approval. See the [transport configuration](../PROJECT_SPEC.md#6-security-and-configuration).

## Read-only source inspection, November 24, 2026

The candidate paths resolved relative to the FTP login directory. The probe inspected the five files below in memory. It performed no remote writes and read no databases, logs or player response files.

| Source | Observed format and evidence | Update behavior |
| --- | --- | --- |
| Server/servertest.ini | Text key/value settings. Mods and WorkshopItems each contained six semicolon-separated entries, including the JSON API mod and its documented Workshop ID. PauseEmpty was true. | Configuration snapshot. Loaded revision and edit cadence remain unknown. |
| Server/servertest_SandboxVars.lua | Lua configuration specified a JSON API polling interval of 2 seconds. | The empty- and occupied-world observations below provide measured response times. |
| gportal_zomboid_savemeta.json | Under active.stats, build was the string B42, worldVersion was 251, exploredCells was 699, and modified was the string 2026-11-20T10:50:26.409136. | Source date predates inspection and has no timezone. Refresh cadence and current exploration count remain unknown. Neither version field establishes the running game version. |
| Lua/jsonapi-resp-init.json | 44-byte JSON object with status and numeric timestamp. Interpreted as epoch milliseconds, the timestamp is 2026-11-24T05:10:47.970Z. | The November 26 follow-up correlated a later marker with the server's listening log entry. |
| Lua/jsonapi-queue.json | Two bytes. A second read confirmed an empty JSON array. No other response or JSON API artifact was visible besides the startup marker and queue. | These observations establish neither exclusive ownership nor safe replacement under concurrent access. |

Directory listings supplied no parsed modification timestamps and separate FTP modification-time queries yielded no usable timestamps for these files. Comparison of metadata source time against file modification time remains open.

### Controlled test preflight, November 24, 2026

Read the installed Build 42 Workshop dispatcher and the three requested handlers under item 3727256572. Dispatcher SHA-256: `7c91d378aeb91c77e8a11fb97a44f4b481c4eab53ece22b363ae2c81275c5190`. These are source observations. No batch was published.

The dispatcher matches adjacent string fields in the order id, path, then scans the entire batch for string arguments and passes them to each handler. Use a top-level username string with value all after the playerstats path. The argument is effectively shared across this batch. The installed sessions and status handlers ignore it. The dispatcher clears nonempty input to an empty array before invoking handlers. Queue emptiness alone therefore cannot establish that prior handlers have finished.

The installed sources predict a success envelope with a numeric millisecond timestamp. Sessions returns playerCount and players with username, name, x and y. Name can fall back to the account username, which requires a privacy check before publishing character names. Status returns playerCount and serverName. All-player statistics returns an object containing a players array. Empty arrays are valid. The mod registers its polling callback on OnTickEvenPaused.

The probe stopped before staging until the maintainer could confirm that it was the sole external writer. An idle-queue read leaves time for another producer to submit work before the upload.

### FTP replacement preflight with exclusive producer confirmed

The maintainer confirmed this probe was the sole external queue producer for the test window. In the Lua directory the probe checked two UUID-derived temporary names for collisions, uploaded distinct test contents, and requested a rename of the staged file over the existing test target. The server returned FTP 550 during the rename operation. Both test files were subsequently deleted successfully. The shared queue was untouched.

The failed rename ruled out the proposed replacement procedure on this host. The FTP reply did not identify the underlying server policy. The maintainer then approved the direct-upload test described below.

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

Using the backend schedule in effect on November 25, the running Express application produced fresh snapshots at 08:41:24.367 and 08:46:24.776 UTC, 300.409 seconds apart. Both reported one connected character with matched stats and 42 skills, six configured mods, six Workshop IDs and 699 explored cells. Both API responses matched the public schema, including the set of returned fields. The current dashboard uses separate intervals for watched syncs, idle syncs and browser cache reads. [Current refresh settings](../README.md#live-refresh)

In Chrome, the character name, X/Y coordinates, zombie kills, survival hours and all 42 skill levels and XP values matched the live snapshot. The native skill disclosure opened and displayed its table. The displayed mods, Workshop IDs, build B42 and world source date also matched. The world source timestamp was 2026-11-20T10:50:26.409136 with no timezone supplied. The observed session supplied no Z coordinate. This comparison predates the positive-XP display filter added in commit `42da054`.

## Version and startup evidence, November 26, 2026

The game reported `42.22.2` in both the console and debug logs. The JSON API ready marker was `2026-11-26T05:10:44.839Z`, three milliseconds after the game logged that it was listening. This correlation supports using the marker as the time the game became ready. Commit `a176fff` records the observation and implements the dashboard fields.

The backend reads the version from the first 64 KiB of the console log and caches it for that ready marker. It derives uptime in whole seconds from the marker to the timestamp in a successful mod status response. The host's world metadata follows a separate clock. Its update cadence and the relationship between its source date and the FTP file modification time remain unverified.

## World exploration follow-up, December 10, 2026

The maintainer opened **Save Backups** in the G-Portal panel without starting a backup and then saw the dashboard count rise from 699 to 898 explored cells. The observation records the sequence of events. The host’s automatic refresh schedule and any other update triggers remain unknown.

With the dashboard’s default reference total of 4,065 cells, the later count corresponds to **22.1%** under **Map explored (est.)**. [Metric definition](../PROJECT_SPEC.md#configuration-and-metadata)

## Death records, December 15, 2026

A read-only inspection found 31 distinct dated death entries across five accounts in the retained perk logs. The account field matched private usernames. The logs supplied survival hours and death times but no public character names or zombie kill counts. The installed playerstats handler used only online players. Both the active and backup player databases had six multiplayer rows, all marked alive. Older names in save backups alone cannot establish deaths.

Four startup backups retained a dashboard sighting of **Giamoco Poretti** at 2026-12-11T22:52:15.392Z with **4,126 zombie kills** and 1,866.3 hours survived. The same account’s December 14 perk log recorded death at 18:20:50.076 server time after 1,872 hours. A later sighting belonged to another character. The maintainer confirmed that dashboard updates had stopped before the death and supplied the final count of **4,303 zombie kills**. The leaderboard uses that correction. The backups establish only the earlier count.

A read-only check ran the new reader against the host and simulated migration, alternate-copy verification and restart in memory. All four current sightings remained and the recovered score appeared once in first place. The check made no remote writes or mod requests. [Death matching and limits](../PROJECT_SPEC.md#death-records)
