import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import handler, {
    buildOverpassPlacesQuery,
    _rateBucketCountForTest,
    _resetBackoffForTest,
    _resetRateLimitForTest,
    _setBlockedUntilForTest,
} from "../../api/places.js";

function mockResponse() {
    const res = {
        statusCode: 200,
        headers: {},
        body: null,
        status(code) {
            this.statusCode = code;
            return this;
        },
        setHeader(key, value) {
            this.headers[key.toLowerCase()] = value;
            return this;
        },
        json(data) {
            this.body = data;
            return this;
        },
        end(data) {
            if (data && typeof data === "string") {
                try {
                    this.body = JSON.parse(data);
                } catch {
                    this.body = data;
                }
            }
            return this;
        },
    };
    return res;
}

describe("api/places buildOverpassPlacesQuery", () => {
    it("builds query with nwr, radius, coordinates, and out center 100", () => {
        const query = buildOverpassPlacesQuery(6.845, 3.642, 10000);
        expect(query).toContain("[out:json][timeout:15];");
        expect(query).toContain(
            'nwr["place"~"^(city|town|suburb|village|neighbourhood)$"](around:10000,6.845,3.642);',
        );
        expect(query).toContain('nwr["amenity"~"^(');
        expect(query).toContain('nwr["railway"~"^(');
        expect(query).toContain('nwr["tourism"~"^(');
        expect(query).toContain('nwr["shop"~"^(');
        expect(query).toContain("out center 100;");
    });
});

