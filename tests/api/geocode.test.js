import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import handler, {
    _resetBackoffForTest,
    _resetRateLimitForTest,
    _setBlockedUntilForTest,
} from "../../api/geocode.js";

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

describe("api/geocode handler", () => {
    const originalFetch = globalThis.fetch;

    beforeEach(() => {
        _resetBackoffForTest();
        _resetRateLimitForTest();
    });

    afterEach(() => {
        globalThis.fetch = originalFetch;
    });

    it("rejects non-GET methods with 405", async () => {
        const req = { method: "POST", query: { q: "Yaba" } };
        const res = mockResponse();
        await handler(req, res);
        expect(res.statusCode).toBe(405);
        expect(res.headers.allow).toBe("GET");
    });

    it("rejects unsupported modes with 400", async () => {
        const req = { method: "GET", query: { mode: "batch", q: "Yaba" } };
        const res = mockResponse();
        await handler(req, res);
        expect(res.statusCode).toBe(400);
        expect(res.body.code).toBe("INVALID_MODE");
    });

    it("validates short search queries with 400", async () => {
        const req = { method: "GET", query: { mode: "search", q: "a" } };
        const res = mockResponse();
        await handler(req, res);
        expect(res.statusCode).toBe(400);
        expect(res.body.code).toBe("INVALID_QUERY");
    });

    it("validates malformed viewbox with 400", async () => {
        const req = {
            method: "GET",
            query: { mode: "search", q: "Yaba", viewbox: "1,2,3" },
        };
        const res = mockResponse();
        await handler(req, res);
        expect(res.statusCode).toBe(400);
        expect(res.body.code).toBe("INVALID_VIEWBOX");
    });

    it("validates missing, blank, and out-of-range coordinates on reverse with 400", async () => {
        for (const query of [
            { mode: "reverse", lat: "", lon: "3.3" },
            { mode: "reverse", lat: "   ", lon: "3.3" },
            { mode: "reverse", lat: "95", lon: "3.3" },
            { mode: "reverse", lat: "6.5", lon: "185" },
            { mode: "reverse", lat: "abc", lon: "3.3" },
        ]) {
            const res = mockResponse();
            await handler({ method: "GET", query }, res);
            expect(res.statusCode).toBe(400);
            expect(res.body.code).toBe("INVALID_COORDINATES");
        }
    });

    it("returns 200 and CDN cache headers for forward search", async () => {
        const results = [
            { name: "Yaba", lat: "6.5115", lon: "3.37", display_name: "Yaba, Lagos" },
        ];
        globalThis.fetch = vi.fn().mockResolvedValue({
            ok: true,
            status: 200,
            json: async () => results,
        });

        const req = {
            method: "GET",
            query: {
                mode: "search",
                q: "Yaba",
                viewbox: "1.37,8.52,5.37,4.52",
            },
        };
        const res = mockResponse();
        await handler(req, res);

        expect(res.statusCode).toBe(200);
        expect(res.body).toEqual(results);
        expect(res.headers["cache-control"]).toBe(
            "public, s-maxage=3600, stale-while-revalidate=86400",
        );
    });

    it("returns 200 for reverse search via Node res.end fallback too", async () => {
        const result = {
            lat: "6.5115",
            lon: "3.37",
            address: { suburb: "Yaba", state: "Lagos State", "ISO3166-2-lvl4": "NG-LA" },
        };
        globalThis.fetch = vi.fn().mockResolvedValue({
            ok: true,
            status: 200,
            json: async () => result,
        });

        const res = {
            statusCode: 200,
            headers: {},
            body: null,
            setHeader(k, v) {
                this.headers[k.toLowerCase()] = v;
            },
            end(payload) {
                this.body = JSON.parse(payload);
            },
        };

        await handler(
            { method: "GET", query: { mode: "reverse", lat: "6.5115", lon: "3.37" } },
            res,
        );
        expect(res.statusCode).toBe(200);
        expect(res.body.address.suburb).toBe("Yaba");
    });

    it("maps empty forward search results to 404 NOT_FOUND", async () => {
        globalThis.fetch = vi.fn().mockResolvedValue({
            ok: true,
            status: 200,
            json: async () => [],
        });

        const req = { method: "GET", query: { mode: "search", q: "NowhereCity" } };
        const res = mockResponse();
        await handler(req, res);

        expect(res.statusCode).toBe(404);
        expect(res.body.code).toBe("NOT_FOUND");
    });

    it("returns 502 INVALID_RESPONSE on malformed JSON from upstream", async () => {
        globalThis.fetch = vi.fn().mockResolvedValue({
            ok: true,
            status: 200,
            json: async () => {
                throw new SyntaxError("Unexpected token");
            },
        });

        const req = { method: "GET", query: { mode: "search", q: "Yaba" } };
        const res = mockResponse();
        await handler(req, res);

        expect(res.statusCode).toBe(502);
        expect(res.body.code).toBe("INVALID_RESPONSE");
    });

    it("handles upstream 429 and backs off subsequent requests", async () => {
        globalThis.fetch = vi.fn().mockResolvedValue({
            ok: false,
            status: 429,
            headers: new Headers({ "retry-after": "20" }),
        });

        const res1 = mockResponse();
        await handler({ method: "GET", query: { q: "Yaba" } }, res1);
        expect(res1.statusCode).toBe(429);
        expect(res1.body.code).toBe("RATE_LIMITED");
        expect(res1.headers["retry-after"]).toBe("20");

        globalThis.fetch = vi.fn();
        const res2 = mockResponse();
        await handler({ method: "GET", query: { q: "Ikeja" } }, res2);
        expect(res2.statusCode).toBe(429);
        expect(globalThis.fetch).not.toHaveBeenCalled();

        _setBlockedUntilForTest(0);
    });

    it("rate limits a client after 60 requests in a minute", async () => {
        globalThis.fetch = vi.fn().mockResolvedValue({
            ok: true,
            status: 200,
            json: async () => [{ name: "Yaba", lat: "6.5", lon: "3.3" }],
        });

        const req = {
            method: "GET",
            query: { q: "Yaba" },
            headers: { "x-forwarded-for": "198.51.100.42" },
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

    it("handles upstream timeout as 504", async () => {
        const abortError = new Error("Abort");
        abortError.name = "AbortError";
        globalThis.fetch = vi.fn().mockRejectedValue(abortError);

        const res = mockResponse();
        await handler({ method: "GET", query: { q: "Yaba" } }, res);
        expect(res.statusCode).toBe(504);
        expect(res.body.code).toBe("TIMEOUT");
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
            const pending = handler({ method: "GET", query: { q: "Yaba" } }, res);
            await vi.advanceTimersByTimeAsync(8000);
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
                json: async () => [{ name: "Yaba", lat: "6.5", lon: "3.3" }],
            });

            const req = {
                method: "GET",
                query: { q: "Yaba" },
                headers: { "x-forwarded-for": "198.51.100.99" },
            };

            for (let i = 0; i < 60; i++) {
                await handler(req, mockResponse());
            }

            vi.advanceTimersByTime(45_000);
            const limited = mockResponse();
            await handler(req, limited);
            expect(limited.statusCode).toBe(429);
            expect(limited.headers["retry-after"]).toBe("15");
        } finally {
            vi.useRealTimers();
        }
    });
});
