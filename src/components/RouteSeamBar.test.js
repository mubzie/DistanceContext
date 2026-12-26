import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RouteSeamBar } from "./RouteSeamBar";

// Server rendering keeps this a node test (no jsdom), matching the repo's
// test policy: it covers the bar's states and copy, which is where the mobile
// layout can regress without anyone noticing.
function render(overrides = {}) {
    return renderToStaticMarkup(
        createElement(RouteSeamBar, {
            route: { start: "Ipa", end: "Tapa" },
            distanceKm: 14,
            estimatedMinutes: 28,
            travelMode: "driving",
            distanceUnit: "km",
            ...overrides,
        }),
    );
}

describe("RouteSeamBar", () => {
    it("renders nothing without a route, like the desktop card", () => {
        expect(render({ route: null })).toBe("");
        expect(render({ distanceKm: 0 })).toBe("");
    });

    it("shows the route, the distance and the estimate by default", () => {
        const html = render();

        expect(html).toContain("Ipa");
        expect(html).toContain("Tapa");
        expect(html).toContain("Driving route");
        expect(html).toContain("14 km");
        expect(html).toContain("28 min");
        expect(html).not.toContain("elapsed");
    });

    it("names the walking mode", () => {
        expect(render({ travelMode: "walking" })).toContain("Walking route");
    });

    it("switches the metric to a counted elapsed label during travel", () => {
        const html = render({ travelMode: "walking", minutesOverride: 0 });

        expect(html).toContain("0 min elapsed");
        expect(html).toContain("animate-pulse");
        // The subtitle keeps naming the mode; "elapsed" appears once, on the
        // number, so the bar never carries the same word twice.
        expect(html).toContain("Walking route");
        expect(html.match(/elapsed/g)).toHaveLength(1);
    });

    it("keeps the comparison legend in the subtitle slot", () => {
        const html = render({
            comparison: { text: "2× Third Mainland Bridge", color: "#d97706" },
        });

        expect(html).toContain("2× Third Mainland Bridge");
        expect(html).toContain('stroke="#d97706"');
        expect(html).not.toContain("Driving route");
    });

    it("shows routing feedback ahead of the legend while a route resolves", () => {
        const html = render({
            isRouteLoading: true,
            comparison: { text: "2× Third Mainland Bridge", color: "#d97706" },
        });

        expect(html).toContain("Updating route…");
        expect(html).not.toContain("2× Third Mainland Bridge");
    });

    it("stays one flat row: no live region, no labelled group", () => {
        const html = render({ minutesOverride: 12 });

        // A live region here would announce roughly 30 updates per second.
        expect(html).not.toContain("aria-live");
        expect(html).not.toContain('role="status"');
        expect(html).not.toContain("aria-label=");
    });
});
