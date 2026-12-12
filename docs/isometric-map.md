# Isometric world map

The dashboard draws Knox Country's roads, water, railways and building footprints over the game's woodland overview. The vector features use the installed game's paper-map colors from `media/lua/client/ISUI/Maps/ISMapDefinitions.lua`. The legend below the map groups the dots under **Player** and the colored squares under **Buildings** on the next row. The map places each player marker at the center of the X/Y square reported by the game and each town dot at the game's label coordinates. The sessions feed supplies horizontal position only, so all markers appear on the ground map.

## Use the world map

Run `npm run build` from the repository root. Start one Node service with `npm start` for the mock preview or `npm start -- --live` for the configured game server. Both serve the same prebuilt map from the first startup.

**World map** opens by default. On mobile it appears directly after **Players** with a taller view and larger player markers. On desktop it spans both columns beneath **Players** and **Server & world**. Select its heading to collapse or reopen it. The whole-map view displays one pre-rendered terrain image (about 400 kB). At district scale the browser switches to visible vector polygons over a woodland image (about 207 kB). Both views plot the current roster and saved sightings independently. Green markers show connected players. Red markers show last-seen positions. Select one to see when the player was last observed, or find the player under **Last seen** in the **Center on** menu. The mock preview places 12 connected and 8 previously seen survivors across the 12 towns.

