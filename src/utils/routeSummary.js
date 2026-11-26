import {
    formatDistance,
    formatNumber,
    formatTimeShort,
    distanceInUnit,
    distancePrecision,
} from "./format";

// The traveler counts up from zero; the compact formatter floors at one
// minute, which would show "1 min" before anything has moved.
export function formatCountedTime(minutes) {
    const rounded = Math.max(0, Math.round(minutes));
    return rounded < 1 ? "0 min" : formatTimeShort(rounded);
}

// One model for both the desktop card and the mobile seam bar, so the two
// surfaces cannot disagree about the route, the rounding, or whether the
// clock is counting. `distanceValue`/`unit` feed the card's stacked columns,
// `distanceText` feeds the one-line bar; both apply the same precision rule.
export function routeSummary({
    distanceKm,
    estimatedMinutes,
    distanceUnit,
    minutesOverride = null,
}) {
    const isCounting = minutesOverride != null;
    return {
        isCounting,
        unit: distanceUnit,
        distanceValue: formatNumber(
            distanceInUnit(distanceKm, distanceUnit),
            distancePrecision(distanceKm),
        ),
        distanceText: formatDistance(distanceKm, distanceUnit),
        // Keep one compact format whether or not the clock is counting, so the
        // card does not resize when the trip starts or finishes.
        timeText: isCounting
            ? formatCountedTime(minutesOverride)
            : formatTimeShort(estimatedMinutes),
        timeLabel: isCounting ? "elapsed" : "time",
    };
}
