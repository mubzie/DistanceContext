import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AnchorLadder } from "./AnchorLadder";

const frames = [
    {
        anchor: { id: "lm_third_mainland", label: "Third Mainland Bridge" },
        spanKm: 9.0,
        kind: "same",
        ladder: "same",
    },
];

describe("AnchorLadder", () => {
    it("labels unselected rows as show actions", () => {
        const html = renderToStaticMarkup(
            createElement(AnchorLadder, {
                frames,
                distanceUnit: "km",
                focusedFrameId: null,
                viewingLandmark: false,
            }),
        );

        expect(html).toContain('aria-pressed="false"');
        expect(html).toContain(
            'aria-label="Show Third Mainland Bridge, 9.0 km, about the same length"',
        );
    });

    it("labels selected rows as shown on map while viewing the landmark", () => {
        const html = renderToStaticMarkup(
            createElement(AnchorLadder, {
                frames,
                distanceUnit: "km",
                focusedFrameId: "lm_third_mainland",
                viewingLandmark: true,
            }),
        );

        expect(html).toContain('aria-pressed="true"');
        expect(html).toContain(
            'aria-label="Third Mainland Bridge, 9.0 km, shown on the map. Hide"',
        );
    });

    it("labels selected rows as active comparison after returning to route view", () => {
        const html = renderToStaticMarkup(
            createElement(AnchorLadder, {
                frames,
                distanceUnit: "km",
                focusedFrameId: "lm_third_mainland",
                viewingLandmark: false,
            }),
        );

        expect(html).toContain('aria-pressed="true"');
        expect(html).toContain(
            'aria-label="Third Mainland Bridge, 9.0 km, active route comparison. Clear"',
        );
    });
});
