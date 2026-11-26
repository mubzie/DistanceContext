import { afterEach, describe, expect, it, vi } from "vitest";
import { locationViewbox, pickForwardLabel, reverseGeocode } from "./geocode";

describe("pickForwardLabel", () => {
    it("uses the matched result name instead of the address village", () => {
        expect(
            pickForwardLabel({
                name: "Ogijo Police Station",
                display_name:
                    "Ogijo Police Station, Sagamu Road, Itamaga, Shagamu, Ogun State, 104101, Nigeria",
                address: { village: "Itamaga", city: "Shagamu" },
            }),
        ).toBe("Ogijo Police Station");
    });

    it("falls back to the display name when the result has no name", () => {
        expect(
            pickForwardLabel({
                display_name: "Ogijo, Ogun State, Nigeria",
                address: { village: "Itamaga" },
            }),
        ).toBe("Ogijo");
    });
});

describe("geocode cache coordinate rounding", () => {
    const originalFetch = globalThis.fetch;

    afterEach(() => {
        globalThis.fetch = originalFetch;
    });

    it("rounds reverseGeocode query coordinates to 4 decimal places", async () => {
        globalThis.fetch = vi.fn().mockResolvedValue({
            ok: true,
            status: 200,
            json: async () => ({
                lat: "6.5244",
                lon: "3.3792",
                address: { suburb: "Yaba", state: "Lagos State", "ISO3166-2-lvl4": "NG-LA" },
            }),
        });

        await reverseGeocode(6.524449999, 3.379187654);

        const calledUrl = new URL(globalThis.fetch.mock.calls[0][0]);
        expect(calledUrl.searchParams.get("lat")).toBe("6.5244");
        expect(calledUrl.searchParams.get("lon")).toBe("3.3792");
    });

    it("rounds and clamps locationViewbox coordinates to 2 decimal places", () => {
        expect(locationViewbox(6.524489, 3.379211)).toBe("1.38,8.52,5.38,4.52");
        expect(locationViewbox(89.5, 179.5)).toBe("177.50,90.00,180.00,87.50");
    });
});
