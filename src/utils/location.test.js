import { describe, expect, it } from "vitest";
import {
    clearManualLocation,
    formatAccuracy,
    isUsableLocation,
    loadManualLocation,
    MANUAL_LOCATION_KEY,
    MAX_USABLE_ACCURACY_M,
    pickLocationLabel,
    regionFromAddress,
    sanitizeManualLocation,
    saveManualLocation,
    shouldUseLagosFallback,
} from "./location";

describe("isUsableLocation", () => {
    it("returns false for missing or null location", () => {
        expect(isUsableLocation(null)).toBe(false);
        expect(isUsableLocation(undefined)).toBe(false);
    });

    it("rejects fixes coarser than MAX_USABLE_ACCURACY_M (e.g. 50 km IP guess)", () => {
        expect(isUsableLocation({ accuracyMeters: 50000 })).toBe(false);
        expect(isUsableLocation({ accuracyMeters: 2001 })).toBe(false);
    });

    it("accepts fixes within the accuracy threshold", () => {
        expect(isUsableLocation({ accuracyMeters: 1200 })).toBe(true);
        expect(isUsableLocation({ accuracyMeters: MAX_USABLE_ACCURACY_M })).toBe(true);
        expect(isUsableLocation({ accuracyMeters: 25 })).toBe(true);
    });

    it("accepts fixes where browser omitted accuracy (null/undefined)", () => {
        expect(isUsableLocation({ accuracyMeters: null })).toBe(true);
        expect(isUsableLocation({ accuracyMeters: undefined })).toBe(true);
    });

    it("always accepts manual locations regardless of accuracy", () => {
        expect(isUsableLocation({ source: "manual", accuracyMeters: 50000 })).toBe(true);
    });
});

describe("formatAccuracy", () => {
    it("returns empty string when meters is null or undefined", () => {
        expect(formatAccuracy(null)).toBe("");
        expect(formatAccuracy(undefined)).toBe("");
    });

    it("formats metres below 1000 with rounding", () => {
        expect(formatAccuracy(25.4)).toBe("±25 m");
        expect(formatAccuracy(499)).toBe("±499 m");
    });

    it("formats kilometres at and above 1000", () => {
        expect(formatAccuracy(1000)).toBe("±1 km");
        expect(formatAccuracy(1200)).toBe("±1.2 km");
        expect(formatAccuracy(50000)).toBe("±50 km");
        expect(formatAccuracy(2500)).toBe("±2.5 km");
    });
});

describe("pickLocationLabel", () => {
    it("prefers neighbourhood and suburb over city or county", () => {
        expect(
            pickLocationLabel({
                address: {
                    neighbourhood: "Victoria Island",
                    city: "Lagos",
                    country: "Nigeria",
                },
                displayName: "Victoria Island, Lagos, Nigeria",
            }),
        ).toBe("Victoria Island");

        expect(
            pickLocationLabel({
                address: {
                    suburb: "Ikeja",
                    city: "Lagos",
                },
            }),
        ).toBe("Ikeja");

        expect(
            pickLocationLabel({
                address: {
                    village: "Alausa",
                    city: "Ikeja",
                },
            }),
        ).toBe("Alausa");
    });

    it("falls back to town, city, or county when fine-grained details are missing", () => {
        expect(
            pickLocationLabel({
                address: {
                    town: "Ota",
                    state: "Ogun State",
                },
            }),
        ).toBe("Ota");

        expect(
            pickLocationLabel({
                address: {
                    city: "Abeokuta",
                },
            }),
        ).toBe("Abeokuta");

        expect(
            pickLocationLabel({
                address: {
                    county: "Alimosho",
                },
            }),
        ).toBe("Alimosho");
    });

    it("falls back to the first segment of displayName", () => {
        expect(
            pickLocationLabel({
                address: {},
                displayName: "Custom Point, Some Area, Nigeria",
            }),
        ).toBe("Custom Point");
    });

    it("handles empty or missing input safely", () => {
        expect(pickLocationLabel()).toBe("");
        expect(pickLocationLabel({})).toBe("");
    });
});

