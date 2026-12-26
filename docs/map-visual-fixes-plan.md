# Map section visual fixes — implementation plan

Hand-off plan for an implementation agent. Do the two P0 tasks first (1 and 3), then the rest in numeric order; Task 2 builds on Task 1. Each task is independently shippable and has its own acceptance check. Line references are pre-change anchors from commit `5941cef` and will drift as you edit — trust function names over line numbers.

## Context

- Repo: `DistanceContext` (React 19 + Vite 5 + Tailwind 4 + MapLibre GL 6, shadcn-style components on `@base-ui/react`).
- Branch under review: `feat/map-interactions`, one commit ahead of `main`: `5941cef feat: play the comparison on the map`.
- What that commit added: camera modes (`route` / `landmark` / `ring` / `travel` / `held`), amber landmark "tiles" laid along the route, a traveler animation with a counting clock, a "Somewhere this far" place picker, map action buttons, and a segmented ladder that flies to a landmark.
- This plan fixes the visual and interaction problems found in review. It does **not** change data fetching, anchor math, landmarks, or the summary copy.
- No lint or format scripts exist. Run `npm test` (Vitest) and `npm run build` before finishing.
- Files expected to change: `src/components/RouteMap.jsx`, `src/components/MapOverlay.jsx`, `src/components/AnchorLadder.jsx`, `src/utils/mapPlay.js` and its test, `src/index.css` only if a token is truly needed. `src/App.jsx` should not need changes.

## Ground rules

1. Keep the existing motion language and tokens. `MAP_ACCENT`, `STRAIGHT_LINE_COLOR`, `LANDMARK_COLOR` stay the single source; do not introduce new colors.
2. Every new motion must respect `prefersReducedMotion()` — the current code does this consistently and must not regress.
3. Do not add dependencies. No framer-motion, no popover library.
4. Preserve the accessibility work already present: `aria-pressed` on ladder rows, the `role="status"` map message, `sr-only` text, `aria-hidden` on decorative markers.
5. Match the file style: 4-space indent, double quotes, semicolons, comments that explain *why* (the codebase uses unusually good comments — keep that voice).
6. Do not reformat unrelated code. One commit per task, messages in the existing style: `fix:`, `style:`, `perf:`.
7. Test in `npm run dev` **and** in `npm run build && npm run preview`. Layer-order bugs can look fine in dev HMR and differ in a fresh production mount.

## Priority overview

| # | Task | Priority | Effort |
| --- | --- | --- | --- |
| 1 | Fix comparison-layer z-order (it can be invisible) | P0 | S |
| 2 | Make the tiling read as a measurement (boundaries + legend) | P1 | M |
| 3 | Fit "Somewhere this far" to the picked place | P0 | S |
| 4 | Show the landmark name on the map label | P1 | S |
| 5 | Make focus dimming internally consistent | P1 | S |
| 6 | Replace the stacked map buttons with one action row | P1 | M |
| 7 | Keep the chase cam, fix its entry and framing | P1 | M |
| 8 | Memoize the travel hot path | P1 | M |
| 9 | Fix the counting clock | P1 | S |
| 10 | Ladder hover + map-chrome consistency | P2 | XS/S |

S ≈ under an hour, M ≈ 1–3 hours.

---

## Task 1 — Fix comparison-layer z-order (P0)

### Why

MapLibre renders layers in the order they were added. `MapRoute` adds its layer on mount; `MapGeoJSON` (the amber tiles) also adds on mount. In the normal flow the tiles mount while the map is still on the straight-line fallback, then the OSRM line mounts later and is appended **above** the tiles. The 4 px blue route at `line-opacity: 0.9` covers the 4 px amber dashes underneath, so the new feature is invisible except during the brief straight-line phase — or after a landmark→Back round-trip, which remounts the tiles on top. That intermittency is the bug.

### Change

In `src/components/RouteMap.jsx`:

1. Remove the conditional gate around the halo + route `MapRoute`s (currently `{actualRouteCoords && actualRouteCoords.length > 1 && (...)}`). Render both unconditionally, with `coordinates={animatedCoords}`. `animatedCoords` already resolves to `[]` when there is no route; `MapRoute` tolerates empty coordinates (its data effect skips) and the layer stays empty.
2. Keep the JSX order fixed and add a comment above the group, e.g.:

