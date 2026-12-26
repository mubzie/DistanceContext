# Location accuracy + Lagos-context fix — implementation plan

Hand-off plan for an implementation agent. The goal is to stop presenting a **50 km network guess as an exact location**, keep the app honest when the browser cannot do better, and stop applying Lagos-only context to users outside Lagos State — without changing the map layout or crowding the mobile view.

Line references are pre-change anchors; trust function names over line numbers.

## Evidence this plan is based on

- The browser returned `latitude 6.6, longitude 3.29, accuracy 50000` — a network/IP fix centred in Alimosho with a **50 km radius**, not a GPS fix.
- The app sent that point to Nominatim and got `display_name: "Alimosho, Lagos State, Nigeria"`, then used it as if it were exact.
- The user is in **Ogun State**, not Lagos. Google Maps on the phone is correct because the Maps app has precise location and uses GPS/fused location; the browser page receives whatever the browser's geolocation provider exposes (network/approximate in this case).
- A 50 km accuracy is inside the app's **50 km Lagos fallback radius**, so even a correct Ogun location near the border (Ota ≈ 24 km, Ifo ≈ 32 km, Sagamu ≈ 38 km from Lagos centre) would still get Lagos places and Lagos landmarks.

## What is actually wrong

1. **No accuracy gate.** `useGeolocation` accepts any `accuracyMeters` and marks it ready. A 50 km fix is treated as a location.
2. **First fix wins.** One `getCurrentPosition`, `maximumAge: 60000`, retry only on timeout, no watch/refinement, no refresh button once a fix exists. A coarse fix sticks for the session.
3. **Accuracy is hidden.** The bar only warns above 1500 m, and shows a confident "GPS" badge for a 1.4 km error.
4. **Reverse geocoding is city/LGA-level.** Both proxies use Nominatim `zoom=10`; the label is the LGA (`Alimosho`, `Eti Osa`) rather than the neighbourhood. The manual search name is then overwritten by the reverse result of the same coordinates.
5. **Lagos fallback is distance-only.** `useCuratedFallback` checks only "within 50 km of Lagos centre", so Ogun border towns qualify and the app merges Lagos places + landmarks.
6. **No refresh/region awareness.** A tab opened in Lagos can keep that fix after travelling; the app never distinguishes Lagos State from Ogun State.

## Goals

- Reject unusable fixes (accuracy > 2 km) for context and the map dot, and explain why instead of showing a false precise location.
- Show the real accuracy in the location bar (`±50 km`, `±1.2 km`, `GPS`), with a manual fallback.
- Refine a coarse fix for a few seconds and keep the best accuracy; allow an explicit refresh.
- Name the area at neighbourhood level (`zoom=14` + address fields), preserve a manually searched name, and cancel stale reverse results.
- Only use Lagos places/landmarks when the location is actually in Lagos State (and within the existing 50 km radius), so Ogun users get Ogun context.
- Leave the layout, map height, map chrome, and existing UI states untouched.

## Non-goals

- Making the browser return GPS. If the OS/browser gives a 50 km network fix, no frontend code can conjure a precise one. The app must detect and explain it.
- An accuracy circle on the map (a possible later enhancement).
- Persisting a manual location across reloads.
- A map picker for manual location.
- Changing route/distance/anchor calculations, Overpass/OSRM behaviour, or the Lagos landmark data.
- New dependencies or a new map control.

## Decisions

| Decision | Value |
| --- | --- |
| Hard unusable threshold | `MAX_USABLE_ACCURACY_M = 2000` |
| "Good" accuracy | `<= 500 m` (`WARN_ACCURACY_M`) |
| Stop refining early | `<= 200 m` (`GOOD_ACCURACY_M`) |
| Refinement window | `LOCATION_SETTLE_MS = 10000` |
| Refresh when visible and stale | after `5 min` (`LOCATION_REFRESH_AFTER_MS`) |
| Reverse geocode zoom | `14`, with `addressdetails=1` |
| Lagos gate | `stateCode === "NG-LA"` **and** `distance <= 50 km` |
| Unknown region | curated fallback **off** (safe default; live places still work) |
| Null accuracy from a GPS fix | usable, badge `GPS` (spec normally supplies accuracy; do not block) |
| Manual location | always usable, no reverse lookup, name/state from the search result |

The app treats an unusable fix as **no usable location**: `activeLocation = null`, no user dot, no places fetch, no Lagos landmarks. The location bar still shows an "Approximate location" state with the accuracy, Retry, and Set manually.

## UI contract (mobile-first)

