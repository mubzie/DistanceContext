import {
    createRateLimiter,
    parseCoordinates,
    queryValue,
    sendJson,
} from "./_http.js";

const OVERPASS_BASE_URL =
    process.env.OVERPASS_BASE_URL || "https://overpass-api.de/api/interpreter";
const OVERPASS_CONTACT = process.env.OVERPASS_CONTACT;

const UPSTREAM_TIMEOUT_MS = 12000;
const DEFAULT_RADIUS_METERS = 10000;
const MAX_RADIUS_METERS = 50000;
const MIN_RADIUS_METERS = 1000;
const QUERY_LIMIT = 100;

// Shared in-process backoff timestamp across invocations in the same instance
let blockedUntil = 0;

// Per-instance, per-client limiter. The CDN cache handles the bulk of repeat
// traffic; this keeps a single client from using the proxy as an Overpass tap.
const limiter = createRateLimiter({
    windowMs: 60_000,
    max: 60,
    maxBuckets: 2000,
});

export function _resetBackoffForTest() {
    blockedUntil = 0;
}

export function _resetRateLimitForTest() {
    limiter.reset();
}

export function _rateBucketCountForTest() {
    return limiter._sizeForTest();
}

export function _setBlockedUntilForTest(time) {
    blockedUntil = time;
}

const FEATURE_TAGS = {
    amenity: [
        "university",
        "college",
        "hospital",
        "marketplace",
        "townhall",
        "stadium",
        "library",
        "police",
    ],
    railway: ["station"],
    tourism: ["museum", "attraction", "zoo", "gallery", "viewpoint"],
    shop: ["supermarket", "mall", "department_store"],
};

export function buildOverpassPlacesQuery(lat, lng, radiusMeters) {
    const featureBlocks = [];
    for (const [key, values] of Object.entries(FEATURE_TAGS)) {
        const joined = values.join("|");
        featureBlocks.push(
            `nwr["${key}"~"^(${joined})$"]["name"](around:${radiusMeters},${lat},${lng});`,
        );
    }
    return `[out:json][timeout:15];(nwr["place"~"^(city|town|suburb|village|neighbourhood)$"](around:${radiusMeters},${lat},${lng});${featureBlocks.join("")});out center ${QUERY_LIMIT};`;
}

export default async function handler(req, res) {
    if (req.method !== "GET") {
        res.setHeader("Allow", "GET");
        return sendJson(res, 405, { error: "Method not allowed" });
    }

    const query = req.query || {};
    const latRaw = queryValue(query.lat);
    const lngRaw = queryValue(query.lng ?? query.lon);
    const coords = parseCoordinates(latRaw, lngRaw);

    if (!coords) {
        return sendJson(res, 400, {
            code: "INVALID_COORDINATES",
            error: "Valid coordinates (lat and lng) are required.",
        });
    }
    const { lat, lng } = coords;

    let radius = parseInt(queryValue(query.radius), 10);
    if (!Number.isFinite(radius) || radius <= 0) {
        radius = DEFAULT_RADIUS_METERS;
    } else {
        radius = Math.max(MIN_RADIUS_METERS, Math.min(radius, MAX_RADIUS_METERS));
    }

    // Check backoff from a previous 429
    const now = Date.now();
    if (now < blockedUntil) {
        const retryAfter = Math.max(1, Math.ceil((blockedUntil - now) / 1000));
        res.setHeader("Retry-After", String(retryAfter));
        return sendJson(res, 429, {
            code: "RATE_LIMITED",
            error: "Nearby search is busy. Try again in a moment.",
        });
    }

    const rate = limiter.check(req, now);
    if (rate.limited) {
        res.setHeader("Retry-After", String(rate.retryAfter));
        return sendJson(res, 429, {
            code: "RATE_LIMITED",
            error: "Too many nearby searches. Try again in a minute.",
        });
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
    try {
        const overpassQuery = buildOverpassPlacesQuery(lat, lng, radius);
        const headers = {
            "Content-Type": "application/x-www-form-urlencoded",
            Accept: "application/json",
            "User-Agent": `DistanceContext/1.0${OVERPASS_CONTACT ? ` (${OVERPASS_CONTACT})` : ""}`,
        };

        const upstream = await fetch(OVERPASS_BASE_URL, {
            method: "POST",
            headers,
            body: `data=${encodeURIComponent(overpassQuery)}`,
            signal: controller.signal,
        });

        if (upstream.status === 429) {
            const retryHeader = upstream.headers?.get?.("retry-after");
            const waitSec = Math.max(5, parseInt(retryHeader, 10) || 30);
            blockedUntil = Date.now() + waitSec * 1000;
            res.setHeader("Retry-After", String(waitSec));
            return sendJson(res, 429, {
                code: "RATE_LIMITED",
                error: "Nearby search is busy. Try again in a moment.",
            });
        }

        if (!upstream.ok) {
            return sendJson(res, 502, {
                code: "UPSTREAM_ERROR",
                error: "Nearby places are temporarily unavailable.",
            });
        }

        let data;
        try {
            data = await upstream.json();
        } catch (err) {
            if (err?.name === "AbortError" || controller.signal.aborted) {
                throw err;
            }
            return sendJson(res, 502, {
                code: "INVALID_RESPONSE",
                error: "Nearby places returned an invalid response.",
            });
        }
        if (!data || !Array.isArray(data.elements)) {
            return sendJson(res, 502, {
                code: "INVALID_RESPONSE",
                error: "Nearby places returned an invalid response.",
            });
        }

        // Overpass returns HTTP 200 with a `remark` string when its internal
        // query timeout or memory limit fires; refuse to cache these for 24h.
        const remark = typeof data.remark === "string" ? data.remark.trim() : "";
        if (
            remark &&
            (/runtime error|timed\s*out|out of memory/i.test(remark) ||
                data.elements.length === 0)
        ) {
            if (/timed?\s*out/i.test(remark)) {
                return sendJson(res, 504, {
                    code: "TIMEOUT",
                    error: "Nearby search took too long. Try again.",
                });
            }
            return sendJson(res, 502, {
                code: "UPSTREAM_ERROR",
                error: "Nearby places are temporarily unavailable.",
            });
        }

        return sendJson(
            res,
            200,
            data,
            "public, s-maxage=86400, stale-while-revalidate=604800",
        );
    } catch (err) {
        if (err?.name === "AbortError" || controller.signal.aborted) {
            return sendJson(res, 504, {
                code: "TIMEOUT",
                error: "Nearby search took too long. Try again.",
            });
        }
        return sendJson(res, 502, {
            code: "NETWORK_ERROR",
            error: "Nearby search is unavailable. Check your connection and try again.",
        });
    } finally {
        clearTimeout(timeout);
    }
}