```jsx
{/* These two layers must stay mounted and stay before the comparison
    layer below. MapLibre appends layers in mount order; remounting the
    route later puts the solid blue line over the amber tiles and hides
    them. Empty coordinates are fine — the source just stays empty. */}
```

3. Keep the tiles `MapGeoJSON` after the route in JSX. Do not give it a `beforeId` — that would tie it to a layer id that does not exist yet.
4. Do the same reasoning for the straight line: it is fine where it is (it mounts before the tiles), but leave a short note that the ordering is intentional.

### Acceptance

- Hard reload in dev, enter `9 km`, wait for OSRM. The amber tiles are visible over the blue route for the whole tiled stretch, in the normal flow (no landmark/Back needed).
- `vite preview` behaves the same.
- The route still draws progressively on load (`animProgress`) and the empty layers add no visible artifacts before a route exists.
- No new console warnings from MapLibre.

### Verify

Visual check at 1440×900 and 390×844. Then reload once more (no HMR) to confirm it is not masked by Fast Refresh.

---

## Task 2 — Make the tiling read as a measurement (P1)

### Why

Once visible, the tiling still reads as "the route changed color". Copies are contiguous, so a 2× frame is one continuous orange run with no visible boundaries, and there is no legend anywhere on the map. The blue route label's swatch then sits over an orange-dashed line and looks wrong. The fix is to make the amber a clearly *annotated* measurement: a more open dash so the blue shows through, a dot at each copy boundary, and a legend row in the existing dark overlay card. This keeps the route's blue identity and makes the amber legible as annotation.

### Change

**`src/components/RouteMap.jsx`**

1. Restyle the tile paint: keep width 4, change `line-dasharray` from `[2, 2]` to `[1.5, 3]` and opacity to `0.9`. More blue shows between dashes, so the road still reads blue.
2. Add boundary dots for `tiles.length > 1`: render a tiny `MapMarker` at the **start of every piece after the first** and at the **end of the last piece**. Use a 6 px dot in `LANDMARK_COLOR` (apply it with `style={{ backgroundColor: LANDMARK_COLOR }}` so the color stays single-source) with a 1 px white ring (`ring-1 ring-white`), `aria-hidden="true"`, and `pointer-events-none` on the marker content. Do not add a dot at the route start (it collides with the start pin).
3. Compute the legend text with a pure helper and pass it to `MapOverlay`:

```js
// src/utils/mapPlay.js
export function frameLegend(frame) {
    const label = frame?.anchor?.label;
    if (!label) return "";
    if (frame.kind === "times") return `${frame.ladder} ${label}`;
    if (frame.kind === "fraction") return `${frame.percent}% of ${label}`;
    if (frame.kind === "same") return `the length of ${label}`;
    return "";
}
```

Add tests in `src/utils/mapPlay.test.js` for `times` (2 → `"2× Third Mainland Bridge"`), `fraction` (29 → `"29% of Eko Bridge"`), `same` (→ `"the length of the Eko Bridge"`), and a null frame.

**`src/components/MapOverlay.jsx`**

4. Add an optional `comparison` prop (`{ text, color }` when tiles are visible, otherwise `null`). Render one extra row under the distance/time row: a small SVG swatch (dashed line, same mechanism as `LineLabel`) plus the text in `text-[11px] md:text-xs opacity-80` (a normal caption — do not uppercase place names). Keep it inside the dark card; no new floating element.
5. In `RouteMap`, pass `comparison={{ text: frameLegend(comparisonFrame), color: LANDMARK_COLOR }}` only when `showTiles`.

### Acceptance

- A 2× frame shows a dot at the 1× boundary and at the end; a 1.3× frame shows the same two dots; a single-copy (`same`) frame shows none.
- The overlay card explains the amber (`2× Third Mainland Bridge`) whenever tiles are shown.
- The route label's blue swatch now sits over a line that still reads blue-between-dashes; the amber reads as an annotation, not a restyle.
- No overlap between boundary dots and endpoint pins.
- `npm test` passes with the new helper tests.

### Notes

- Do not change `tileLandmark`'s geometry; only presentation.
- If dots look noisy at small zoom, keep them but reduce to 5 px; do not drop them — they carry the "copies" meaning.

---

