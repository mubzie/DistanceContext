import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchOsrmRoute } from "./routing";

describe("fetchOsrmRoute", () => {
    const originalFetch = globalThis.fetch;
    const start = [6.5244, 3.3792];
    const end = [6.6018, 3.3515];

    afterEach(() => {
        globalThis.fetch = originalFetch;
    });

    it("returns coords and distanceKm on a valid OSRM response", async () => {
        const coords = [
            [3.3792, 6.5244],
            [3.36, 6.56],
            [3.3515, 6.6018],
        ];
        globalThis.fetch = vi.fn().mockResolvedValue({
            ok: true,
            status: 200,
            json: async () => ({
                code: "Ok",
                routes: [{ distance: 12450, geometry: { coordinates: coords } }],
            }),
        });

        const result = await fetchOsrmRoute("driving", start, end);
        expect(result).toEqual({ coords, distanceKm: 12.45 });
        expect(globalThis.fetch).toHaveBeenCalledWith(
            "https://router.project-osrm.org/route/v1/driving/3.3792,6.5244%3B3.3515,6.6018?overview=full&geometries=geojson&alternatives=false",
            expect.objectContaining({ signal: expect.any(AbortSignal) }),
        );
    });

    it("returns null on non-OK HTTP responses without throwing", async () => {
        globalThis.fetch = vi.fn().mockResolvedValue({
            ok: false,
            status: 502,
            json: async () => {
                throw new Error("should not parse HTML");
            },
        });

        await expect(fetchOsrmRoute("foot", start, end)).resolves.toBeNull();
    });

    it("returns null on malformed JSON or invalid OSRM payloads", async () => {
        globalThis.fetch = vi.fn().mockResolvedValue({
            ok: true,
            status: 200,
            json: async () => {
                throw new SyntaxError("Unexpected token");
            },
        });
        await expect(fetchOsrmRoute("foot", start, end)).resolves.toBeNull();

        globalThis.fetch = vi.fn().mockResolvedValue({
            ok: true,
            status: 200,
            json: async () => ({ code: "NoRoute", routes: [] }),
        });
        await expect(fetchOsrmRoute("foot", start, end)).resolves.toBeNull();

        globalThis.fetch = vi.fn().mockResolvedValue({
            ok: true,
            status: 200,
            json: async () => ({
                code: "Ok",
                routes: [{ distance: 500, geometry: { coordinates: [[3.3, 6.5]] } }],
            }),
        });
        await expect(fetchOsrmRoute("foot", start, end)).resolves.toBeNull();
    });

    it("throws AbortError when cancelled by the caller signal", async () => {
        const controller = new AbortController();
        controller.abort();
        globalThis.fetch = vi.fn();

        await expect(
            fetchOsrmRoute("driving", start, end, { signal: controller.signal }),
        ).rejects.toMatchObject({ name: "AbortError" });
        expect(globalThis.fetch).not.toHaveBeenCalled();
    });

    it("returns null on internal timeout without blaming caller signal", async () => {
        globalThis.fetch = vi.fn().mockImplementation(
            (_url, { signal }) =>
                new Promise((_, reject) => {
                    signal.addEventListener("abort", () => {
                        const err = new Error("Aborted");
                        err.name = "AbortError";
                        reject(err);
                    });
                }),
        );

        await expect(
            fetchOsrmRoute("driving", start, end, { timeoutMs: 5 }),
        ).resolves.toBeNull();
    });
});