describe("regionFromAddress", () => {
    it("extracts state name and ISO3166-2-lvl4 code", () => {
        expect(
            regionFromAddress({
                state: "Lagos State",
                "ISO3166-2-lvl4": "NG-LA",
            }),
        ).toEqual({
            state: "Lagos State",
            stateCode: "NG-LA",
        });

        expect(
            regionFromAddress({
                state: "Ogun State",
                "ISO3166-2-lvl4": "NG-OG",
            }),
        ).toEqual({
            state: "Ogun State",
            stateCode: "NG-OG",
        });
    });

    it("handles missing fields gracefully", () => {
        expect(regionFromAddress({})).toEqual({
            state: null,
            stateCode: null,
        });
        expect(regionFromAddress(null)).toEqual({
            state: null,
            stateCode: null,
        });
    });
});

describe("shouldUseLagosFallback", () => {
    it("allows Lagos locations within 50 km radius", () => {
        expect(
            shouldUseLagosFallback({
                stateCode: "NG-LA",
                distanceKm: 15,
            }),
        ).toBe(true);

        expect(
            shouldUseLagosFallback({
                state: "Lagos State",
                distanceKm: 50,
            }),
        ).toBe(true);
    });

    it("rejects Lagos locations outside the 50 km radius", () => {
        expect(
            shouldUseLagosFallback({
                stateCode: "NG-LA",
                distanceKm: 51,
            }),
        ).toBe(false);
    });

    it("rejects locations outside Lagos State even if within 50 km of Lagos center", () => {
        // e.g. Ota, Ifo, Sagamu are < 50 km from Lagos center but in Ogun State
        expect(
            shouldUseLagosFallback({
                state: "Ogun State",
                stateCode: "NG-OG",
                distanceKm: 24,
            }),
        ).toBe(false);
    });

    it("rejects unknown or missing regions", () => {
        expect(
            shouldUseLagosFallback({
                state: null,
                stateCode: null,
                distanceKm: 10,
            }),
        ).toBe(false);

        expect(shouldUseLagosFallback()).toBe(false);
    });
});

function createMemoryStorage() {
    const data = new Map();
    return {
        getItem: (key) => (data.has(key) ? data.get(key) : null),
        setItem: (key, value) => data.set(key, String(value)),
        removeItem: (key) => data.delete(key),
    };
}

describe("manual location persistence", () => {
    it("sanitizes valid manual locations and rejects malformed ones", () => {
        expect(
            sanitizeManualLocation({
                lat: 6.596,
                lng: 3.342,
                name: "  Ikeja  ",
                state: "Lagos State",
                stateCode: "NG-LA",
            }),
        ).toEqual({
            lat: 6.596,
            lng: 3.342,
            name: "Ikeja",
            state: "Lagos State",
            stateCode: "NG-LA",
        });

        expect(sanitizeManualLocation(null)).toBeNull();
        expect(sanitizeManualLocation([])).toBeNull();
        expect(sanitizeManualLocation({ lat: 91, lng: 3.3, name: "Ikeja" })).toBeNull();
        expect(sanitizeManualLocation({ lat: 6.5, lng: -181, name: "Ikeja" })).toBeNull();
        expect(sanitizeManualLocation({ lat: NaN, lng: 3.3, name: "Ikeja" })).toBeNull();
        expect(sanitizeManualLocation({ lat: 6.5, lng: 3.3, name: "   " })).toBeNull();
    });

    it("saves, loads, and clears manual locations in storage", () => {
        const storage = createMemoryStorage();
        expect(loadManualLocation(storage)).toBeNull();

        expect(
            saveManualLocation(
                {
                    lat: 6.4281,
                    lng: 3.4219,
                    name: "Victoria Island",
                    state: "Lagos State",
                    stateCode: "NG-LA",
                },
                storage,
            ),
        ).toBe(true);

        expect(loadManualLocation(storage)).toEqual({
            lat: 6.4281,
            lng: 3.4219,
            name: "Victoria Island",
            state: "Lagos State",
            stateCode: "NG-LA",
        });

        clearManualLocation(storage);
        expect(loadManualLocation(storage)).toBeNull();
    });

    it("returns null on corrupt JSON in storage", () => {
        const storage = createMemoryStorage();
        storage.setItem(MANUAL_LOCATION_KEY, "{not-json");
        expect(loadManualLocation(storage)).toBeNull();
    });
});
