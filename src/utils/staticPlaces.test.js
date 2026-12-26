import { describe, expect, it } from "vitest";
import {
    findStaticPlace,
    isWithinSouthWestBounds,
    nearestStaticPlaces,
    SOUTH_WEST_STATE_CODES,
} from "./staticPlaces";
import places from "../data/southWestPlaces.json";

describe("nearestStaticPlaces", () => {
    const SAGAMU_COORDS = { lat: 6.8477, lng: 3.6441 };
    const ABUJA_COORDS = { lat: 9.0765, lng: 7.3986 };

    it("returns nearby Ogun neighbours for Sagamu within 50 km", () => {
        const results = nearestStaticPlaces(places, SAGAMU_COORDS, {
            stateCode: "NG-OG",
            radiusKm: 50,
            limit: 30,
        });

        expect(results.length).toBeGreaterThan(5);
        expect(results.length).toBeLessThanOrEqual(30);

        // The closest place should be Shagamu/Sagamu itself
        expect(results[0].name.toLowerCase()).toMatch(/sh?agamu/);
        expect(results[0].distanceKm).toBeLessThan(1);

        // All returned results should be in Ogun State
        for (const p of results) {
            expect(p.stateCode).toBe("NG-OG");
            expect(p.distanceKm).toBeLessThanOrEqual(50);
        }

        // Check for presence of neighbours in the list
        const names = results.map((r) => r.name.toLowerCase());
        expect(names).toContain("makun");
    });

    it("filters strictly by stateCode when provided", () => {
        const lagosResults = nearestStaticPlaces(
            places,
            { lat: 6.6, lng: 3.35 },
            {
                stateCode: "NG-LA",
                radiusKm: 50,
            },
        );
        expect(lagosResults.length).toBeGreaterThan(0);
        for (const p of lagosResults) {
            expect(p.stateCode).toBe("NG-LA");
        }

        const oyoResults = nearestStaticPlaces(
            places,
            { lat: 7.3775, lng: 3.947 },
            {
                stateCode: "NG-OY",
                radiusKm: 50,
            },
        );
        expect(oyoResults.length).toBeGreaterThan(0);
        for (const p of oyoResults) {
            expect(p.stateCode).toBe("NG-OY");
        }
    });

    it("honours custom radiusKm bounds", () => {
        const tightResults = nearestStaticPlaces(places, SAGAMU_COORDS, {
            stateCode: "NG-OG",
            radiusKm: 3,
        });

        expect(tightResults.length).toBeGreaterThan(0);
        for (const p of tightResults) {
            expect(p.distanceKm).toBeLessThanOrEqual(3);
        }
    });

    it("honours custom limit", () => {
        const limited = nearestStaticPlaces(places, SAGAMU_COORDS, {
            stateCode: "NG-OG",
            limit: 5,
        });
        expect(limited.length).toBe(5);
    });

    it("returns empty array for null, undefined, or invalid location", () => {
        expect(nearestStaticPlaces(places, null)).toEqual([]);
        expect(nearestStaticPlaces(places, undefined)).toEqual([]);
        expect(nearestStaticPlaces(places, { lat: NaN, lng: 3 })).toEqual([]);
        expect(nearestStaticPlaces(null, SAGAMU_COORDS)).toEqual([]);
    });

    it("returns empty array for stateCode outside South-West region", () => {
        // e.g. Abuja (NG-FC), Rivers (NG-RI), Kano (NG-KN)
        expect(
            nearestStaticPlaces(places, ABUJA_COORDS, { stateCode: "NG-FC" }),
        ).toEqual([]);
        expect(
            nearestStaticPlaces(places, SAGAMU_COORDS, { stateCode: "NG-RI" }),
        ).toEqual([]);
    });

    it("returns empty array when location is geographically outside region even if stateCode is null", () => {
        // Abuja coordinates with no state filter
        const outside = nearestStaticPlaces(places, ABUJA_COORDS, {
            stateCode: null,
            radiusKm: 50,
        });
        expect(outside).toEqual([]);
    });

    it("defines the six South-West state codes", () => {
        expect(SOUTH_WEST_STATE_CODES).toEqual([
            "NG-LA",
            "NG-OG",
            "NG-OY",
            "NG-OS",
            "NG-ON",
            "NG-EK",
        ]);
    });

    it("finds an exact static settlement by name", () => {
        const match = findStaticPlace(places, "  ogijo ");
        expect(match?.name).toBe("Ogijo");
        expect(match?.stateCode).toBe("NG-OG");
        expect(findStaticPlace(places, "not-a-place")).toBe(null);
    });

    it("recognizes the South-West bounding box", () => {
        expect(isWithinSouthWestBounds(6.8477, 3.6441)).toBe(true);
        expect(isWithinSouthWestBounds(9.0765, 7.3986)).toBe(false);
        expect(isWithinSouthWestBounds(NaN, 3.64)).toBe(false);
    });
});