## Task 3 — Fit "Somewhere this far" to the picked place (P0)

### Why

The action picks the place nearest to the typed radius and draws a line to it, but the camera fits only the radius ring. Places are searched out to 50 km, so the picked place can sit far outside the fitted viewport; the container is `overflow-hidden`, so the payoff is clipped and the action looks broken.

### Change

In `src/components/RouteMap.jsx`:

1. Extend `FitDistanceRing` with an optional `include` point (`{ lat, lng }`). When present, expand the computed bounds to include it:

```js
const sw = [lng - dLng, lat - dLat];
const ne = [lng + dLng, lat + dLat];
if (include) {
    sw[0] = Math.min(sw[0], include.lng);
    sw[1] = Math.min(sw[1], include.lat);
    ne[0] = Math.max(ne[0], include.lng);
    ne[1] = Math.max(ne[1], include.lat);
}
map.fitBounds([sw, ne], { padding: 56, maxZoom: 13, ... });
```

2. Pass `include={camera === "ring" ? ringPick?.place : null}`. Add `include?.lat` / `include?.lng` to the effect dependencies. The existing `key={`spin-${spinNonce}`}` already forces a refit per pick.
3. Keep `maxZoom: 13`; increase padding from 48 to 56 so the place pill clears the edge.

### Acceptance

- Type `2 km` in an area where the nearest place to the radius is several km away, click "Somewhere this far": both the ring and the place (with its label pill) are inside the map, with visible padding, and the label is not clipped.
- Clicking again with a different pick refits correctly.
- When the picked place is inside the ring, framing is unchanged.
- Reduced motion: the fit is instant.

### Notes

- Do not change `placeNearestRadius` semantics in this task.
- If the place is extremely far (e.g. 20× the radius), it is still correct to show both; the "· closest" suffix already explains the miss. A future improvement would be an inset, not a clamp.

---

## Task 4 — Show the landmark name on the map label (P1)

### Why

When the camera flies to a landmark, the pill shows only the distance; the name is `sr-only`. The code comment claims "labels carry the name", but sighted users get an orange line and a number with no name.

### Change

In `src/components/RouteMap.jsx`:

1. Extend `LineLabel` with an optional `label` prop. When present, render it before the distance, truncating to keep the pill usable: `<span className="max-w-[9rem] truncate">{label}</span>`.
2. Use `label={focusedFrame.anchor.label}` for the landmark label. Drop `srLabel` there (the visible text is the accessible name); keep `srLabel` for the straight-line and route labels.
3. Do not let the pill grow beyond the map width on small screens; the `max-w` plus the existing `rounded-full` handles it. Verify at 320 px.

### Acceptance

- In landmark view the pill reads `Third Mainland Bridge 9.0 km` (name + distance), truncating the name with an ellipsis if needed.
- The distance never truncates or wraps.
- Screen readers get the name and distance once, not twice.

---

## Task 5 — Make focus dimming consistent (P1)

### Why

In landmark/ring view the lines dim (route 0.2, straight 0.15), but the route/straight distance pills, endpoint pins and the user dot stay at full opacity. The result reads as a rendering glitch — bright labels floating on nearly invisible lines — and splits the focal point between the dimmed route and the amber chord.

### Change

In `src/components/RouteMap.jsx`:

1. Compute `const contextOpacity = routeDimmed ? 0.35 : 1;`.
2. Apply it to every route-owned element:
   - straight-line label marker: `style={{ opacity: contextOpacity }}`
   - route label marker: keep `routeLabelOpacity` for the draw-in reveal, multiply by `contextOpacity`
   - start/end marker content: `style={{ opacity: contextOpacity }}`
   - leave the user-location dot at full opacity (it is the origin, not context)
   - leave the focused landmark chord and label at full opacity
3. Raise the route line opacity slightly so "context" is still traceable: route `0.3` (from `0.2`), halo `0.05`, straight `0.2` (from `0.15`).
4. Do not dim the ring in ring mode; it is the subject there.

### Acceptance

- In landmark view no full-strength route label or pin sits over a ghost line; the amber chord is the clear focal element.
- The route is still traceable at a glance on a light basemap.
- In ring view the ring and place label stay full strength; the route is quiet context.
- No change in default route view (`contextOpacity === 1`).

---

