# Review + corrected plan — Option 2 (mobile docked seam bar)

Source plan: `implementation_plan_option2.md` (Antigravity brain, 2026-11-15 15:33) and its
`option2_prototype.html` mock. This document audits that plan against the code and replaces the
parts that would ship broken or regress behaviour. **No application code has been changed yet.**

## Verdict

The direction is right: on mobile the bottom-left `MapOverlay` card is a large opaque block over
the most useful part of a 40vh canvas, and it is the only UI that covers route geometry. Docking
the summary outside the canvas is a sound fix and desktop does not need to change.

The plan is not implementation-ready. It describes the mock's appearance rather than this app's
DOM, and it misses constraints this repo already committed to in
[map-visual-fixes-plan.md](map-visual-fixes-plan.md). Four defects would be visible on the first
run, and the accessibility step as written would make the bar unusable with a screen reader.

## Blocking corrections

| # | Plan says | Code reality | Correction |
| - | --- | --- | --- |
| 1 | "Map wrapper: `relative flex-1 min-h-0 overflow-hidden` around `<Map>`" and "move `<MapOverlay />` so it can anchor both views" | That wrapper (`RouteMap.jsx:671`) also contains every floating control — action buttons (`:978`), status text (`:983`), zoom controls (`:963`) — and ends with `<MapOverlay />` (`:1047`). It is `overflow-hidden`, so a bar rendered inside it is clipped, not docked. | Keep `MapOverlay` exactly where it is as the **desktop card** and add a **separate** `RouteSeamBar` component rendered as the map wrapper's *sibling*. Two components, two DOM parents; nothing moves. |
| 2 | Only the inner `div` changes to `flex flex-col h-full` | `CardContent` is `h-full p-2` (`:670`) inside a `Card` that is already `flex flex-col` (`card.jsx:11`). `h-full` on the content ignores the header, so on desktop the map already overflows and is clipped by `Card`'s `overflow-hidden`; a bar appended there lands in the clipped strip. | `CardContent className="flex min-h-0 flex-1 flex-col p-0 md:p-2"`; map wrapper becomes the `flex-1 min-h-0` child; bar is the last child. `p-0` on mobile is what makes the bar flush with the sheet instead of floating on an 8px gutter (`p-2` would leave a card-coloured strip under it, and `rounded-[.5rem]` would round the bar's bottom corners). |
| 3 | Padding "`px-3.5 py-2` (~40px total)"; comparison as an optional second row | Two text lines (12px + 10px) plus padding is 44–48px, and an extra row that appears/disappears changes the bar's height. In a flex column that resizes the MapLibre canvas and re-fits nothing. | Fixed `h-11` (44px). Keep exactly one subtitle line with a fixed-height slot; the comparison legend **replaces** the subtitle text instead of adding a row (see #6). |
| 4 | Route name `max-w-[150px] truncate`; metrics `text-xs font-bold` inline | At 320px: 28px padding + 24px icon + 8px gap + 150px name + ~130px metrics > 320px. Fixed max-widths overflow before `truncate` can help. | Left block `flex min-w-0 flex-1 items-center gap-2`, name `truncate`; right block `shrink-0 whitespace-nowrap tabular-nums`. No fixed pixel max-width. |
| 5 | `bg-zinc-900 text-zinc-100`, `border-zinc-800`, `text-zinc-400` | No app component outside `src/components/ui` uses a `zinc-*` class; the project uses semantic tokens plus `--color-map-accent` (`index.css:8-15`). The one border the plan specifies is `border-t`, i.e. between the dark bar and the map — invisible; the visible edge is the bar's bottom against the sheet. | Use the same surface recipe as the card and `ContextSentence` (`ContextSummary.jsx:11`): `bg-foreground text-background`, muted text at `text-background/60`, accent only on the icon and dot (`bg-map-accent/20 text-map-accent`). No border: the dark/light break is the divider. |
| 6 | Comparison legend: "secondary slim line below the main row" (or omit it) | `map-visual-fixes-plan.md` Task 2 (`:107-110`) deliberately put the amber legend *inside* the dark card because the tiled copies are otherwise unreadable ("no new floating element"). Dropping it on mobile silently removes a documented feature. | Keep one subtitle line: when `comparison?.text` exists and the trip is not counting, the subtitle shows the legend with its dashed colour swatch; otherwise it shows `Updating route…` / `Walking route` / `Driving route`. Height never changes. |
| 7 | "Screen readers receive status updates via `aria-label` or `sr-only` when traveling counts up"; `aria-label` on the bar | `aria-label` is ignored on a plain `div` with no role, and the counter changes ~30 times/second (`RouteMap.jsx:1051-1055`, `formatCountedTime`). A live region on it would announce every frame for the whole trip. The map already has one transition-only `role="status"` (`RouteMap.jsx:983`). | Do **not** add a live region or `aria-label` to the bar. Plain readable text; keep the existing `mapStatus` announcements. The word "elapsed" (not colour or motion alone) carries the counting state. |

