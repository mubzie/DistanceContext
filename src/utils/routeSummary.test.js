import { describe, expect, it } from "vitest";
import { formatCountedTime, routeSummary } from "./routeSummary";

describe("formatCountedTime", () => {
    it("keeps a real zero while the traveler counts up", () => {
        expect(formatCountedTime(0)).toBe("0 min");
        expect(formatCountedTime(0.4)).toBe("0 min");
    });

    it("rounds to the nearest minute once the trip has moved", () => {
        expect(formatCountedTime(0.6)).toBe("1 min");
        expect(formatCountedTime(27.4)).toBe("27 min");
    });

    it("uses the compact hour format", () => {
        expect(formatCountedTime(59.6)).toBe("1 h");
        expect(formatCountedTime(144)).toBe("2 h 24 min");
    });

    it("never goes negative", () => {
        expect(formatCountedTime(-3)).toBe("0 min");
    });
});

describe("routeSummary", () => {
    it("shows the estimate under a time label when the clock is not counting", () => {
        const summary = routeSummary({
            distanceKm: 14,
            estimatedMinutes: 28,
            distanceUnit: "km",
        });

        expect(summary).toMatchObject({
            isCounting: false,
            distanceValue: "14",
            unit: "km",
            distanceText: "14 km",
            timeText: "28 min",
            timeLabel: "time",
        });
    });

    it("switches to elapsed when an override is present", () => {
        const summary = routeSummary({
            distanceKm: 14,
            estimatedMinutes: 28,
            distanceUnit: "km",
            minutesOverride: 0,
        });

        expect(summary).toMatchObject({
            isCounting: true,
            timeText: "0 min",
            timeLabel: "elapsed",
        });
    });

    it("treats a zero override as counting, not as absent", () => {
        const summary = routeSummary({
            distanceKm: 9.4,
            estimatedMinutes: 19,
            distanceUnit: "km",
            minutesOverride: 0,
        });

        expect(summary.isCounting).toBe(true);
        expect(summary.timeText).toBe("0 min");
    });

    it("keeps one decimal below ten kilometres", () => {
        const summary = routeSummary({
            distanceKm: 9.4,
            estimatedMinutes: 19,
            distanceUnit: "km",
        });

        expect(summary.distanceValue).toBe("9.4");
        expect(summary.distanceText).toBe("9.4 km");
    });

    it("converts to miles with the same precision rule", () => {
        const summary = routeSummary({
            distanceKm: 14,
            estimatedMinutes: 28,
            distanceUnit: "miles",
        });

        expect(summary.distanceValue).toBe("9");
        expect(summary.distanceText).toBe("9 miles");
        expect(summary.unit).toBe("miles");
    });
});
