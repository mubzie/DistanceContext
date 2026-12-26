import {
    createRateLimiter,
    isValidViewbox,
    parseCoordinates,
    queryValue,
    sendJson,
} from "./_http.js";

const NOMINATIM_BASE_URL =
    process.env.NOMINATIM_BASE_URL || "https://nominatim.openstreetmap.org";
const NOMINATIM_CONTACT = process.env.NOMINATIM_CONTACT;

// Bail out of a slow/hung upstream instead of holding the serverless function
// open until the platform execution cap. The client already times out at 10s
// (src/utils/geocode.js), so the server conversing should abort first to return
// a definitive 504 rather than a wall-clock timeout.
const UPSTREAM_TIMEOUT_MS = 8000;

let blockedUntil = 0;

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

export function _setBlockedUntilForTest(time) {
    blockedUntil = time;
}

function upstreamUrl(mode, query) {
    const url = new URL(
        mode === "reverse"
            ? "/reverse"
            : "/search",
        NOMINATIM_BASE_URL,
    );

    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("accept-language", "en");
    url.searchParams.set("addressdetails", "1");

    if (mode === "reverse") {
        url.searchParams.set("lat", String(query.lat));
        url.searchParams.set("lon", String(query.lng));
        url.searchParams.set("zoom", "14");
    } else {
        url.searchParams.set("q", query.q);
        url.searchParams.set("limit", "5");
        if (query.viewbox) url.searchParams.set("viewbox", query.viewbox);
    }

    return url;
}

export default async function handler(req, res) {
    if (req.method !== "GET") {
        res.setHeader("Allow", "GET");
        return sendJson(res, 405, { error: "Method not allowed" });
    }

    const query = req.query || {};
    const mode = queryValue(query.mode) || "search";

    if (mode !== "search" && mode !== "reverse") {
        return sendJson(res, 400, {
            code: "INVALID_MODE",
            error: "Unsupported geocoding mode.",
        });
    }

    const q = String(queryValue(query.q) || "").trim();
    if (mode === "search" && q.length < 2) {
        return sendJson(res, 400, {
            code: "INVALID_QUERY",
            error: "Enter at least two characters to search for a location.",
        });
    }

    const viewbox = queryValue(query.viewbox);
    if (mode === "search" && !isValidViewbox(viewbox)) {
        return sendJson(res, 400, {
            code: "INVALID_VIEWBOX",
            error: "Invalid search viewbox.",
        });
    }

    let coords = null;
    if (mode === "reverse") {
        coords = parseCoordinates(queryValue(query.lat), queryValue(query.lon));
        if (!coords) {
            return sendJson(res, 400, {
                code: "INVALID_COORDINATES",
                error: "Valid coordinates are required.",
            });
        }
    }

    const now = Date.now();
    if (now < blockedUntil) {
        const retryAfter = Math.max(1, Math.ceil((blockedUntil - now) / 1000));
        res.setHeader("Retry-After", String(retryAfter));
        return sendJson(res, 429, {
            code: "RATE_LIMITED",
            error: "Location search is busy. Try again in a moment.",
        });
    }

    const rate = limiter.check(req, now);
    if (rate.limited) {
        res.setHeader("Retry-After", String(rate.retryAfter));
        return sendJson(res, 429, {
            code: "RATE_LIMITED",
            error: "Too many location searches. Try again in a minute.",
        });
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
    try {
        const headers = {
            Accept: "application/json",
            "User-Agent": `DistanceContext/1.0${NOMINATIM_CONTACT ? ` (${NOMINATIM_CONTACT})` : ""}`,
        };
        const upstream = await fetch(
            upstreamUrl(mode, {
                q,
                lat: coords?.lat,
                lng: coords?.lng,
                viewbox,
            }),
            { headers, signal: controller.signal },
        );

        if (upstream.status === 429) {
            const retryHeader = upstream.headers?.get?.("retry-after");
            const waitSec = Math.max(5, parseInt(retryHeader, 10) || 30);
            blockedUntil = Date.now() + waitSec * 1000;
            res.setHeader("Retry-After", String(waitSec));
            return sendJson(res, 429, {
                code: "RATE_LIMITED",
                error: "Location search is busy. Try again in a moment.",
            });
        }

        if (!upstream.ok) {
            return sendJson(res, 502, {
                code: "UPSTREAM_ERROR",
                error: "Location search is temporarily unavailable.",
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
                error: "Location search returned an invalid response.",
            });
        }

        if (mode === "search" && !Array.isArray(data)) {
            return sendJson(res, 502, {
                code: "INVALID_RESPONSE",
                error: "Location search returned an invalid response.",
            });
        }

        if (mode === "search" && data.length === 0) {
            return sendJson(res, 404, {
                code: "NOT_FOUND",
                error: `Location "${q}" was not found.`,
            });
        }

        if (mode === "reverse" && (!data || typeof data !== "object" || data.error)) {
            return sendJson(res, 404, {
                code: "NOT_FOUND",
                error: "Location was not found.",
            });
        }

        return sendJson(
            res,
            200,
            data,
            "public, s-maxage=3600, stale-while-revalidate=86400",
        );
    } catch (err) {
        // An abort from the timeout above is a definitive "took too long",
        // distinct from a genuine upstream/network failure.
        if (err?.name === "AbortError" || controller.signal.aborted) {
            return sendJson(res, 504, {
                code: "TIMEOUT",
                error: "Location search took too long. Try again.",
            });
        }
        return sendJson(res, 502, {
            code: "NETWORK_ERROR",
            error: "Location search is unavailable. Check your connection and try again.",
        });
    } finally {
        clearTimeout(timeout);
    }
}
