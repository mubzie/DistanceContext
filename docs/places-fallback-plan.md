# South-West places fallback + live places reliability — implementation plan

Hand-off plan for an implementation agent. Scope: make **By Distance** work reliably in the six South-West states — **Lagos, Ogun, Oyo, Osun, Ondo, Ekiti** — without depending on the public Overpass API, and put the live places path behind a server proxy with caching and backoff. **The map theme fix is explicitly out of scope.**

Line references are pre-change anchors; trust names over line numbers.

## Context and evidence

- A user in **Sagamu, Ogun** set the location manually, typed **5 km**, and got `Nearby search timed out. You can still enter a distance or choose By Route.` The map showed only the 5 km radius ring around Sagamu and no route/context.
- The location was correct. The failure is the nearby-places data path: the app fetches the public Overpass API **client-side**, in three widening stages (10/25/50 km), with a 7 s per-endpoint and 15 s total timeout ([useNearbyPlaces.js:9-15](src/hooks/useNearbyPlaces.js#L9-L15)).
- Public Overpass has no SLA and is regularly overloaded in 2026 (429/502/load shedding). Production use is explicitly discouraged.
- The app’s only non-live fallback is the curated Lagos data. The state gate now correctly keeps Lagos context out of Ogun ([useDistanceContext.js:92-103](src/hooks/useDistanceContext.js#L92-L103)), which removed the accidental fallback that used to hide the Overpass timeout there.
- The distance mode needs at least two named nearby places to form a route pair. Without places there is no route, no map overlay, and only the radius ring. The error copy “you can still enter a distance” is therefore misleading ([useNearbyPlaces.js:315-326](src/hooks/useNearbyPlaces.js#L315-L326)).
- The app already has a curated Lagos list; `Sagamu`, `Ota`, `Ijebu-Ode` are in it ([lagosPlaces.js:62-64](src/data/lagosPlaces.js#L62-L64)). The regional list needs to cover all six states and be filtered locally.

## Goals

- **By Distance works offline in the six South-West states**: a static places dataset provides named towns/neighbourhoods so a 5 km input in Sagamu produces a route and context, even when Overpass is down.
- **Live data becomes enrichment**, not a hard dependency: a server-side `/api/places` proxy with a single reliable upstream, a cache, backoff, and a longer timeout.
- **Lagos landmarks stay Lagos-only**; the regional static places serve all six states.
- **No blocking “Nearby search timed out”** when the static data can fill in; use a subtle notice and offer By Route.
- **No layout or map changes**; mobile stays as-is, and the map theme is not touched.

## Non-goals

- The map theme fix.
- Static data outside the six South-West states; other states remain live/route-only in this pass.
- Committing to a paid provider. Evaluate one only if the proxy + static fallback is insufficient.
- Changing the location-accuracy logic, route mode, anchors, Lagos landmark data, map components, or the mobile layout.
- A general-purpose places database or full Nigeria coverage.

## Decisions

| Decision | Value |
| --- | --- |
| Static region | **Lagos, Ogun, Oyo, Osun, Ondo, Ekiti** |
| State codes | `NG-LA`, `NG-OG`, `NG-OY`, `NG-OS`, `NG-ON`, `NG-EK` |
| Static source (recommended) | GeoNames Nigeria populated places, filtered to the six states (`CC BY 4.0`) |
| Alternative source | Geofabrik Nigeria OSM extract (`ODbL`), same output schema |
| Static merge | Live results first, then static places within **50 km**, nearest **30**; dedupe by name |
| Static trigger | Always available for the six states; used as a supplement and as the fallback when live fails |
| Lagos landmarks | Only when `stateCode === "NG-LA"` and within the existing 50 km radius |
| Other five states | Static places, but **no** Lagos landmarks |
| Live path | Client calls `/api/places`; no direct public Overpass from the browser |
| Proxy | Server-side, one upstream, cache 12–24 h by rounded coordinates, 30 s backoff on 429, descriptive User-Agent |
| Failure UX | Static fills in → small “saved places” notice; no static (outside the six) → existing error + **Use By Route** |
| Map theme | Out of scope |

## Region data

| State | ISO code | Capital |
| --- | --- | --- |
| Lagos | `NG-LA` | Ikeja |
| Ogun | `NG-OG` | Abeokuta |
| Oyo | `NG-OY` | Ibadan |
| Osun | `NG-OS` | Osogbo |
| Ondo | `NG-ON` | Akure |
| Ekiti | `NG-EK` | Ado-Ekiti |

The app already receives `ISO3166-2-lvl4` from Nominatim (`regionFromAddress`) and stores `locationRegion.stateCode` ([useDistanceContext.js:76](src/hooks/useDistanceContext.js#L76)). The static filter uses that code; when the state is still unknown (reverse in flight), fall back to proximity.

## Tasks

### Task 1 — Build the South-West places dataset (P0)

**Goal:** a checked-in, license-attributed JSON of named places in the six states.

1. Add `scripts/build-southwest-places.mjs` (Node ESM):
   - Download or accept `NG.zip` from GeoNames and `admin1CodesASCII.txt`.
   - Resolve the six state admin1 codes **by name** from `admin1CodesASCII.txt`; do not hardcode uncertain numeric codes.
   - Read `NG.txt`; keep feature class `P` and codes `PPLC`, `PPLA`, `PPLA2`, `PPLA3`, `PPLA4`, `PPL`, `PPLX`; drop abandoned sections (`PPLQ`, `PPLW`).
   - Map feature code → `placeType`: `PPLC/PPLA` → `city`; `PPLA2/PPLA3/PPLA4` → `town`; `PPL` → `village`; `PPLX` → `neighbourhood`.
   - Parse finite lat/lng; keep the state name and ISO state code; dedupe by normalized name + 3-decimal coordinates; sort by state, population, name.
   - Write `src/data/southWestPlaces.json` with:
     ```json
     { "id": "geonameid", "name": "Sagamu", "lat": 6.8477, "lng": 3.6441,
       "placeType": "town", "state": "Ogun", "stateCode": "NG-OG", "population": 0 }
     ```
   - Print counts per state and the output size.
2. Add `"build:places": "node scripts/build-southwest-places.mjs"` to `package.json`; commit the generated JSON so runtime has no network dependency.
3. Add `src/data/southWestPlaces.test.js`:
   - dataset exists and has more than 500 places;
   - every entry has one of the six `stateCode` values;
   - each state capital is present (Ikeja, Abeokuta, Ibadan, Osogbo, Akure, Ado-Ekiti);
   - ids/names are unique (name uniqueness per state is enough);
   - coordinates are finite and inside Nigeria/South-West bounds;
   - every `placeType` is one of the four allowed values.
4. Add attribution: `Readme` or `src/data/README.md` names GeoNames, `CC BY 4.0`, and the export date; keep OSM attribution for the map/Overpass.

**Acceptance:** `npm run build:places` reproduces the JSON deterministically; the test passes; the file is under ~1.5 MB; the six states and capitals are present; no runtime download.

**Note:** If the team prefers ODbL/OSM consistency, use a Geofabrik Nigeria extract with `osmium`/`pyrosm`, state boundaries, and the same schema. Do not mix licenses in one file without attribution.

### Task 2 — Static places hook + context wiring (P0)

**Goal:** distance mode forms local pairs from the static set when live data is missing.

1. Add `src/utils/staticPlaces.js` (pure):
   ```js
   export const SOUTH_WEST_STATE_CODES = ["NG-LA", "NG-OG", "NG-OY", "NG-OS", "NG-ON", "NG-EK"];
   export function nearestStaticPlaces(places, location, { stateCode = null, radiusKm = 50, limit = 30 } = {}) {
       // filter by state when known, otherwise by proximity; finite coords; sort by distance;
       // return the nearest `limit` within `radiusKm`.
   }
   ```
   Add `src/utils/staticPlaces.test.js`: Sagamu returns Sagamu/Iperu/Ilisan-type neighbours; state filtering; radius; limit; null location; outside-region returns empty.
2. Add `src/hooks/useSouthWestPlaces.js`:
   - Lazy `import("../data/southWestPlaces.json")` once; keep it in module state.
   - Derive the static list from `activeLocation` and `locationRegion?.stateCode` using `nearestStaticPlaces`.
   - Return `{ places, loading }`; no network.
3. Wire it into `src/hooks/useDistanceContext.js`:
   - `const { places: staticPlaces, loading: staticPlacesLoading } = useSouthWestPlaces(activeLocation, locationRegion?.stateCode);`
   - Reuse/rename the existing `useCuratedFallback` as a Lagos-only flag, `useLagosCurated` (`stateCode === "NG-LA"` and within 50 km).
   - `nearbyPlaces = mergePlaceLists(remotePlaces ?? [], staticPlaces, useLagosCurated ? LAGOS_PLACES : [])` — live first, then static regional, then the curated Lagos set for Lagos only.
   - Keep the static list active for the six state codes; when the state is unknown, allow proximity-based static places only if the nearest result is within the radius.
   - If the static import is still loading and live has no places, keep the existing places skeleton; do not show the timeout.
4. Split the Lagos gate from the regional fallback:
   - `useLagosCurated` is the Lagos-only flag for **landmarks** and the curated Lagos list.
   - `landmarkFrames` only uses `useLagosCurated`; the other five states never get Lagos landmarks.
   - The curated `LAGOS_PLACES` stays for Lagos autocomplete/curation; the static regional list is not state-gated to Lagos.
5. Decide fallback semantics:
   - If `remotePlaces` has usable places, merge the static set as a supplement (the app already merges curated Lagos places this way).
   - If the live request errors/times out and the static set has local places, set `placesFallback = true` and suppress the blocking `placesError`; the app shows the normal distance UI plus a small notice.
   - If there are no static places (outside the six states) and the live fails, keep the existing `placesError` and the By Route path.
6. Do not change `useNearbyPlaces`’ live fetch in this task; the static layer sits in the context.

**Acceptance:**
- Manual `Sagamu` + 5 km: the nearby list contains local static places; a pair is matched; the map shows a route; no blocking timeout error.
- Manual `Abeokuta`, `Ibadan`, `Osogbo`, `Akure`, `Ado-Ekiti` each get local static places.
- Lagos still gets the curated Lagos/landmark framing; no Lagos landmarks appear in Ogun/Oyo/Osun/Ondo/Ekiti.
- Outside the six states with live failure: existing error + By Route; no static data.

### Task 3 — Place-status notice and By Route action (P0)

**Goal:** no dead-end “enter a distance” advice; make the fallback explicit and the alternative obvious.

In `src/components/DistanceInput.jsx`:
1. If `placesFallback` is true (static/curated fallback used because live failed), render a compact notice instead of the destructive error:
   - “Live nearby search is unavailable. Showing saved places.”
   - Keep a `Retry` action that calls `retryPlaces`.
2. If there is no fallback and `placesError` is set, keep the error but replace “You can still enter a distance” with a clear action:
   - “Nearby search is unavailable. Use By Route or retry.”
   - Add a **Use By Route** button that calls `setMode("route")` (the prop already exists) and closes any search UI.
3. Keep the existing `Retry` behavior; add backoff copy if the proxy returns 429 (“busy, try again in a moment”).
4. Mobile constraints: the notice/action row uses `flex-wrap`, `min-w-0`, `text-xs` for the notice; no fixed heights; the existing 40vh map and map chrome are untouched; no map theme changes.
5. Do not remove the manual location bar or the Refresh/Change actions.

**Acceptance:** Sagamu + 5 km shows a route with a subtle “saved places” notice (if live failed) and no blocking error; outside the six states, the error offers Use By Route; 320/390 px wrap without horizontal overflow.

### Task 4 — Server-side places proxy (P1)

**Goal:** the browser stops calling public Overpass directly; one server path owns caching, backoff, and timeouts.

1. Add `api/places.js` (Vercel function) and a matching dev middleware in `vite.config.js` (follow the existing geocode proxy pattern):
   - `GET /api/places?lat=…&lng=…&radius=10000`
   - Validate finite lat/lng and a bounded radius.
   - Build **one** Overpass query: `nwr` (or `node`) with `place=city/town/suburb/village/neighbourhood` plus the existing feature tags; `out center` if `nwr`; limit ~100; a single 10–15 km request (a second 25 km request only if the first returns fewer than two usable places).
   - Send a descriptive `User-Agent` (e.g. `DistanceContext/1.0 (contact)`), `Accept: application/json`.
   - Timeout 12–15 s; on 429/502 retry once after the `Retry-After` or 30 s; never blind-retry.
   - Return the Overpass JSON shape the client already normalizes, or a normalized `{ places: [...] }`; keep the contract stable.
   - Cache: `Cache-Control: public, s-maxage=86400, stale-while-revalidate=604800`; round the cache key to 3 decimals (~100 m) in the URL; the CDN does the rest.
2. Replace `fetchOverpass`/`buildQuery` in `src/hooks/useNearbyPlaces.js` with a `fetch("/api/places?...")` call. Keep the local `normalizeElements`/ranking and the 12 h localStorage cache.
3. Keep the client timeout at ~15 s, but the static fallback means a live timeout no longer blocks the UI.
4. Dev: the Vite middleware proxies the same query to the same upstream; production uses `api/places.js`.
5. Vercel note: a Hobby function’s duration may be shorter than the upstream timeout. Keep the query small and the static fallback in place; if the proxy needs 20 s+, use a VPS/Edge function or a managed provider in Task 5.

**Acceptance:** the browser’s network tab shows `/api/places`, never `overpass-api.de`; repeated requests within the cache window do not hit upstream; a 429 is backed off, not retried immediately; a proxy failure falls back to the static list; the client still renders places.

**Query changes:** if `nwr` is used, `out center` is required; update `normalizeElements` to read `el.center?.lat/lon` with `el.lat/lon` as fallback; test coordinates for nodes and ways. The static dataset makes correctness less dependent on this.

### Task 5 — Choose the live upstream (P1/P2 decision)

**Goal:** decide whether the proxy should use the public Overpass, a managed instance, a self-hosted instance, or a commercial places API.

Evaluate with a short written decision (no code commitment in this task if the static + proxy is enough):

| Option | Fit |
| --- | --- |
| Public Overpass via proxy | Free; still no SLA; acceptable only as the initial upstream with the static fallback |
| Managed Overpass (overpass.ch, Geofabrik managed, Overspan) | OSM query compatibility; free/small tiers; low ops |
| Self-hosted Overpass (VPS + Geofabrik Nigeria extract, daily diffs) | Full control; ~$5–10/month VPS; import/maintenance |
| Geoapify Places | OSM-based POI API; free tier ~3,000 credits/day; paid from ~$59/month; low ops; categories map to the app’s place types |
| Mapbox Search/Places | Free tiers; pay-as-you-go; POIs |
| Google Places | Free monthly SKU caps; expensive at detail tiers; caching/terms restrictions; not first choice |

Recommended path: **static fallback + `/api/places` proxy first**; if live data must be reliable, use a **managed Overpass** (lowest ops, OSM-compatible) or **Geoapify** (lowest ops, POI-shaped); self-host only if you want OSM query control. Do not start with Google.

The proxy must abstract the upstream so the client contract never changes.

### Task 6 — Tests, mobile pass, and rollout (P0)

- `npm test`: new `southWestPlaces.test.js`, `staticPlaces.test.js`; existing suite green.
- `npm run build`.
- `npm run build:places` reproduces the JSON.
- Manual matrix:
  - Sagamu (Ogun) + 5 km → static pair, route, map overlay, no blocking error.
  - Abeokuta, Ibadan, Osogbo, Akure, Ado-Ekiti + 5 km → static pair/context.
  - Lagos + 5 km → curated Lagos places and landmarks still present.
  - Outside the six states (e.g. Abuja) with live failure → existing error + Use By Route; no static places.
  - Proxy: `/api/places` cache, 429 backoff, static fallback.
  - Mobile 320/390 px: notice/action wrap; location bar unchanged; map 40vh unchanged; no theme change.
- Commit split:
  1. `feat: add South-West places dataset and tests`
  2. `feat: use regional static places as the nearby fallback`
  3. `fix: replace the nearby timeout dead-end with saved places and By Route`
  4. `feat: proxy nearby places with cache and backoff`
  5. `docs: record the live places provider decision` (if Task 5 is done)

**Primary acceptance:** the exact reported case — manual Sagamu, 5 km — produces a route and context instead of a timed-out ring, with no Lagos context.

## Out of scope

- The map theme fix.
- Static data outside the six South-West states.
- A paid provider commitment (evaluate; the static + proxy is the first pass).
- Changes to location accuracy, route mode, anchors, Lagos landmarks, map overlay, map components, or the 40vh mobile layout.
- Removing the state gate for Lagos landmarks.