## Should-fix corrections

8. **Bar presence is route-only.** `MapOverlay` returns `null` without a route or distance
   (`MapOverlay.jsx:26`), so the bar is absent in the default distance view. The plan's checklist
   ("docked seam bar is clearly legible") implies it is always present. Decision: keep it
   route-only and say so, or the QA pass will file it as a bug.
9. **Mobile has no routing feedback today.** `isRouteLoading` only renders in `CardHeader`, which is
   `hidden md:block` (`RouteMap.jsx:660-668`). With the card hidden, mobile shows nothing while a
   route resolves. The bar's subtitle slot should show `Updating route…`; pass `isRouteLoading`.
10. **Reduced motion.** Use `animate-pulse` + `motion-reduce:animate-none` (repo convention,
    `RouteMap.jsx:956`), not the mock's `animate-ping`. Do not hide the dot entirely: it is a second
    cue beside the word "elapsed", but the word must remain.
11. **"Desktop unchanged" is not quite true.** Moving from `CardContent h-full` to `flex-1` changes
    the desktop canvas height by the loading header's 16px instead of clipping the map bottom.
    That is a fix, but it must be checked while routing, not just at rest.
12. **Map resizing needs no new code.** maplibre-gl 6.10 defaults `trackResize: true` and installs a
    `ResizeObserver` on the container (`node_modules/maplibre-gl/dist/maplibre-gl-dev.mjs`,
    `_setupResizeObserver`); `FitRouteBounds` also calls `map.resize()` before `fitBounds`
    (`RouteMap.jsx:1090`). The plan's claim that "the existing `map.resize()` will account for it" is
    the wrong mechanism, and the unwritten implication that another resize call is needed is wrong.
    Do not add one; verify the route-arrives transition instead.
13. **Duplicate metrics.** The sheet directly below the bar repeats the same numbers in
    `ContextMetrics` (`ContextSummary.jsx:41-92`) including `Route shown: X to Y`
    (`:64-66`). Not blocking, but mobile now shows the route name twice within ~100px. Either accept
    it as the bar "heading" the sheet or drop that one line on mobile.
14. **Stale docs.** `Readme.md:75` still advertises "a map overlay card" and
    `map-visual-fixes-plan.md` assumes the mobile in-map overlay (`:292`, `:398`, `:405`). The plan
    lists only two files to change.
15. **No tests.** `vite.config.js:117-125` deliberately keeps vitest node-only for pure utils. The
    plan has manual checks only. The formatting the bar depends on (`formatCountedTime`, the
    "elapsed" switch, precision/units) has never been tested. Add `src/utils/routeSummary.js` +
    `routeSummary.test.js` and let both views share it.
16. **Wrong colour premise.** The plan calls the map canvas dark. The default basemap is Carto
    **Positron (light)**; dark only when the OS prefers dark (`ui/map.jsx:30-33`, `:99-136`), and the
    app never sets a `.dark` class. The mock's navy map is not representative: judge the bar on a
    light map and a light sheet. (`RouteMap.jsx` now pins `<Map theme="light">` so the basemap
    matches the light-only UI tokens even when OS dark mode is active.)
