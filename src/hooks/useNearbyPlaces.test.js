import { describe, it, expect } from "vitest";
import { normalizeElements } from "./useNearbyPlaces.js";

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
