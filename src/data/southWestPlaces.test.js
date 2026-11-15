import { describe, expect, it } from "vitest";
import places from "./southWestPlaces.json";
import {
    findStaticPlace,
    nearestStaticPlaces,
    isSouthWestState,
} from "../utils/staticPlaces";
import { shouldUseLagosFallback } from "../utils/location";
import { haversineDistanceKm } from "../utils/distance";

const LAGOS_CENTER = { lat: 6.5244, lng: 3.3792 };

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

    it("has unique display names within each state", () => {
        const seen = new Map();
        for (const place of places) {
            const key = `${place.stateCode}|${place.name.toLowerCase()}`;
            expect(
                seen.has(key),
                `Duplicate name in ${place.state}: ${place.name}`,
            ).toBe(false);
            seen.set(key, place.id);
        }
    });

    it("resolves Ogijo by its exact static name", () => {
        const match = findStaticPlace(places, "Ogijo");
        expect(match?.name).toBe("Ogijo");
        expect(match?.stateCode).toBe("NG-OG");
    });

    it("uses the local Ogijo spelling, not the GeoNames primary Ogigo", () => {
        const ogijo = places.find(
            (p) => p.name === "Ogijo" && p.stateCode === "NG-OG",
        );
        expect(ogijo).toBeDefined();
        expect(places.some((p) => p.name === "Ogigo")).toBe(false);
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

describe("southWestPlaces matrix acceptance", () => {
    const testCases = [
        { name: "Sagamu", state: "Ogun", code: "NG-OG", lat: 6.848, lng: 3.646 },
        { name: "Abeokuta", state: "Ogun", code: "NG-OG", lat: 7.147, lng: 3.361 },
        { name: "Ibadan", state: "Oyo", code: "NG-OY", lat: 7.377, lng: 3.947 },
        { name: "Osogbo", state: "Osun", code: "NG-OS", lat: 7.782, lng: 4.541 },
        { name: "Akure", state: "Ondo", code: "NG-ON", lat: 7.257, lng: 5.205 },
        { name: "Ado-Ekiti", state: "Ekiti", code: "NG-EK", lat: 7.621, lng: 5.221 },
    ];

    it("finds nearby static places in each of the 6 South-West centers without Lagos landmarks", () => {
        for (const tc of testCases) {
            expect(isSouthWestState(tc.code)).toBe(true);
            const nearby = nearestStaticPlaces(places, { lat: tc.lat, lng: tc.lng }, { radiusKm: 15, limit: 20 });
            expect(nearby.length).toBeGreaterThanOrEqual(5);

            // Lagos curated fallback must NOT engage outside Lagos State
            const lagosDist = haversineDistanceKm([tc.lat, tc.lng], [LAGOS_CENTER.lat, LAGOS_CENTER.lng]);
            const isLagos = shouldUseLagosFallback({
                state: tc.state,
                stateCode: tc.code,
                distanceKm: lagosDist,
            });
            expect(isLagos).toBe(false);
        }
    });

    it("engages Lagos curated fallback inside Lagos State", () => {
        const ikeja = { state: "Lagos", code: "NG-LA", lat: 6.601, lng: 3.351 };
        const lagosDist = haversineDistanceKm([ikeja.lat, ikeja.lng], [LAGOS_CENTER.lat, LAGOS_CENTER.lng]);
        const isLagos = shouldUseLagosFallback({
            state: ikeja.state,
            stateCode: ikeja.code,
            distanceKm: lagosDist,
        });
        expect(isLagos).toBe(true);
    });

    it("rejects states outside the six South-West states", () => {
        const nonSwStates = ["NG-FC", "NG-KN", "NG-RI", "NG-KD", "NG-EN"];
        for (const code of nonSwStates) {
            expect(isSouthWestState(code)).toBe(false);
            const isLagos = shouldUseLagosFallback({
                state: "Other",
                stateCode: code,
                distanceKm: 5,
            });
            expect(isLagos).toBe(false);
        }
    });
});