All changes live in the existing location bar area of `src/components/DistanceInput.jsx` (rendered around [DistanceInput.jsx:340](src/components/DistanceInput.jsx#L340)) and the places-status message. **Do not touch the map panel, the 40vh mobile map, the map action row, the map overlay, or the tabs.**

### States

| State | Condition | Location bar |
| --- | --- | --- |
| Loading | status idle/locating, no fix | Existing spinner + "Detecting your location…" |
| Search | `showLocationSearch` | Existing search panel (unchanged) |
| Error | `locationError`, no fix | Existing error + Try again / Set manually |
| Unusable | a fix exists but `accuracy > 2000` | **New**: "Approximate location" + `±50 km` badge + one warning line + Retry / Set manually |
| Usable, warning | `500 < accuracy <= 2000` | Existing row + accuracy badge `±1.2 km` + Refresh / Change |
| Usable, good | `accuracy <= 500` | Existing row + `GPS` badge + Refresh / Change |
| Manual | `locationSource === "manual"` | Existing row + `Manual` badge + Refresh / Change |

The unusable state is **not** an error state; use muted text, not destructive colour. Do not show a location name in that state — there isn't a trustworthy one.

### Layout rules (required)

- Keep the bar inside the scrollable left panel. Do not set a fixed height or width on it; growth is fine.
- Normal row: `flex w-full flex-wrap items-center justify-between gap-2`. Name: `min-w-0 flex-1 truncate`. Badge and action group: `shrink-0`. Use `flex-wrap` on the action group so a 320 px screen drops actions to a second line instead of overflowing.
- Unusable state: `flex w-full flex-col gap-1.5 text-sm`; row 1 has icon + "Approximate location" + `±50 km`; row 2 is `text-xs leading-5 text-muted-foreground`; row 3 is `flex flex-wrap items-center gap-3` with the two text actions.
- Keep copy short enough to wrap on two lines at 320 px:
  - "Your browser only knows your location to within 50 km." (use the formatted accuracy)
  - "Enable precise location or set it manually."
- Use the existing `textActionClasses` / `iconActionClasses`, `Badge`-like pill styles, and `RefreshCw` icon already imported in the file. Do not introduce new colours or a new modal/toast.
- Add `aria-label="Refresh location"` to the refresh action (it contains the visible word "Refresh"); mark the icon `aria-hidden="true"`. Keep "Change" and "Set manually" labels.
- Do not add `aria-live` to the bar; the existing map status region is enough and repeated announcements would be noisy.
- The "Choose your location to see local context." message in the places section stays; the approximate bar above explains why.

### Map behaviour

- Pass `userLocation = null` and `activeLocation = null` when the fix is unusable. The map keeps its neutral/route view; no Alimosho dot, no Lagos ring.
- If a route is already active, it stays; no camera change.
- Do not add an accuracy circle or a new map banner. The existing "Set your location to begin" banner covers the empty state.
- Manual location restores the normal dot and ring.

## Tasks

### Task 1 — Pure location helpers (P0)

New `src/utils/location.js` with tests in `src/utils/location.test.js`:

```js
export const MAX_USABLE_ACCURACY_M = 2000;
export const WARN_ACCURACY_M = 500;
export const GOOD_ACCURACY_M = 200;

export function isUsableLocation(location) {
    if (!location) return false;
    if (location.source === "manual") return true;
    if (location.accuracyMeters == null) return true; // browser omitted accuracy
    return location.accuracyMeters <= MAX_USABLE_ACCURACY_M;
}

export function formatAccuracy(meters) {
    if (meters == null) return "";
    if (meters >= 1000) {
        const km = meters / 1000;
        return `±${Number.isInteger(km) ? km : km.toFixed(1)} km`;
    }
    return `±${Math.round(meters)} m`;
}

export function pickLocationLabel({ address, displayName }) {
    const a = address ?? {};
    return (
        a.neighbourhood ||
        a.suburb ||
        a.village ||
        a.hamlet ||
        a.city_district ||
        a.town ||
        a.city ||
        a.county ||
        displayName?.split(",")[0]?.trim() ||
        ""
    );
}

export function regionFromAddress(address) {
    const a = address ?? {};
    return {
        state: a.state ?? null,
        stateCode: a["ISO3166-2-lvl4"] ?? null,
    };
}

export function shouldUseLagosFallback({ state, stateCode, distanceKm }) {
    const inLagos = stateCode === "NG-LA" || state === "Lagos State";
    return inLagos && Number.isFinite(distanceKm) && distanceKm <= 50;
}
```

Tests: thresholds (50 km unusable, 1.2 km usable, null accuracy usable, no location unusable), label order (village beats city, fallback to display name), region extraction, Lagos gate (NG-LA true, NG-OG false, unknown false).

### Task 2 — Geolocation quality (P0)

Rework `src/hooks/useGeolocation.js`:

1. Keep the secure-context and `geolocation in navigator` guards.
2. Replace the single `getCurrentPosition` + timeout retry with a short **best-fix watch**:
   - `watchPosition` with `enableHighAccuracy: true`, `maximumAge: 0`, `timeout: 10000`.
   - Keep the first fix immediately (so the UI isn't blank) and update only when `coords.accuracy` is better.
   - Stop early at `accuracy <= GOOD_ACCURACY_M`, otherwise stop after `LOCATION_SETTLE_MS`.
   - If `watchPosition` is unavailable, fall back to `getCurrentPosition`.
   - If no fix arrives within the window, keep the existing timeout error copy.
3. Track `lastFixAt`; clear the watch/timer on unmount, on `setManualLocation`, and on every new `requestLocation`.
4. Add `visibilitychange` refresh: when the tab becomes visible, the source is GPS, the status is ready, and `Date.now() - lastFixAt > LOCATION_REFRESH_AFTER_MS`, call `requestLocation`. Never do this when the source is manual.
5. Return the existing fields plus `refining` (watch still open) if useful; do not change the consumer contract in a breaking way.

Acceptance: a 50 km first fix is stored with its accuracy, the watch keeps looking for up to 10 s, a later 30 m fix replaces it, and the component sees the best fix. Manual selection cancels the watch.

### Task 3 — Usable location + region in the context hook (P0)

In `src/hooks/useDistanceContext.js`:

1. Derive `locationUsable = isUsableLocation(geoLocation)`; `activeLocation = locationUsable ? geoLocation : null`.
2. `hasLocation = Boolean(activeLocation)`. Keep the raw `geoLocation` for the search viewbox: `handleLocationSearch` should use `geoLocation ?? activeLocation` for `locationViewbox`, so manual search is biased to the region even when the fix is unusable.
3. Add `locationRegion` state (`{state, stateCode}`):
   - Manual search: set it from the forward-geocode result.
   - GPS: set it from the reverse-geocode result.
   - Clear it when the location clears or changes source.
4. Change the reverse-name effect:
   - If `locationSource === "manual"`, do not reverse; keep the name/region from `handleLocationSearch`.
   - Otherwise call `reverseGeocode` with an `AbortController`; ignore results after cleanup. Set `locationName` and `locationRegion` from the response; on failure use the coordinates fallback and leave the region null.
5. Expose `locationUsable`, `locationRegion`, and `accuracyMeters` to `DistanceInput`.
6. Do not fetch places for an unusable fix (activeLocation is already null, so `useNearbyPlaces` stays idle).

Acceptance: the 50 km fix produces `activeLocation = null`, `hasLocation = false`, no reverse call, no places fetch, no map dot; the bar receives the accuracy and source. A manual `Ota` search produces a usable location with `stateCode: "NG-OG"` and the searched name.

### Task 4 — Location bar UI (P0)

Update `src/components/DistanceInput.jsx` only:

1. Add the **unusable** branch after the loading and search branches, and before the error branch. Render it when `locationSource === "gps" && !locationUsable`, so a missing/errored fix still uses the existing states. It receives `locationUsable`, `accuracyMeters`, `locationSource`, `requestLocation`, and the search opener.
2. Add the accuracy badge in the normal branch: `Manual`; `GPS` for `<= 500 m`; `formatAccuracy` otherwise. Do not show "Approx. GPS".
3. Add a `Refresh` text action (RefreshCw + "Refresh") next to `Change` in the normal branch, calling `requestLocation`; `aria-label="Refresh location"` with the icon `aria-hidden="true"`. If space is tight at 320 px, the action group wraps; do not shrink the tap target below the existing text actions.
4. Keep the search panel and error branch unchanged.
5. Keep `renderPlacesStatus()`'s `!hasLocation` copy as is; the approximate bar is the explanation.
6. Mobile rules from the UI contract: `min-w-0`, `truncate`, `shrink-0`, `flex-wrap`, no fixed sizes, warning wraps to two lines at 320 px.

Acceptance:
- 50 km fix: bar reads "Approximate location" + `±50 km` + the warning + Retry/Set manually; no Lagos name; no layout overflow at 320/390 px; the map has no dot.
- 1.2 km fix: normal bar with `±1.2 km`, Refresh/Change.
- 12 m fix: `GPS`.
- Manual: `Ota` + `Manual`.
- All existing loading/error/search states still render exactly once and don't stack.

### Task 5 — Reverse geocoding precision (P1)

1. Change `zoom` from `10` to `14` and add `addressdetails=1` in **both**:
   - `api/geocode.js` (Vercel function)
   - `vite.config.js` (dev proxy)
2. Extend `src/utils/geocode.js`:
   - `reverseGeocode` returns `{ name, lat, lng, state, stateCode }`, using `pickLocationLabel` and `regionFromAddress` from Task 1. Keep the coordinate fallback name.
   - `geocodeCandidates` maps `state`/`stateCode` from `r.address`.
   - `forwardGeocode` keeps returning the top candidate; `handleLocationSearch` reads its state.
3. Add `state: "Lagos State"`, `stateCode: "NG-LA"` to the Lagos entry in `src/data/knownLocations.js`, and return both from `findKnownLocation` (it currently returns a fixed subset).
4. Fix the fallback coordinate label to use S/W hemispheres (small, avoids a wrong label outside Nigeria).
5. Tests for the pure label/region helpers are in Task 1; no network tests.

Acceptance: Ikeja coordinates return "Alausa" (village) rather than "Ikeja"; Ota returns Ota in Ogun State; a manually searched name is not overwritten; a stale reverse response cannot replace a newer name.

### Task 6 — Lagos fallback gate (P0 for Ogun)

In `src/hooks/useDistanceContext.js`:

1. Replace the distance-only `useCuratedFallback` with `shouldUseLagosFallback({ state: locationRegion?.state, stateCode: locationRegion?.stateCode, distanceKm })` from Task 1.
2. The existing 50 km radius stays (preserves current Lagos coverage); the state code must be `NG-LA`. Unknown region means false.
3. This automatically gates `nearbyPlaces` (curated merge), `placesFallback`, `landmarkFrames`, and the Lagos landmarks.
4. Ogun manual/GPS: live Overpass places only, no curated Lagos places, no Lagos landmarks. If Overpass fails, show the real places error — do not fall back to Lagos.
5. Lagos manual/GPS: current behaviour preserved (state NG-LA + within 50 km).
6. Update the comment to explain the state gate.

Acceptance:
- Manual `Ota`: name Ota, state Ogun, map dot at Ota, live Ogun places, **no** Third Mainland/Eko/Ikorodu landmarks in the ladder, no Lagos curated suggestions.
- Manual `Ikeja`: state Lagos, curated places + landmarks still appear.
- 50 km fix: no context at all.
- Unknown state (reverse/search failure): no curated fallback; live places still work.

### Task 7 — Verification, mobile pass, tests (P0)

- `npm test`: new `location.test.js`; all existing tests green.
- `npm run build`.
- Manual UI states at 320×640, 390×844, 768×1024, 1440×900.
- Use a temporary dev-only mock (or edit the hook constants) to produce `6.6, 3.29, 50000` and confirm the unusable UI; remove the mock before committing.
- Check the Chrome DevTools Sensors override and precise/approximate permission as part of the QA notes, but do not add UI for them.

## Mobile regression matrix

| Scenario | Expected |
| --- | --- |
| 320 px, 50 km fix | Bar grows to 2–3 lines, warning wraps, Retry/Set manually reachable, no horizontal scroll; no map dot |
| 320 px, normal GPS | Name truncates, badge and Refresh/Change fit or wrap to a second line; no overflow |
| 390 px, manual Ota | "Ota" + Manual; map dot at Ota; no Lagos context |
| 390 px, Lagos manual | Curated places/landmarks preserved |
| 768/1440 px | Bar single line for normal; approximate bar still readable |
| Loading | Only the existing spinner state; no approximate bar |
| Error | Only the existing error actions; no duplicate Retry |
| Search open | Only the search panel; no location row underneath |
| Map | Unchanged 40vh/md:h-screen; no new controls; no overlap with the location bar (it's in the side panel) |
| Scroll | The left panel scrolls when the bar grows; no fixed heights |

## Test plan

- Unit: `formatAccuracy`, `isUsableLocation`, `pickLocationLabel`, `regionFromAddress`, `shouldUseLagosFallback`.
- Unit: known Lagos result now has `NG-LA` (add to an existing data test if convenient).
- No jsdom/hook tests; the project intentionally runs the suite in node.
- Build and visual QA for the bar states.
- The 50 km UI state and the Ogun manual state are the primary acceptance cases.

## Rollout / commit split

1. `fix: add location accuracy helpers and gate unusable fixes` — Task 1 + 2.
2. `fix: surface approximate location and keep context honest` — Task 3 + 4.
3. `fix: reverse geocode at neighbourhood level and keep manual names` — Task 5.
4. `fix: restrict Lagos context to Lagos State` — Task 6.
5. `test: cover location accuracy and region helpers` — Task 7 tests (or fold into commit 1).

## Out of scope

- Forcing precise GPS from the browser; that is an OS/permission issue.
- An accuracy circle on the map.
- Persisting manual location or adding a map picker.
- Changing the Lagos landmark dataset or the 50 km radius value.
- Redesigning the location bar, map, or tabs.
- A "use approximate location anyway" escape hatch; the app should not build local context from a 50 km guess.
