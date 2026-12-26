import { describe, it, expect, vi } from "vitest";
import {
    collectStagedPlaces,
    coordKey,
    normalizeElements,
    resolveActivePlaces,
} from "./useNearbyPlaces.js";

describe("useNearbyPlaces normalizeElements", () => {
    const originLat = 6.84;
    const originLng = 3.64;

    it("normalizes node elements with direct lat/lon", () => {
        const raw = [
            {
                type: "node",
                id: 1,
                lat: 6.845,
                lon: 3.642,
                tags: { name: "Sagamu Town Hall", amenity: "townhall" },
            },
        ];

        const result = normalizeElements(raw, originLat, originLng);
        expect(result).toHaveLength(1);
        expect(result[0].name).toBe("Sagamu Town Hall");
        expect(result[0].lat).toBe(6.845);
        expect(result[0].lng).toBe(3.642);
        expect(result[0].distanceKm).toBeGreaterThan(0);
    });

    it("normalizes way/relation elements with center.lat/center.lon", () => {
        const raw = [
            {
                type: "way",
                id: 100,
                center: { lat: 6.85, lon: 3.65 },
                tags: { name: "Olabisi Onabanjo University Teaching Hospital", amenity: "hospital" },
            },
        ];

        const result = normalizeElements(raw, originLat, originLng);
        expect(result).toHaveLength(1);
        expect(result[0].name).toBe("Olabisi Onabanjo University Teaching Hospital");
        expect(result[0].lat).toBe(6.85);
        expect(result[0].lng).toBe(3.65);
    });

    it("skips elements without names or without valid coordinates", () => {
        const raw = [
            { type: "node", id: 1, lat: 6.84, lon: 3.64 }, // no name
            { type: "node", id: 2, tags: { name: "Mystery Spot" } }, // no coordinates
            { type: "way", id: 3, center: { lat: NaN, lon: 3.64 }, tags: { name: "Bad Coord" } },
        ];

        const result = normalizeElements(raw, originLat, originLng);
        expect(result).toHaveLength(0);
    });

    it("deduplicates identical names and clusters close coordinates", () => {
        const raw = [
            {
                type: "node",
                id: 1,
                lat: 6.8401,
                lon: 3.6401,
                tags: { name: "Sagamu Central Mosque", amenity: "place_of_worship" },
            },
            {
                type: "node",
                id: 2,
                lat: 6.8402,
                lon: 3.6402,
                tags: { name: "Sagamu Central Mosque", amenity: "place_of_worship" },
            },
            {
                type: "node",
                id: 3,
                lat: 6.8401,
                lon: 3.6401,
                tags: { name: "Mosque Gate", amenity: "police" }, // higher weight at same coord cluster
            },
        ];

        const result = normalizeElements(raw, originLat, originLng);
        // Only 1 item at 6.840, 3.640 cluster; higher score wins
        expect(result).toHaveLength(1);
        expect(result[0].name).toBe("Mosque Gate");
    });

    it("ranks higher-weighted settlements/amenities and closer distances higher", () => {
        const raw = [
            {
                type: "node",
                id: 1,
                lat: 6.85,
                lon: 3.65,
                tags: { name: "Neighbourhood Corner", place: "neighbourhood" }, // weight 1
            },
            {
                type: "node",
                id: 2,
                lat: 6.85,
                lon: 3.65,
                tags: { name: "Sagamu City", place: "city" }, // weight 5
            },
        ];

        const result = normalizeElements(raw, originLat, originLng);
        expect(result[0].name).toBe("Sagamu City");
    });
});

describe("useNearbyPlaces collectStagedPlaces", () => {
    it("stops after the first stage when enough places are returned", async () => {
        const fetcher = vi.fn().mockResolvedValue({
            elements: [
                { type: "node", id: 1, tags: { name: "A" } },
                { type: "node", id: 2, tags: { name: "B" } },
            ],
        });

        const collected = await collectStagedPlaces(
            [10000, 25000],
            fetcher,
            (items) => items.length >= 2,
        );
        expect(collected).toHaveLength(2);
        expect(fetcher).toHaveBeenCalledTimes(1);
        expect(fetcher).toHaveBeenCalledWith(10000);
    });

    it("widens to later stages when stage 1 fails or is sparse", async () => {
        const fetcher = vi
            .fn()
            .mockRejectedValueOnce(Object.assign(new Error("Places API HTTP 502"), { status: 502 }))
            .mockResolvedValueOnce({
                elements: [
                    { type: "node", id: 1, tags: { name: "A" } },
                    { type: "node", id: 2, tags: { name: "B" } },
                ],
            });

        const collected = await collectStagedPlaces(
            [10000, 25000],
            fetcher,
            (items) => items.length >= 2,
        );
        expect(collected).toHaveLength(2);
        expect(fetcher).toHaveBeenCalledTimes(2);
    });

    it("throws the stage error when every stage fails instead of masking as empty", async () => {
        const err = Object.assign(new Error("Places API HTTP 502"), { status: 502 });
        const fetcher = vi.fn().mockRejectedValue(err);

        await expect(
            collectStagedPlaces([10000, 25000], fetcher, (items) => items.length >= 2),
        ).rejects.toThrow("Places API HTTP 502");
    });

    it("returns empty array without throwing when a stage succeeds with zero places", async () => {
        const fetcher = vi
            .fn()
            .mockResolvedValueOnce({ elements: [] })
            .mockRejectedValueOnce(new Error("Places API HTTP 502"));

        const collected = await collectStagedPlaces(
            [10000, 25000],
            fetcher,
            (items) => items.length >= 2,
        );
        expect(collected).toEqual([]);
    });

    it("rethrows 429 and AbortError immediately without trying later stages", async () => {
        const rateLimitErr = Object.assign(new Error("Busy"), { status: 429 });
        const fetcher429 = vi.fn().mockRejectedValue(rateLimitErr);
        await expect(collectStagedPlaces([10000, 25000], fetcher429)).rejects.toBe(
            rateLimitErr,
        );
        expect(fetcher429).toHaveBeenCalledTimes(1);

        const abortErr = Object.assign(new Error("Aborted"), { name: "AbortError" });
        const fetcherAbort = vi.fn().mockRejectedValue(abortErr);
        await expect(collectStagedPlaces([10000, 25000], fetcherAbort)).rejects.toBe(
            abortErr,
        );
        expect(fetcherAbort).toHaveBeenCalledTimes(1);
    });
});

describe("useNearbyPlaces resolveActivePlaces", () => {
    it("hides previous coordinates' live places until the new coordinate resolves", () => {
        const lagosKey = coordKey(6.5244, 3.3792);
        const ibadanKey = coordKey(7.3776, 3.9059);
        const lagosPlaces = [{ name: "Yaba", lat: 6.5115, lng: 3.37 }];
        const state = { key: lagosKey, items: lagosPlaces };

        expect(resolveActivePlaces(state, lagosKey)).toBe(lagosPlaces);
        expect(resolveActivePlaces(state, ibadanKey)).toEqual([]);
        expect(resolveActivePlaces(state, null)).toEqual([]);
    });
});