17. **The problem is understated.** The card is ≈165px wide (12px padding ×2, 16px gap,
    `min-w-[6.5rem]` time column, `MapOverlay.jsx:64`) on a 390px map — ≈42% of the width, not the
    ~30% the plan states. That strengthens the case for the change.
18. **Test matrix gaps.** The plan covers 360–430px portrait only. Add 320×568 (narrowest realistic
    width), 390×844, and a ≥768px landscape phone, which keeps the desktop card (width-based `md`
    breakpoint) and is out of scope of the plan's checks.

## Corrected implementation spec

> **Note:** The snippets below reflect the initial `h-11` / `p-0` layout spec before the final styling pass; see [Design pass (final treatment)](#design-pass-final-treatment) below for the shipped `h-12`, `p-2`, `rounded-b-xl`, and `border-t` measurements.

### Structure (`RouteMap.jsx` render)

```
Card (rounded-none w-full h-full)                       # :659 unchanged
├── CardHeader (hidden md:block)                        # :660 unchanged
└── CardContent (flex min-h-0 flex-1 flex-col
                 p-0 md:p-2)                            # :670 changed
    ├── div (relative flex-1 min-h-0
    │        [mx-2 mt-2 mb-0] md:m-0
    │        [rounded-t-[.5rem]] md:rounded-[.5rem]
    │        overflow-hidden)                           # :671 changed
    │   ├── Map …  + all markers/layers/controls        # unchanged
    │   ├── top-left action row                         # :978 unchanged
    │   └── MapOverlay  → desktop card only             # :1047, add hidden md:block
    └── RouteSeamBar  → mobile only, in flow            # new, md:hidden
```

Why the bar must be a **sibling** of the map wrapper, not inside it: the wrapper clips
(`overflow-hidden`) and the bar must meet the sheet edge; `MapOverlay` stays inside so the desktop
card keeps the exact same containing block it has today.

### `RouteMap.jsx` edits

1. `CardContent`: `"h-full p-2"` → `"flex min-h-0 flex-1 flex-col p-0 md:p-2"`.
2. Map wrapper (`:671`): `"relative overflow-hidden rounded-[.5rem] h-full"` →
   `"relative mx-2 mt-2 mb-0 flex-1 min-h-0 overflow-hidden rounded-t-[.5rem] md:m-0 md:rounded-[.5rem]"`.
   `rounded-t` only, because the bar is flush under it on mobile; `md:m-0 md:rounded` keeps the
   desktop inset and corners identical to today.
3. Import and render `<RouteSeamBar … />` after the map wrapper, with the same props the card gets
   (`route`, `displayDistanceKm`, `estimatedMinutes`, `travelMode`, `distanceUnit`,
   `minutesOverride`, `comparison`, plus `isRouteLoading`).
4. `MapOverlay` desktop wrapper: `"absolute bottom-3 left-3 md:bottom-6 md:left-6 z-10 pointer-events-none"`
   → `"pointer-events-none absolute bottom-6 left-6 z-10 hidden md:block"` (the `bottom-3/left-3`
   mobile rules and the `md:` variants inside the card become dead code; drop the position variants
   but keep the type-scale ones).
5. No change to `App.jsx` — the 40vh container is `App.jsx:42`, and it stays. (If the map feels too
   short after the bar, the only knob is that line; treat that as a separate decision, not part of
   this task.)

### New `src/components/RouteSeamBar.jsx`

```jsx
export function RouteSeamBar({ route, distanceKm, estimatedMinutes, travelMode,
                               distanceUnit, minutesOverride = null,
                               comparison = null, isRouteLoading = false }) {
    if (!route || !distanceKm) return null;            // same guard as MapOverlay
    const s = routeSummary({ distanceKm, estimatedMinutes, distanceUnit, minutesOverride });

    const subtitle = isRouteLoading
        ? "Updating route…"
        : comparison?.text
          ? comparison.text
          : travelMode === "walking" ? "Walking route" : "Driving route";

    return (
        <div className="flex h-11 shrink-0 items-center justify-between gap-2 bg-foreground px-3.5 text-background md:hidden">
            <div className="flex min-w-0 items-center gap-2">
                <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-map-accent/20 text-map-accent">
                    {travelMode === "walking"
                        ? <Footprints className="size-3" aria-hidden="true" />
                        : <Car className="size-3" aria-hidden="true" />}
                </span>
                <span className="flex min-w-0 flex-col leading-tight">
                    <span className="truncate text-xs font-semibold">
                        {route.start} → {route.end}
                    </span>
                    <span className="flex min-w-0 items-center gap-1 text-[10px] text-background/60">
                        {comparison?.text && !isRouteLoading && (
                            <svg width="12" height="3" viewBox="0 0 12 3" aria-hidden="true" className="shrink-0">
                                <line x1="0.5" y1="1.5" x2="11.5" y2="1.5"
                                      stroke={comparison.color} strokeWidth="2"
                                      strokeLinecap="round" strokeDasharray="2 2" />
                            </svg>
                        )}
                        <span className="min-w-0 truncate">{subtitle}</span>
                    </span>
                </span>
            </div>

            <div className="flex shrink-0 items-center justify-end gap-1.5 text-xs font-semibold tabular-nums whitespace-nowrap">
                <span>{s.distanceText}</span>
                <span aria-hidden="true" className="text-background/40">·</span>
                <span>{s.isCounting ? `${s.timeText} elapsed` : s.timeText}</span>
                {s.isCounting && (
                    <span aria-hidden="true"
                          className="size-1.5 shrink-0 rounded-full bg-emerald-400 animate-pulse motion-reduce:animate-none" />
                )}
            </div>
        </div>
    );
}
```

Rules the markup encodes:

- **Fixed height** `h-11`; the subtitle slot is one line with `truncate`, so loading, legend and mode
  text all swap without resizing the canvas.
- **No live region, no `aria-label`.** The text is readable in document order; the existing
  `mapStatus` `role="status"` remains the only announcement.
- **Single cue per meaning:** "elapsed" is a word; the dot only reinforces it and is
  `aria-hidden` + `motion-reduce:animate-none`.
- **Overflow:** left block is `min-w-0 flex-1` and truncates; right block is `shrink-0` and never
  wraps, so the bar cannot overflow at 320px. Very long names lose characters, never the metrics.
- **Tokens only** (`bg-foreground`, `text-background`, `text-background/60`, `bg-map-accent`), so a
  future `.dark` class flips it with the card instead of leaving a zinc island.
- **Not `pointer-events-none`**: nothing sits under it, and the text stays selectable.

### New `src/utils/routeSummary.js` (shared by both views)

Move `formatCountedTime` out of `MapOverlay.jsx:11-15` and return one model:

```js
routeSummary({ distanceKm, estimatedMinutes, distanceUnit, minutesOverride })
  → { distanceValue, distanceText, unit, timeText, timeLabel, isCounting }
```

- `distanceValue`/`unit` feed the desktop card's two-column layout (unchanged output).
- `distanceText` (`formatDistance`) feeds the bar.
- `timeText` is `formatTimeShort(estimatedMinutes)` or `formatCountedTime(minutesOverride)`.
- `timeLabel` stays `"elapsed"` / `"time"` for the card's caption.

Tests (`routeSummary.test.js`, node env, matching `format.test.js` style): zero reads `0 min`;
`0.4` → `0 min`; `59.6` → `1 h`; `144` → `2 h 24 min`; label flips with `minutesOverride`;
`14 km` at 0 decimals vs `9.4 km` at 1; miles conversion; `null` `minutesOverride` → estimate.

### States

| State | Subtitle line | Metrics |
| --- | --- | --- |
| Route resolved, driving | `Driving route` | `14 km · 28 min` |
| Route resolved, walking | `Walking route` | `9.4 km · 2 h 24 min` |
| Amber tiles visible | legend text + dashed swatch (e.g. `2× Third Mainland Bridge`) | same |
| Route resolving | `Updating route…` | previous numbers |
| Travel running | `Driving route` (or legend) | `0 min elapsed` … `28 min elapsed` + pulsing dot |
| Travel stopped / ended | mode text | back to the estimate |

## Files to change

| File | Change |
| --- | --- |
| `src/components/RouteMap.jsx` | CardContent/map-wrapper classes, mount `RouteSeamBar`, hide the card below `md` |
| `src/components/RouteSeamBar.jsx` | new mobile bar |
| `src/components/MapOverlay.jsx` | desktop-only wrapper, use `routeSummary` |
| `src/utils/routeSummary.js` + `.test.js` | new shared model + tests |
| `docs/map-visual-fixes-plan.md` | mobile rows/acceptance that assume the in-map overlay (`:292`, `:398`, `:405`) |
| `Readme.md` | `:75` "map overlay card" → card on desktop, docked bar on mobile |

`src/App.jsx`: no change.

## Verification

Automated: `npm test` (including the new `routeSummary` tests) and `npm run build` (catches any
Tailwind class that never compiled and any import cycle).

Manual matrix:

| Scenario | Expected |
| --- | --- |
| 390×844 and 320×568, route visible, light basemap | No floating card in the map; full-width dark bar flush with the sheet; map canvas above it, no card-coloured gutter; no horizontal overflow |
| Same, OS dark mode | Bar stays readable (tokens flip with the sheet), basemap dark, contrast preserved |
| Full route, `Ikorodu → Sagamu Interchange` style names | Name truncates; distance and time never truncated or wrapped |
| Amber tiles visible | Legend text in the subtitle slot; swatch colour matches the line; bar height unchanged when the frame changes |
| Tap "Drive this route" | Bar counts (`0 min elapsed` → estimate), pulsing dot animates, canvas does not resize mid-trip |
| Stop / end of trip | Bar reverts to the estimate in one step, no height change |
| Route resolving (`isRouteLoading`) | Subtitle `Updating route…`; mobile now has feedback |
| Back to route / clear distance | Bar unmounts, canvas grows and re-renders without a grey strip or stale canvas height |
| Desktop ≥768px, including a landscape phone | Floating card at `bottom-6 left-6`, no bar, unchanged position at rest and while routing |
| `prefers-reduced-motion: reduce` | No count-up, no pulse motion, dot visible |
| Screen reader | Bar read as plain text; no per-frame announcements |

## Open decisions (defaults chosen, say if you want otherwise)

1. **Surface colour** — default `bg-foreground text-background` (matches the card and
   `ContextSentence`), not the mock's zinc. 
2. **Subtitle priority** — default loading > legend > mode; "elapsed" always lives in the metrics,
   never in the subtitle (no duplicate label).
3. **Presence** — default route-only, exactly when today's card would render.
4. **Mobile map height** — default keep `h-[40vh]` (`App.jsx:42`); the map loses ~36px to the bar
   (44px bar − 8px padding it absorbs). Bumping the block to `h-[44vh]` is the fallback if the map
   feels cramped, and it is a one-line change in `App.jsx`.

## Design pass (final treatment)

The first implementation read as a full-bleed letterbox strip: it was wider than the inset
map, square-cornered, opaque, and not aligned with the map's frame. The shipped treatment
makes the map and its summary one rounded panel:

- `CardContent` keeps an 8px inset (`p-2`), so the summary is exactly as wide as the map.
- The map wrapper is the panel: `rounded-t-xl` while the summary shows, `rounded-xl` when
  there is no route, so both states are one closed card; `md:rounded-[.5rem]` on desktop.
- `RouteSeamBar` is the panel's dark footer: 48px (`h-12`), `rounded-b-xl`, `px-4`, a
  `border-t border-background/10` seam, 28px accent chip, 13px title/metrics and the same
  muted 10px subtitle slot.
- Coverage is unchanged: the canvas is still never overlapped; the footer only closes the
  card underneath it.

## Status

Implemented: `src/components/RouteSeamBar.jsx`, `src/utils/routeSummary.js` (plus tests), and the
`RouteMap`/`MapOverlay` layout changes, with the footer treatment described in the design pass
above. `npm test` and `npm run build` pass; the desktop card and the mobile footer read from the
single summary model described above.
