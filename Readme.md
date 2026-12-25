# DistanceContext

Turn abstract distances into routes you can actually picture.

> "12 km is like doing the Third Mainland Bridge 1.3 times — about 24 minutes driving, or 2 h 24 walking."

DistanceContext detects (or remembers) your location, finds nearby places, and maps a distance you enter — or a route you pick — to real local roads and honest travel times.

<p align="center">
  <img src="docs/screenshots/welcome-desktop.png" alt="DistanceContext first-time welcome modal with bespoke isometric Lagos crossing illustration" width="88%" />
</p>

<p align="center">
  <img src="docs/screenshots/app-desktop.png" alt="DistanceContext desktop view centered on Ikeja with nearby route suggestions" width="66%" />
  &nbsp;&nbsp;
  <img src="docs/screenshots/route-mobile.png" alt="DistanceContext mobile view showing an active Ikeja to Victoria Island route with the docked summary bar" width="24%" />
</p>

## Why I built this

Numbers like `12 km` or `27 km` are easy to read and surprisingly hard to feel. I wanted a small, fast, opinionated tool that translates raw distance into familiar local context — anchored in real roads and crossings across **Lagos & South-West Nigeria**, while working anywhere via Nominatim and OSRM.

## Features

- **Two input modes:** **By Distance** (translate a number + unit into comparable real routes) and **By Route** (pick any start and end place directly).
- **Personal anchors:** Pin routes you know by heart (`Home → Work`, the school run) so distances frame against them first; active routes never compare against themselves.
- **Verified landmark spans:** Curated Lagos crossings (Third Mainland Bridge, Eko Bridge, Ikorodu Road) fill in when you have no anchors yet — measured straight from OSM geometry.
- **Distance ladder:** Up to three distinct comparisons at once, closest match first.
- **Interactive MapLibre GL map:** Pulsing location dot, distance radius ring with *"Somewhere this far"*, animated route playback, straight-line vs. road comparison pills, and responsive summary UI (floating card on desktop, docked `RouteSeamBar` footer on mobile).
- **Thoughtful first-run UX:** Welcome modal with bespoke isometric artwork, deferred geolocation prompt, and persisted manual location (`dc_manual_location`) so desktop users aren't stuck re-entering their city on every reload.
- **Preferences persisted locally:** Mode, travel mode, distance unit, anchors, and manual location.

## Engineering tradeoffs & guardrails

A few deliberate choices that kept the data honest instead of just "looking smart":

- **Refusing bad IP geolocation:** Desktop browsers routinely return `±50 km` IP guesses. Rather than dropping a misleading pin miles away, fixes worse than `2 km` are gated out with a clear notice, and manual locations persist in `localStorage` so users only set their area once.
- **Offline regional fallback (lazy-loaded):** Public Overpass instances rate-limit and time out. Requests route through a hardened `/api/places` proxy (24h CDN cache, 429 backoff, timeouts), and when live search fails, users in South-West Nigeria seamlessly fall back to a lazy-loaded **8,744-place GeoNames dataset** (Lagos, Ogun, Oyo, Osun, Ondo, Ekiti) so people outside the region never download it.
- **Straight-line vs. road distance kept separate:** Anchors and landmark spans compare straight-line distance against straight-line distance, while OSRM supplies the actual road polyline. Both are labeled separately on the map and metrics card so framings never contradict each other.
- **Not trusting OSRM foot duration:** Public OSRM's foot profile returns driving-like estimates. Travel time is computed explicitly from road distance using **walking (5 km/h)** and **driving (30 km/h)**.
- **Strict landmark exclusions:** Landmarks without complete single-feature OSM geometry (like a partial bridge segment) are deliberately left out instead of approximated (see `src/data/landmarks.js`).

## Tech Stack

- **React 19** + **Vite 5** (ESM)
- **Tailwind CSS 4** (`@tailwindcss/vite`)
- **MapLibre GL 6** for interactive vector maps
- **@base-ui/react** primitives (dialog, combobox, select, tabs) + **shadcn-style** components
- **lucide-react** icons + **Geist** variable font
- **Vitest** unit suite (231 tests) + **GitHub Actions CI**

### External APIs

| Service | Used for | Notes |
| --- | --- | --- |
| [Overpass API](https://wiki.openstreetmap.org/wiki/Overpass_API) | Nearby places | Proxied via `/api/places` (24h CDN cache, rate limiting, 429 backoff) with 12h client cache and static regional fallback. |
| Static South-West places | Offline fallback | 8,744 GeoNames populated places for Lagos, Ogun, Oyo, Osun, Ondo, and Ekiti (CC BY 4.0). |
| [Nominatim](https://nominatim.org/) | Geocoding (reverse + forward) | Proxied via `/api/geocode` with timeouts, caching, and local Lagos exact-match fallback. |
| [OSRM](http://project-osrm.org/) | Road routing | Draws real polylines and road distance between start and end points. |

## Getting Started

```bash
# install dependencies
npm install

# start dev server (includes local /api/places and /api/geocode proxies)
npm run dev

# run unit tests (231 tests across 19 files)
npm test

# production build
npm run build

# preview production build
npm run preview
```

No API keys are required locally. The deployed `/api/geocode` proxy optionally accepts a `NOMINATIM_CONTACT` environment variable so upstream requests identify a contact email or URL.

## Project Structure

```
api/            # Serverless proxies (/api/places, /api/geocode) + shared HTTP/rate-limit helpers + tests
src/
  assets/       # Bundled welcome modal illustration
  components/   # UI + map components (WelcomeModal, RouteMap, MapOverlay, RouteSeamBar, AnchorPanel, …)
  hooks/        # State and data hooks (distance context, geolocation, anchors, nearby/static places)
  utils/        # Pure helpers + unit tests (distance, format, place matching, anchors, location, routing)
  data/         # Curated static data (Lagos places, OSM-verified landmarks, South-West GeoNames dataset)
  lib/          # Shared action class strings and utilities
public/         # SVG favicon and Open Graph image
docs/           # Design/engineering plans and README screenshots
```

## Notes & Limitations

- Landmark crossings currently cover Lagos only (Third Mainland Bridge, Eko Bridge, Ikorodu Road).
- MapLibre GL (~1.08 MB / ~296 kB gzip) and `southWestPlaces.json` (~1.02 MB / ~135 kB gzip) are heavy chunks, both lazy-loaded so the initial shell stays light.
- `src/assets/welcome-lagos-map.jpg` is bundled as JPEG (~745 kB) and can be converted to WebP for faster mobile first-load.

## License

[MIT](LICENSE)