In live mode, the backend also records positions during idle syncs. When you return to the map, the markers can show sightings collected while every dashboard tab was hidden or closed. A player who moved between observations appears at their last observed square. [Dashboard refresh settings](../README.md#live-refresh)

Choose **Whole map** to see the 12 city and town locations. Each dot stays at the game's coordinates as you pan and zoom. Names move around nearby player markers and other labels. On narrow screens, zoom in to reveal names that would otherwise overlap.

Click or tap a marker to see the character’s name beside it. If several markers overlap where you tap, their names and coordinates appear below the map. Click empty map space or press Escape while a marker has focus to dismiss the names. Keyboard users can tab to a visible marker and press Enter or Space.

Drag with the mouse or one finger to pan. The mouse wheel zooms around the pointer, and a two-finger pinch zooms around the point between your fingers. The + and − buttons zoom around the center. At either zoom limit, further wheel input in the same direction scrolls the page. A drag, wheel zoom or pinch switches to **Free view**, which stays in place as player positions update. Use **Center on** to follow a character again or choose **Whole map** to see all of Knox Country.

## What the host supplied

On November 28, 2026, a read-only FTP inspection found a single configured map entry, `Muldraugh, KY`. The installed mod's `sessions.lua` emits `math.floor(p:getX())` and `math.floor(p:getY())` and omits Z. The backend validates those integers and passes them through. The November 25 occupied-player observation had the same fields. [Integration findings](poc-results.md#occupied-admin-session-observation-november-25-2026)

Two XML files from `media/maps/Muldraugh, KY/` provided independent geometry for the registration check.

| File | Bytes | SHA-256 |
| --- | ---: | --- |
| `worldmap.xml` | 6,090,117 | `41f0ff9a52766746abcf76531fa5b1cb48cd09dc26073e3c17cd077f23c6c452` |
| `streets.xml` | 307,928 | `af02b646f166cdbd3e47d37589701d845463b777668ac1088cb40f87e2140310` |

The first file contains 1,152 XML cells with 9,584 building features, 3,369 highway features, 577 water features and 217 railway features. The second contains 1,098 street records with centerlines in absolute game coordinates. The host also lists a separate forest layer. The 1,152 XML cells group the features drawn on the map. **Map explored (est.)** uses G-Portal’s reported explored cells and a separately configured reference total, which defaults to 4,065. The metadata supplies only a count, so it cannot identify explored locations on the map. [Exploration metric](../PROJECT_SPEC.md#configuration-and-metadata)

On November 29, a read-only inspection of `worldmap-annotations.lua` in that same directory identified 12 `text-town` records. Their coordinates are absolute game positions. For example, the game labels West Point at (11654, 6864) and Louisville at (13077, 2238). The converter packages their English names, coordinates and relative label scales. [The Indie Stone’s map annotation notes](https://theindiestone.com/forums/topic/85775-42110-unstable-released/)

## Update the base map

The converter reads `worldmap.xml` for terrain, uses `streets.xml` to check road alignment and reads `worldmap-annotations.lua` for town labels. The resulting asset is committed as `apps/client/knox-country.json`. The converter keeps the filled polygons and interior rings from those four layers and records the source categories of roads and buildings. Thin line features, interiors and changes made during play are outside this base layer.

If an update changes the Knox Country map, copy the matching `worldmap.xml`, `streets.xml`, `worldmap-annotations.lua` and `forest.pyramid.zip` into a local directory. From the repository root, check the new road alignment against the control points below. Running the converter with just the directory prints the registration results.

```sh
node --import tsx scripts/poc/map-geometry.ts "/path/to/media/maps/Muldraugh, KY"
```

Once the alignment is verified, write the replacement asset and rebuild the dashboard. The converter reads one map directory per run. A Workshop map that adds or overrides cells needs its geometry and cell placement accounted for before using the resulting asset.

```sh
node --import tsx scripts/poc/map-geometry.ts "/path/to/media/maps/Muldraugh, KY" apps/client/knox-country.json
python3 scripts/poc/map-rasters.py "/path/to/media/maps/Muldraugh, KY" apps/client
npm run build
```

The offline exporter uses the matching `forest.pyramid.zip`, the generated `knox-country.json` and the client's `map-colors.css`. It uses Python 3 and FFmpeg with librsvg and WebP support to bake the two images. Normal builds use the committed images. Both cover (0, 0) to (19,800, 15,900) in game squares. Forest detail comes from level 3 of the game's pyramid at eight squares per pixel. The overview samples the terrain every six squares. At close zoom roads and buildings use their original vector outlines.

## Coordinate registration

1. Convert each polygon vertex to game coordinates with `worldX = cellX * 300 + localX` and `worldY = cellY * 300 + localY`. This scale is specific to the observed world-map XML. Build 42's lot and save formats use a different cell size. [pzmap vector extractor](https://github.com/m-de-graaff/pzmap/blob/main/scripts/build-map-data.mjs) · [pzmap2dzi coordinate systems](https://github.com/cff29546/pzmap2dzi/blob/main/docs/designs/engine.md)
2. The roster already contains absolute squares. Place a marker at `(x + 0.5, y + 0.5)` to represent the center of the reported square.
3. Project both positions and geometry with the same transform. With arbitrary origin and zoom, `u = X - Y` and `v = (X + Y) / 2` produce a 2:1 diamond. Increasing X moves down-right and increasing Y moves down-left. Apply pan and zoom to both layers together. For example, the center of square (10961, 6684) projects to (4277, 8823). This projection uses the ground footprint even when the character's floor is unknown.

For the paper-map update, the local geometry and street XML files matched both server hashes above. Removing only the new feature categories from the generated JSON reproduced the previous parsed asset exactly, including all 1,152 cell origins, 13,721 polygon paths and 12 town annotations. The forest uses the same isometric transform as the cells and does not participate in camera bounds or marker placement.

For each street record, take the midpoint of its first segment, floor both components just as the mod does, then test the center of that square against the highway polygons in its XML cell (even–odd containment including holes). With 300 squares per XML cell, **1,080 of 1,098** centers fall inside mapped roads. Repeating the same test with 256 gives **10 of 1,098**. The 18 misses limit what this comparison establishes about individual road outlines.

| Street record | Test square X | Test square Y | Center inside mapped road |
| --- | ---: | ---: | --- |
| Oak St | 10961 | 6684 | Yes |
| Station St | 6531 | 5342 | Yes |
| Cavalry Road | 1019 | 9094 | Yes |
| KY-163 | 10910 | 12324 | Yes |
| Old Sulphur St | 12298 | 1298 | Yes |

In Chrome, the original two mock squares (10961, 6684) and (10961, 6712) projected to (4277, 8823) and (4249, 8837). Both marker centers passed a point-in-fill test against the actual rendered road paths using their screen transforms. The preview also passed checks for selecting the second character, zooming, switching to the whole map, fitting a 390-pixel viewport, and rendering stale, confirmed-empty and unavailable rosters.

## Which existing project fits?

| Approach | Fit for this dashboard |
| --- | --- |
| Self-host the server's vector geometry | Best fit for the requested map. The pzmap project demonstrates this extraction from the game's XML. The same-origin dashboard can draw it with native browser graphics and overlay its existing roster. No new runtime service or tile-provider traffic is necessary. [pzmap](https://github.com/m-de-graaff/pzmap) |
| Render the textured game world with pzmap2dzi | Feasible when actual sprites, roofs or floor layers matter. Render the same build and map set offline, host the resulting tile pyramid, and read that render's origin, square size and downsampling from its metadata. The vector transform alone does not register an arbitrary tile set. One published B42 map reports more than 18 GB of tiles. [pzmap2dzi](https://github.com/cff29546/pzmap2dzi) · [pzmap tile metadata reader](https://github.com/m-de-graaff/pzmap/blob/main/src/data/tilesource.ts) · [B42 map storage example](https://github.com/userbig/pzmap) |
| Link to a community viewer | A coordinate link can open an existing viewer at one location. Embedding it would couple the dashboard to that host's framing policy, map revision and marker interface. A published viewer does not establish permission to hotlink its tiles. [pzmap share links](https://github.com/m-de-graaff/pzmap#features) |

The Indie Stone's terms cover non-commercial fan uses, attribution and third-party material. Use their prominent game credit for game-derived assets. A renderer's code licence covers its code. Check separate permissions for any Workshop map or third-party tiles before distributing them. [The Indie Stone terms, §§2.1–2.3](https://projectzomboid.com/blog/support/terms-conditions/)

## Accuracy in use

Roster markers represent the most recent sessions observation. Each red marker uses the coordinates and timestamp of that player’s own latest sighting. The refresh interval, player movement between observations, missing Z and changes to the world since the base map was made each limit what the map can show. The current roster contract already distinguishes fresh, retained and unavailable data. A fresh empty roster clears the connected markers and keeps saved sightings visible. When a snapshot read fails, retained positions should be labelled with the last observation time. Use only public character names.

The control points validate the horizontal map registration against the host's street data. An end-to-end check would have a connected volunteer stand on a recognizable square and compare the next scheduled roster with that location. That on-site check remains open. Future map updates or Workshop overrides need their own geometry and control-point checks.
