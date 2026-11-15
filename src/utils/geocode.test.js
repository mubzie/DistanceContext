import { describe, expect, it } from "vitest";
import { pickForwardLabel } from "./geocode";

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
