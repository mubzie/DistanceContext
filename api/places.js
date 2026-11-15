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
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 60;
const rateBuckets = new Map();

export function _resetBackoffForTest() {
    blockedUntil = 0;
}

export function _resetRateLimitForTest() {
    rateBuckets.clear();
}

function clientIp(req) {
    const forwarded = req.headers?.["x-forwarded-for"];
    if (typeof forwarded === "string" && forwarded.trim()) {
        return forwarded.split(",")[0].trim();
    }
    return req.socket?.remoteAddress || "unknown";
}

function isRateLimited(req) {
    const now = Date.now();
    const key = clientIp(req);
    const bucket = rateBuckets.get(key);
    if (!bucket || now - bucket.start >= RATE_LIMIT_WINDOW_MS) {
        rateBuckets.set(key, { start: now, count: 1 });
        return false;
    }
    bucket.count += 1;
    return bucket.count > RATE_LIMIT_MAX;
}

export function _setBlockedUntilForTest(time) {
    blockedUntil = time;
}

function queryValue(value) {
    return Array.isArray(value) ? value[0] : value;
}

function sendJson(res, status, body, cacheControl) {
    if (typeof res.status === "function") {
        res.status(status);
    } else {
        res.statusCode = status;
    }
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    if (cacheControl) res.setHeader("Cache-Control", cacheControl);
    if (typeof res.json === "function") {
        res.json(body);
    } else {
        res.end(JSON.stringify(body));
    }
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
    const lat = Number(latRaw);
    const lng = Number(lngRaw);

    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        return sendJson(res, 400, {
            code: "INVALID_COORDINATES",
            error: "Valid coordinates (lat and lng) are required.",
        });
    }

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

    if (isRateLimited(req)) {
        res.setHeader("Retry-After", "60");
        return sendJson(res, 429, {
            code: "RATE_LIMITED",
            error: "Too many nearby searches. Try again in a minute.",
        });
    }

    try {
        const overpassQuery = buildOverpassPlacesQuery(lat, lng, radius);
        const headers = {
            "Content-Type": "application/x-www-form-urlencoded",
            Accept: "application/json",
            "User-Agent": `DistanceContext/1.0${OVERPASS_CONTACT ? ` (${OVERPASS_CONTACT})` : ""}`,
        };

        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
        let upstream;
        try {
            upstream = await fetch(OVERPASS_BASE_URL, {
                method: "POST",
                headers,
                body: `data=${encodeURIComponent(overpassQuery)}`,
                signal: controller.signal,
            });
        } finally {
            clearTimeout(timeout);
        }

        if (upstream.status === 429) {
            const retryHeader = upstream.headers.get("retry-after");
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

        const data = await upstream.json();
        if (!data || !Array.isArray(data.elements)) {
            return sendJson(res, 502, {
                code: "INVALID_RESPONSE",
                error: "Nearby places returned an invalid response.",
            });
        }

        return sendJson(
            res,
            200,
            data,
            "public, s-maxage=86400, stale-while-revalidate=604800",
        );
    } catch (err) {
        if (err?.name === "AbortError") {
            return sendJson(res, 504, {
                code: "TIMEOUT",
                error: "Nearby search took too long. Try again.",
            });
        }
        return sendJson(res, 502, {
            code: "NETWORK_ERROR",
            error: "Nearby search is unavailable. Check your connection and try again.",
        });
    }
}
