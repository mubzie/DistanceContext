import { describe, expect, it } from "vitest";
import places from "./southWestPlaces.json";

const ALLOWED_STATE_CODES = [
    "NG-LA",
    "NG-OG",
    "NG-OY",
    "NG-OS",
    "NG-ON",
    "NG-EK",
];

const ALLOWED_PLACE_TYPES = [
    "city",
    "town",
    "village",
    "neighbourhood",
];

const STATE_CAPITALS = [
    { name: "Ikeja", stateCode: "NG-LA" },
    { name: "Abeokuta", stateCode: "NG-OG" },
    { name: "Ibadan", stateCode: "NG-OY" },
    { name: "Osogbo", stateCode: "NG-OS" },
    { name: "Akure", stateCode: "NG-ON" },
    { name: "Ado-Ekiti", stateCode: "NG-EK" },
];

describe("southWestPlaces dataset", () => {
    it("exists and contains more than 500 places", () => {
        expect(Array.isArray(places)).toBe(true);
        expect(places.length).toBeGreaterThan(500);
    });

    it("assigns each entry to one of the six South-West state codes", () => {
        const allowed = new Set(ALLOWED_STATE_CODES);
        for (const place of places) {
            expect(allowed.has(place.stateCode)).toBe(true);
            expect(place.state).toBeTruthy();
        }
    });

    it("contains each of the six state capitals", () => {
        for (const capital of STATE_CAPITALS) {
            const match = places.find(
                (p) =>
                    p.name.toLowerCase() === capital.name.toLowerCase() &&
                    p.stateCode === capital.stateCode,
            );
            expect(
                match,
                `Missing capital: ${capital.name} in ${capital.stateCode}`,
            ).toBeDefined();
        }
    });

    it("has unique IDs across all entries", () => {
        const ids = new Set(places.map((p) => p.id));
        expect(ids.size).toBe(places.length);
    });

    it("has finite coordinates within South-West / Nigeria bounds", () => {
        for (const place of places) {
            expect(Number.isFinite(place.lat)).toBe(true);
            expect(Number.isFinite(place.lng)).toBe(true);
            expect(place.lat).toBeGreaterThanOrEqual(5.0);
            expect(place.lat).toBeLessThanOrEqual(10.0);
            expect(place.lng).toBeGreaterThanOrEqual(2.5);
            expect(place.lng).toBeLessThanOrEqual(7.0);
        }
    });

    it("uses only allowed placeType values", () => {
        const allowedTypes = new Set(ALLOWED_PLACE_TYPES);
        for (const place of places) {
            expect(allowedTypes.has(place.placeType)).toBe(true);
        }
    });
});