## Task 6 — Replace the stacked map buttons with one action row (P1)

### Why

Up to three identical outline buttons stack in the top-left: on a 40vh mobile map that is ~100 px of chrome, with no primary action. `size="sm"` is 28 px tall, below comfortable touch size. The disabled reasons live only in `title`, and the button primitive uses `disabled:pointer-events-none`, so the title never shows — not on touch, and not even on hover.

### Change

In `src/components/RouteMap.jsx`:

1. Replace the vertical stack with a single horizontal, wrapping row: `absolute left-3 z-10 flex max-w-[calc(100%-1.5rem)] flex-wrap items-center gap-2`, keeping the `top-16` / `top-3` conditional so it clears the "Set your location" banner.
2. Show at most two controls, chosen by state:

| State | Controls |
| --- | --- |
| `travelRunning` or travel lead-in | `Stop` (primary; also cancels the lead-in) |
| `camera !== "route"` or `ringPick` | `Back to route` (primary) |
| route ready, default view | `Walk this route` / `Drive this route` (primary) + `Somewhere this far` (secondary) |
| distance mode, no route yet, can spin | `Somewhere this far` (secondary) |

3. Do not render disabled buttons. Render `Walk/Drive` only when `canTravel || travelRunning`; render `Somewhere this far` only when `canSpin`. While routing, the card header already says "Routing…", so no explanation is lost.
4. Use the default (filled) variant for the primary and `outline` + `bg-background/90` for the secondary. Override height for touch: `className="h-10 md:h-8"` (40 px on touch, 32 px on desktop). Keep `shadow-md`.
5. Delete the `title`-only explanations and the `disabled` branches. If a future state truly needs a disabled action, show the reason as visible caption text, not a title.

### Acceptance

- At most two controls visible at once; they sit in one row (wrapping only if the viewport demands it).
- No button is below 40 px tall below the `md` breakpoint.
- No control is disabled with an invisible reason.
- No overlap with the "Set your location to begin" banner or the top-right zoom controls.
- Keyboard: Tab reaches each control, focus ring is visible, Enter/Space activate.
- The Stop button keeps its accessible name.

### Notes

- The action row is still map chrome; do not add a third button back later without revisiting this.
- "Somewhere this far" remains a map action in this pass; moving it to the side panel is a product decision, not part of this plan.

---

## Task 7 — Keep the chase cam, fix its entry and framing (P1)

### Why

The chase camera is the point of the animation: it is what makes the map feel alive, and the map is supporting context, not the thing the user is reading. The earlier "delete auto-follow" proposal optimized for route legibility, which is the wrong goal. Keep the sensation; fix the three real defects: the hard cut from the overview to the route start, following at the overview zoom (a small dot on a static map rather than a chase), and the route distance pill the marker passes through.

The current bookend is also worth keeping: at completion `setCamera(stillFollowing ? "route" : "held")` remounts `FitRouteBounds`, which eases the overview back. Deleting follow would have removed that settle too.

### Change

In `src/components/RouteMap.jsx`:

1. Keep `travelFollow`, `followRef`, `FollowTraveler`, `CancelFollowOnDrag`, the `"travel"` / `"held"` camera states, and the completion branch. Do not delete the follow system.
2. Add an establishing move before the traveler sets off:
   - On Play, compute `followZoom = Math.min(15, Math.max(13, map.getZoom() + 2))` and the first follow center using step 3's look-ahead point at progress 0.
   - `map.easeTo({ center: firstCenter, zoom: followZoom, duration: 700 })`.
   - Start the trip when the move ends (`moveend`): set progress 0, `travelRunning`, `travelFollow`, `camera = "travel"`. Do not start it in the same tick as the ease.
   - Reduced motion skips the ease and starts immediately.
   - Track the lead-in with a `travelStarting` flag so the action row shows `Stop` and can cancel it (`map.stop()`), and cancel a pending start if the pair/line changes.
   - To reach the map from `RouteMap`, pass a ref: `<Map ref={mapRef} ...>`; the `Map` component is a `forwardRef` that exposes the instance. A small controller child inside `<Map>` that calls `useMap()` also works; the ref is less code.