describe("api/places handler", () => {
    const originalFetch = globalThis.fetch;

    beforeEach(() => {
        _resetBackoffForTest();
        _resetRateLimitForTest();
    });

    afterEach(() => {
        globalThis.fetch = originalFetch;
    });

    it("rejects non-GET methods with 405", async () => {
        const req = { method: "POST", query: { lat: "6.5", lng: "3.3" } };
        const res = mockResponse();
        await handler(req, res);
        expect(res.statusCode).toBe(405);
        expect(res.headers.allow).toBe("GET");
    });

    it("validates missing, blank, or out-of-range coordinates with 400", async () => {
        for (const query of [
            { lat: "invalid", lng: "3.3" },
            { lat: "6.5" },
            { lat: "", lng: "3.3" },
            { lat: "   ", lng: "3.3" },
            { lat: "91", lng: "3.3" },
            { lat: "6.5", lng: "-181" },
        ]) {
            const res = mockResponse();
            await handler({ method: "GET", query }, res);
            expect(res.statusCode).toBe(400);
            expect(res.body.code).toBe("INVALID_COORDINATES");
        }
    });

    it("returns successful Overpass places with CDN caching headers", async () => {
        const mockElements = [
            { type: "node", id: 1, lat: 6.84, lon: 3.64, tags: { name: "Sagamu", place: "town" } },
        ];
        globalThis.fetch = vi.fn().mockResolvedValue({
            ok: true,
            status: 200,
            json: async () => ({ elements: mockElements }),
        });

        const req = { method: "GET", query: { lat: "6.84", lng: "3.64", radius: "10000" } };
        const res = mockResponse();
        await handler(req, res);

        expect(res.statusCode).toBe(200);
        expect(res.body.elements).toHaveLength(1);
        expect(res.body.elements[0].tags.name).toBe("Sagamu");
        expect(res.headers["cache-control"]).toBe(
            "public, s-maxage=86400, stale-while-revalidate=604800",
        );
    });

    it("handles upstream 429 and backs off subsequent requests", async () => {
        globalThis.fetch = vi.fn().mockResolvedValue({
            ok: false,
            status: 429,
            headers: new Headers({ "retry-after": "25" }),
        });

        const req1 = { method: "GET", query: { lat: "6.84", lng: "3.64" } };
        const res1 = mockResponse();
        await handler(req1, res1);

        expect(res1.statusCode).toBe(429);
        expect(res1.body.code).toBe("RATE_LIMITED");
        expect(res1.headers["retry-after"]).toBe("25");

        // Second request should be rejected immediately by backoff without calling fetch
        globalThis.fetch = vi.fn();
        const req2 = { method: "GET", query: { lat: "6.84", lng: "3.64" } };
        const res2 = mockResponse();
        await handler(req2, res2);

        expect(res2.statusCode).toBe(429);
        expect(res2.body.code).toBe("RATE_LIMITED");
        expect(globalThis.fetch).not.toHaveBeenCalled();
    });

    it("handles upstream 502 error", async () => {
        globalThis.fetch = vi.fn().mockResolvedValue({
            ok: false,
            status: 502,
        });

        const req = { method: "GET", query: { lat: "6.84", lng: "3.64" } };
        const res = mockResponse();
        await handler(req, res);

        expect(res.statusCode).toBe(502);
        expect(res.body.code).toBe("UPSTREAM_ERROR");
    });

    it("handles upstream timeout as 504", async () => {
        const abortError = new Error("Abort");
        abortError.name = "AbortError";
        globalThis.fetch = vi.fn().mockRejectedValue(abortError);

        const req = { method: "GET", query: { lat: "6.84", lng: "3.64" } };
        const res = mockResponse();
        await handler(req, res);

        expect(res.statusCode).toBe(504);
        expect(res.body.code).toBe("TIMEOUT");
    });

    it("rate limits a client after 60 requests in a minute", async () => {
        globalThis.fetch = vi.fn().mockResolvedValue({
            ok: true,
            status: 200,
            json: async () => ({ elements: [] }),
        });

        const req = {
            method: "GET",
            query: { lat: "6.84", lng: "3.64" },
            headers: { "x-forwarded-for": "203.0.113.7" },
        };

        for (let i = 0; i < 60; i++) {
            const res = mockResponse();
            await handler(req, res);
            expect(res.statusCode).toBe(200);
        }

        const limited = mockResponse();
        await handler(req, limited);
        expect(limited.statusCode).toBe(429);
        expect(limited.body.code).toBe("RATE_LIMITED");
        expect(limited.headers["retry-after"]).toBe("60");
    });

    it("caps rate-limit bucket growth under many distinct client IPs", async () => {
        globalThis.fetch = vi.fn().mockResolvedValue({
            ok: true,
            status: 200,
            json: async () => ({ elements: [] }),
        });

        for (let i = 0; i < 2050; i++) {
            const res = mockResponse();
            await handler(
                {
                    method: "GET",
                    query: { lat: "6.84", lng: "3.64" },
                    headers: { "x-forwarded-for": `203.0.113.${i}` },
                },
                res,
            );
            expect(res.statusCode).toBe(200);
        }

        expect(_rateBucketCountForTest()).toBeLessThanOrEqual(2000);
    });

    it("rejects Overpass 200 OK timeout remarks without caching", async () => {
        globalThis.fetch = vi.fn().mockResolvedValue({
            ok: true,
            status: 200,
            json: async () => ({
                elements: [],
                remark: 'runtime error: Query timed out in "query" at line 1 after 15 seconds.',
            }),
        });

        const res = mockResponse();
        await handler({ method: "GET", query: { lat: "6.84", lng: "3.64" } }, res);

        expect(res.statusCode).toBe(504);
        expect(res.body.code).toBe("TIMEOUT");
        expect(res.headers["cache-control"]).toBeUndefined();
    });

    it("rejects Overpass 200 OK runtime error remarks even with partial elements", async () => {
        globalThis.fetch = vi.fn().mockResolvedValue({
            ok: true,
            status: 200,
            json: async () => ({
                elements: [{ type: "node", id: 1, tags: { name: "Partial" } }],
                remark: "runtime error: Query ran out of memory in \"query\".",
            }),
        });

        const res = mockResponse();
        await handler({ method: "GET", query: { lat: "6.84", lng: "3.64" } }, res);

        expect(res.statusCode).toBe(502);
        expect(res.body.code).toBe("UPSTREAM_ERROR");
        expect(res.headers["cache-control"]).toBeUndefined();
    });

    it("returns 504 TIMEOUT when reading the upstream response body exceeds timeout", async () => {
        vi.useFakeTimers();
        try {
            globalThis.fetch = vi.fn().mockImplementation((_url, { signal }) =>
                Promise.resolve({
                    ok: true,
                    status: 200,
                    json: () =>
                        new Promise((_resolve, reject) => {
                            signal.addEventListener("abort", () => {
                                const err = new Error("Aborted");
                                err.name = "AbortError";
                                reject(err);
                            });
                        }),
                }),
            );

            const res = mockResponse();
            const pending = handler(
                { method: "GET", query: { lat: "6.84", lng: "3.64" } },
                res,
            );
            await vi.advanceTimersByTimeAsync(12000);
            await pending;

            expect(res.statusCode).toBe(504);
            expect(res.body.code).toBe("TIMEOUT");
        } finally {
            vi.useRealTimers();
        }
    });

    it("reports remaining window seconds in Retry-After when rate limited", async () => {
        vi.useFakeTimers();
        try {
            vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
            globalThis.fetch = vi.fn().mockResolvedValue({
                ok: true,
                status: 200,
                json: async () => ({ elements: [] }),
            });

            const req = {
                method: "GET",
                query: { lat: "6.84", lng: "3.64" },
                headers: { "x-forwarded-for": "203.0.113.99" },
            };

            for (let i = 0; i < 60; i++) {
                await handler(req, mockResponse());
            }

            vi.advanceTimersByTime(42_000);
            const limited = mockResponse();
            await handler(req, limited);
            expect(limited.statusCode).toBe(429);
            expect(limited.headers["retry-after"]).toBe("18");
        } finally {
            vi.useRealTimers();
        }
    });
});
