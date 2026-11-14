import { Footprints, Car } from "lucide-react";
import {
    formatNumber,
    formatTimeShort,
    distanceInUnit,
    distancePrecision,
} from "../utils/format";

// The traveler counts up from zero; the compact formatter floors at one
// minute, which would show "1 min" before anything has moved.
function formatCountedTime(minutes) {
    const rounded = Math.max(0, Math.round(minutes));
    // formatTimeShort floors at one minute; the traveler needs a real zero.
    return rounded < 1 ? "0 min" : formatTimeShort(rounded);
}

export function MapOverlay({
    route,
    distanceKm,
    estimatedMinutes,
    travelMode,
    distanceUnit,
    minutesOverride = null,
    comparison = null,
}) {
    if (!route || !distanceKm) return null;

    const isWalking = travelMode === "walking";
    const displayDistance = formatNumber(
        distanceInUnit(distanceKm, distanceUnit),
        distancePrecision(distanceKm),
    );
    const unit = distanceUnit;
    const isCounting = minutesOverride != null;
    // Keep one compact format whether or not the clock is counting, so the
    // card does not resize when the trip starts or finishes.
    const displayTime = isCounting
        ? formatCountedTime(minutesOverride)
        : formatTimeShort(estimatedMinutes);
    const timeLabel = isCounting ? "elapsed" : "time";

    return (
        <div className="absolute bottom-3 left-3 md:bottom-6 md:left-6 z-10 pointer-events-none">
            <div className="flex flex-col gap-2 md:gap-3 rounded-xl md:rounded-2xl bg-foreground/80 backdrop-blur-md px-3 py-2.5 md:px-5 md:py-4 text-background shadow-xl">
                <div className="flex items-center gap-1.5 md:gap-2">
                    {isWalking ? (
                        <Footprints className="h-4 w-4 md:h-5 md:w-5 shrink-0" />
                    ) : (
                        <Car className="h-4 w-4 md:h-5 md:w-5 shrink-0" />
                    )}
                    <span className="text-xs md:text-sm font-medium truncate">
                        {route.start} → {route.end}
                    </span>
                </div>
                <div className="flex gap-4 md:gap-6">
                    <div className="flex flex-col">
                        <span className="text-lg md:text-xl font-semibold leading-none tracking-tight tabular-nums">
                            {displayDistance}
                        </span>
                        <span className="mt-1 text-[10px] md:text-xs uppercase tracking-wider opacity-70">
                            {unit}
                        </span>
                    </div>
                    <div className="flex flex-col min-w-[6.5rem]">
                        <span className="text-lg md:text-xl font-semibold leading-none tracking-tight tabular-nums">
                            {displayTime}
                        </span>
                        <span className="mt-1 text-[10px] md:text-xs uppercase tracking-wider opacity-70">
                            {timeLabel}
                        </span>
                    </div>
                </div>
                {comparison?.text && (
                    <div className="flex items-center gap-1.5 text-[11px] md:text-xs opacity-80">
                        <svg
                            width="16"
                            height="4"
                            viewBox="0 0 16 4"
                            className="shrink-0"
                            aria-hidden="true"
                        >
                            <line
                                x1="1"
                                y1="2"
                                x2="15"
                                y2="2"
                                stroke={comparison.color}
                                strokeWidth="3"
                                strokeLinecap="round"
                                strokeDasharray="3 3"
                            />
                        </svg>
                        <span className="truncate">{comparison.text}</span>
                    </div>
                )}
            </div>
        </div>
    );
}
