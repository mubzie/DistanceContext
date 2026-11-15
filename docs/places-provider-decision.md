# Architecture Decision Record: Live Places Provider

**Status:** Approved & Implemented (Phase 1)  
**Date:** November 2026  
**Context:** DistanceContext — South-West Nigeria Places Reliability  

---

## 1. Context and Problem Statement

The "By Distance" mode in DistanceContext requires nearby settlements and notable points of interest (POIs) to provide relative distance context and construct realistic reference routes (e.g., *Sagamu to Iperu: 5.2 km*).

Previously, the browser fetched places directly from public Overpass API instances (`overpass-api.de`, `overpass.kumi.systems`). In Nigerian networks, client-side requests suffered from frequent HTTP 429 (Rate Limited) errors, connection timeouts (>10 s), and intermittent CORS failures, causing the application to display a dead-end timeout ring with no routes.

We need a resilient architecture that:
1. Eliminates client-side failure points.
2. Serves South-West Nigeria (Lagos, Ogun, Oyo, Osun, Ondo, Ekiti) reliably with zero network dependency when needed.
3. Decides the optimal live upstream provider to back the server-side proxy (`/api/places`).

---

## 2. Upstream Provider Evaluation

| Option | Cost | Ops Overhead | SLA & Reliability | Regional Coverage | Assessment |
|---|---|---|---|---|---|
| **Public Overpass via Proxy (Current)** | Free ($0) | Zero | No SLA; prone to peak-hour throttling | Global OSM | **Accepted for Phase 1.** With server-side 24 h CDN caching, in-memory 429 backoff, and the static 11,346 South-West places fallback, public Overpass provides live data without operational cost or credentials. |
| **Managed Overpass (e.g. overpass.ch, Geofabrik, Overspan)** | Free tier / ~$5–$15/mo | Very Low | High uptime; dedicated rate limits | Global / Regional OSM | **Top candidate for Phase 2.** Drop-in compatibility with existing Overpass QL via the `OVERPASS_BASE_URL` environment variable. Requires no client or query rewrites. |
| **Self-Hosted Overpass on VPS (Nigeria PBF extract)** | ~$5–$10/mo (Hetzner / DO) | High (OS updates, PBF imports, diff cron, storage) | Full control; zero rate limits | Nigeria only | **Viable for high scale.** High operational overhead to import Geofabrik Nigeria extracts and maintain daily diff synchronization. Deferred until traffic warrants it. |
| **Geoapify Places API** | Free tier (3,000 req/day); then ~$59/mo | Zero | 99.9% commercial SLA; fast edge response | Global OSM-based | **Strong commercial alternative.** Provides categorised POI endpoints (`populated_place`, `commercial`, `education`, `healthcare`). Clean JSON response, but requires query transformation logic in `api/places.js`. |
| **Mapbox Search / Places** | Free tier (50k req/mo); then pay-as-you-go | Zero | High | Global | **Secondary candidate.** Geared heavily toward forward geocoding and search rather than radius-based settlement discovery. |
| **Google Places API** | $200 free credit; then $17–$32 per 1,000 requests | Zero | High | Commercial | **Rejected.** Prohibitively expensive at scale; strict Terms of Service against long-term caching and combining with OSM/MapLibre map tiles. |

---

## 3. Decision

We adopt a **phased architecture** centered on an **abstracted server proxy**:

1. **Phase 1 (Implemented & Active)**:
   - **Upstream:** Public Overpass API via the [`/api/places`](file:///api/places.js) serverless proxy.
   - **Resilience:** Static dataset of 11,346 populated places in South-West Nigeria ([`src/data/southWestPlaces.json`](file:///src/data/southWestPlaces.json)) bundled into a code-split chunk.
   - **Edge Caching:** `Cache-Control: public, s-maxage=86400, stale-while-revalidate=604800` keyed on 3-decimal coordinates (~100 m).
   - **Backoff:** Upstream 429 responses trigger a minimum 30-second backoff in the server instance, returning HTTP 429 with `Retry-After` immediately to reduce upstream load.
   - **Graceful Fallback:** When `/api/places` fails or times out, the client automatically switches to the static South-West dataset and presents a non-blocking informational notice (*"Live nearby search is unavailable. Showing saved places."*). If completely outside the region, the client presents an action button to switch to **By Route** mode.

2. **Phase 2 (Triggered if upstream rate-limiting exceeds 5% of requests)**:
   - Point `OVERPASS_BASE_URL` in Vercel/server environment to a managed Overpass instance (such as `overpass.ch` or a dedicated Geofabrik instance).
   - Because [`api/places.js`](file:///api/places.js) already abstracts the endpoint and query, this transition requires **zero client-side code changes**.

3. **Phase 3 (Triggered if query volume exceeds managed tier limits)**:
   - Deploy a lightweight VPS ($5–$10/month) running a self-hosted Dockerized Overpass instance loaded exclusively with the Geofabrik Nigeria extract (`nigeria-latest.osm.pbf`).

---

## 4. Architectural Guarantees

- **Stable Client Contract:** The client hook [`src/hooks/useNearbyPlaces.js`](file:///src/hooks/useNearbyPlaces.js) only interacts with `/api/places`. The underlying data provider can be swapped at any time without impacting client state or map logic.
- **Offline / Low-Connectivity Tolerance:** Users in the six South-West Nigerian states will never encounter a dead-end UI, regardless of live upstream availability.
- **Cost Minimization:** Operational cost remains $0.00 while serving reliable nearby distance context.
