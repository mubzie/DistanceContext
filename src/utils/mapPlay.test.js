import { describe, expect, it } from "vitest";
import { haversineDistanceKm } from "./distance";
import {
    frameLegend,
    pieceLengthsKm,
    placeNearestRadius,
    pointAtDistance,
    polylineLengthKm,
    slicePolyline,
    tileLandmark,
    travelDurationMs,
} from "./mapPlay";

const line = [
    [3.3, 6.45],
    [3.3, 6.54],
];

describe("polyline slices", () => {
    it("measures a line and slices it in half", () => {
        const total = polylineLengthKm(line);
        expect(total).toBeGreaterThan(5);
        const half = slicePolyline(line, 0, total / 2);
        expect(polylineLengthKm(half)).toBeCloseTo(total / 2, 2);
        expect(pointAtDistance(line, 0)).toEqual(line[0]);
        expect(pointAtDistance(line, total)[1]).toBeCloseTo(line[1][1], 5);
    });

    it("returns nothing for a slice that is too short to draw", () => {
        expect(slicePolyline(line, 0, 0.01)).toEqual([]);
    });
});

describe("tileLandmark", () => {
    const total = polylineLengthKm(line);

    it("lays a 1.3 multiple as a full span plus a remainder", () => {
        expect(
            pieceLengthsKm({ kind: "times", times: 1.3, spanKm: 9 }),
        ).toEqual([9, 2.7]);
    });

    it("stops when the next copy would run past the end of the road", () => {
        const frame = {
            kind: "times",
            times: 4,
            spanKm: total / 2.5,
            anchor: { label: "Eko Bridge" },
        };
        const pieces = tileLandmark(frame, line);
        expect(pieces).toHaveLength(2);
        expect(polylineLengthKm(pieces[0].coordinates)).toBeCloseTo(
            total / 2.5,
            2,
        );
        expect(pieces[0].label).toBe("Eko Bridge");
    });

    it("draws one shorter piece for a fraction", () => {
        const pieces = tileLandmark(
            {
                kind: "fraction",
                percent: 50,
                spanKm: total,
                anchor: { label: "Ikorodu Road" },
            },
            line,
        );
        expect(pieces).toHaveLength(1);
        expect(polylineLengthKm(pieces[0].coordinates)).toBeCloseTo(total / 2, 2);
    });

    it("does not draw a same-length piece that is longer than the road", () => {
        expect(
            tileLandmark(
                {
                    kind: "same",
                    spanKm: total * 1.2,
                    anchor: { label: "Third Mainland Bridge" },
                },
                line,
            ),
        ).toEqual([]);
    });
});

describe("placeNearestRadius", () => {
    const origin = { lat: 6.5, lng: 3.4 };
    const close = { name: "Close", lat: 6.51, lng: 3.4 };
    const far = { name: "Far", lat: 6.8, lng: 3.4 };

    it("picks the place whose distance is closest to the radius", () => {
        const radius = haversineDistanceKm(
            [origin.lat, origin.lng],
            [far.lat, far.lng],
        );
        const pick = placeNearestRadius([close, far], origin, radius);
        expect(pick.place.name).toBe("Far");
        expect(pick.deltaKm).toBeCloseTo(0, 3);
    });

    it("ignores an unusable origin or radius", () => {
        expect(placeNearestRadius([close], null, 10)).toBeNull();
        expect(placeNearestRadius([close], origin, 0)).toBeNull();
    });
});

describe("travelDurationMs", () => {
    it("keeps a trip inside a few seconds", () => {
        expect(travelDurationMs(12)).toBe(4800);
        expect(travelDurationMs(100)).toBe(8000);
        expect(travelDurationMs(1)).toBe(3000);
        expect(travelDurationMs(0)).toBe(0);
    });
});

describe("frameLegend", () => {
    it("formats times, fraction, and same frames", () => {
        expect(
            frameLegend({
                kind: "times",
                ladder: "2×",
                anchor: { label: "Third Mainland Bridge" },
            }),
        ).toBe("2× Third Mainland Bridge");

        expect(
            frameLegend({
                kind: "fraction",
                percent: 29,
                anchor: { label: "Eko Bridge" },
            }),
        ).toBe("29% of Eko Bridge");

        expect(
            frameLegend({
                kind: "same",
                anchor: { label: "the Eko Bridge" },
            }),
        ).toBe("the length of the Eko Bridge");
    });

    it("returns an empty string for null or missing labels", () => {
        expect(frameLegend(null)).toBe("");
        expect(frameLegend({})).toBe("");
        expect(frameLegend({ anchor: {} })).toBe("");
    });
});
