export function queryValue(value) {
    return Array.isArray(value) ? value[0] : value;
}

export function sendJson(res, status, body, cacheControl) {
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

export function parseCoordinates(latRaw, lngRaw) {
    if (
        latRaw == null ||
        lngRaw == null ||
        String(latRaw).trim() === "" ||
        String(lngRaw).trim() === ""
    ) {
        return null;
    }
    const lat = Number(latRaw);
    const lng = Number(lngRaw);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
    return { lat, lng };
}

export function isValidViewbox(value) {
    if (value == null || String(value).trim() === "") return true;
    const parts = String(value).split(",");
    if (parts.length !== 4 || parts.some((part) => part.trim() === "")) {
        return false;
    }
    const nums = parts.map(Number);
    if (nums.some((n) => !Number.isFinite(n))) return false;
    const [left, top, right, bottom] = nums;
    return (
        left >= -180 &&
        left <= 180 &&
        right >= -180 &&
        right <= 180 &&
        top >= -90 &&
        top <= 90 &&
        bottom >= -90 &&
        bottom <= 90
    );
}

export function clientIp(req) {
    const forwarded = req.headers?.["x-forwarded-for"];
    if (typeof forwarded === "string" && forwarded.trim()) {
        return forwarded.split(",")[0].trim();
    }
    return req.socket?.remoteAddress || "unknown";
}

export function createRateLimiter({
    windowMs = 60_000,
    max = 60,
    maxBuckets = 2000,
} = {}) {
    const buckets = new Map();

    function pruneExpired(now) {
        for (const [key, entry] of buckets) {
            if (now - entry.start >= windowMs) {
                buckets.delete(key);
            }
        }
    }

    function check(req, now = Date.now()) {
        const key = clientIp(req);
        const bucket = buckets.get(key);
        if (!bucket || now - bucket.start >= windowMs) {
            if (!bucket && buckets.size >= maxBuckets) {
                pruneExpired(now);
                while (buckets.size >= maxBuckets) {
                    const oldestKey = buckets.keys().next().value;
                    if (oldestKey === undefined) break;
                    buckets.delete(oldestKey);
                }
            }
            buckets.delete(key);
            buckets.set(key, { start: now, count: 1 });
            return { limited: false, retryAfter: 0 };
        }
        bucket.count += 1;
        if (bucket.count > max) {
            const remainingMs = Math.max(0, windowMs - (now - bucket.start));
            return {
                limited: true,
                retryAfter: Math.max(1, Math.ceil(remainingMs / 1000)),
            };
        }
        return { limited: false, retryAfter: 0 };
    }

    function isLimited(req, now = Date.now()) {
        return check(req, now).limited;
    }

    function reset() {
        buckets.clear();
    }

    return {
        check,
        isLimited,
        reset,
        _sizeForTest: () => buckets.size,
    };
}