3. Lead the traveler instead of centering on it: the follow center is a point ahead on the route, `pointAtDistance(routeLine, Math.min(total, progress * total + lookAheadKm))`, with `lookAheadKm = Math.min(0.12, Math.max(0.04, total * 0.08))`. The marker sits below center and the road ahead stays visible. Keep `jumpTo` per frame — the hard cut was the entry, not the mechanism.
4. Optional damping: move 12–20% of the way to the target center each frame instead of 100%; it makes curves feel less rigid. Test on a curvy route and drop it if it jitters or lags at low frame rates.
5. Hide the route distance pill while `travelProgress != null` (fade opacity to 0) so the marker never crosses it.
6. Keep drag-to-release: a drag stops follow but not the trip. On completion the camera settles back to the route fit, or shows "Back to route" when the user took control (`held`). Verify both paths.

### Acceptance

- Press Play: the camera eases from the overview into a closer lead-in (~700 ms), then the traveler sets off. No jump cut, no competing `fitBounds` animation.
- During travel the marker is clearly visible below center, the road ahead is in frame, and the map reads as a chase rather than a dot on an overview.
- At completion the camera eases back to the route fit. After a drag, `held` preserves the user's view and "Back to route" re-fits.
- The lead-in can be cancelled with Stop; the trip does not start.
- The route distance pill is hidden for the duration of the trip.
- Reduced motion: no chase; the traveler is placed at the end and the overlay shows the full estimate.
- Mobile 390×844: the marker is never hidden behind the top-left actions; the route summary is docked below the canvas instead of floating over it (see mobile-seam-bar-plan.md).

### Notes

- Do not rotate the bearing; north-up keeps it legible. A bearing-following camera is a separate idea.
- `jumpTo` per frame is fine at 60 fps; the cut came from frame 0, not from the mechanism.
- Task 8's memoization still applies: the chase adds camera calls, not layer churn.

---

## Task 8 — Memoize the travel hot path (P1)

### Why

Every animation frame re-creates `animatedCoords` (a new array), re-runs `polylineLengthKm` and `pointAtDistance` over the full route, and re-creates inline paint objects. That causes `source.setData` and `setPaintProperty` on the route and tile layers at 60 fps — the exact moment the map must stay smooth, on the 40vh mobile surface.

### Change

In `src/components/RouteMap.jsx`:

1. `const straightLineCoords = useMemo(...)` keyed on the route endpoints (or hoist `hasRouteLine` and use the existing values).
2. `const routeLine = useMemo(() => (hasRouteLine ? actualRouteCoords : straightLineCoords), [hasRouteLine, actualRouteCoords, straightLineCoords]);`
3. `const animatedCoords = useMemo(() => ..., [actualRouteCoords, animProgress]);`
4. `const travelLength = useMemo(() => polylineLengthKm(routeLine), [routeLine]);`
5. `const travelerPoint = useMemo(() => ..., [routeLine, travelProgress, travelLength]);`
6. Hoist constant arrays/objects to module scope: `STRAIGHT_LINE_DASH = [4, 6]`, `PLACE_LINE_DASH = [1, 1.5]`, `RING_FILL_PAINT`, `RING_LINE_PAINT`.
7. Memoize the tile paint on `[routeDimmed]` and pass it to `MapGeoJSON`; same for the ring paint objects.

### Acceptance

- Add a temporary `console.count("route setData")` in `MapRoute`'s data effect and `console.count("tile paint")` in `MapGeoJSON`'s paint effect. During a 5-second travel animation, `route setData` fires once (when coordinates change) and `tile paint` does not fire per frame. Remove the counters before committing.
- No visual change to the route draw-in, travel marker, or tiling.
- React DevTools "highlight updates" shows the traveler marker still updating smoothly.

### Notes

- Do not move travel into refs in this pass; the marker must remain in sync with the clock, and memoization is enough to stop the layer churn.
- If the profile still shows per-frame long tasks, revisit `MapMarker` updates for the traveler specifically.

---

## Task 9 — Fix the counting clock (P1)

### Why

`formatTime` produces full words ("2 hours 24 minutes"), and the traveler counts 0→144 in ~4.8 s — about 30 text changes per second, with the card's width changing every step. The label stays "time" while the distance stays fixed, so the pair is ambiguous.

### Change

`src/components/MapOverlay.jsx`:

1. Rework `formatCountedTime` to use the compact format:

```js
function formatCountedTime(minutes) {
    const rounded = Math.max(0, Math.round(minutes));
    // formatTimeShort floors at one minute; the traveler needs a real zero.
    return rounded < 1 ? "0 min" : formatTimeShort(rounded);
}
```

2. Switch the label under the value from `"time"` to `"elapsed"` while `minutesOverride != null`, otherwise `"time"`.
3. Reserve width on the time value so the card does not grow/shrink between `9 min` and `10 min`: give the time column (or the value span) `min-w-[6.5rem]` and keep `tabular-nums`.
4. Keep the distance static and the label "time" when not counting.

### Acceptance

- During travel the clock reads like `0 min → 12 min → 1 h 12 min`, is readable, and does not wobble the card width more than one character.
- The label reads "elapsed" while counting and "time" afterwards.
- At the end and on Stop it reverts to the full estimate without a layout jump.
- Reduced-motion travel shows the full estimate (no count).

### Notes

- Do not throttle via a second timer; the compact format plus reserved width is enough.
- If "elapsed" next to the static total distance still reads oddly, prefer changing the distance caption during travel to "route" rather than adding a second counter.

---

## Task 10 — Ladder hover + map-chrome consistency (P2)

### Why

Ladder rows are buttons now but have no hover state, and the map's floating surfaces use four different recipes (light blurred pills, light bordered buttons, a dark card, a blur-less place pill). This is polish, not blocking.

### Change

1. `src/components/AnchorLadder.jsx`: add `hover:bg-muted-foreground/10` and change `transition` to `transition-colors` (avoid transition-all).
2. Map chrome: give the "Somewhere this far" place pill the same `backdrop-blur-md` as the line labels; use `shadow-md` consistently for pills/buttons; keep the dark overlay card as the single intentional data surface. Do not restyle the overlay card to light.
3. Optional: use `aria-pressed:ring-map-accent/50` instead of the gray ring if the design wants the selection color to match the app accent. This is a judgment call; note it in the commit message if you change it.

### Acceptance

- Hovering a ladder row shows a subtle background change; keyboard focus is unchanged.
- All floating pills/buttons share blur, border, and shadow treatment; the overlay card still dominates.
- No layout or contrast regressions on the map.

---

## Regression matrix

Run after every task, at minimum after tasks 1, 3, 6, 7, and 8.

| Scenario | Expected |
| --- | --- |
| Fresh load, no location | Neutral world view, "Set your location" banner, no action buttons, no overlap |
| Location set, type `9 km` | Route draws, amber tiles visible above the route, legend row in the summary (card on desktop, seam bar on mobile), boundary dots |
| Type `2 km` then "Somewhere this far" | Ring + picked place both framed, label not clipped |
| Click a ladder row | Camera flies to the landmark, route/labels dim together, pill shows the name + distance |
| Back to route | Returns to the route, tiles for the selected frame, row stays pressed |
| Travel (walk and drive) | Camera eases into a chase view, marker leads the frame, route label hidden, clock compact, settles back at the end |
| Route mode with free-text places | Route renders; if no frames exist, no tiles and no legend (no empty card row) |
| Reduced motion (`prefers-reduced-motion: reduce`) | No fits/flights/draw animation; travel jumps to end; no count |
| Mobile 390×844 | Map 40vh minus the seam bar; ≤2 controls, 40 px tall; pills truncate; no overlap with the banner |
| Keyboard only | Tab through ladder rows and map actions; focus visible; Enter/Space activate; Back reachable |
| Production preview (`npm run build && npm run preview`) | Task 1's layer fix holds on a fresh mount |

## Definition of done

- All P0 and P1 tasks complete; P2 optional if time is short.
- `npm test` green (including new `frameLegend` tests), `npm run build` green.
- No new dependencies, no unrelated formatting, no `console.log` left behind.
- The regression matrix passes in dev and production preview.
- Each task is a separate commit with a `fix:` / `style:` / `perf:` message.

## Out of scope

- OSRM / Overpass / geocoding behavior, anchor math, landmark data, summary copy.
- Dark mode and the Carto basemap choice.
- Bundle splitting, MapLibre worker setup, the map header.
- Making "Back to route" clear the ladder selection (the row staying pressed is deliberate: the tiles still represent that frame).
- A bearing-following (rotating) chase view.
