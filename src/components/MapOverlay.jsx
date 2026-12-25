import { Footprints, Car } from "lucide-react";
import { routeSummary } from "../utils/routeSummary";

// Desktop-only floating card. It is hidden below `md`, where RouteSeamBar
// docks the same summary below the canvas instead. Formatting lives in
// routeSummary so both surfaces print identical numbers.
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
    const summary = routeSummary({
        distanceKm,
        estimatedMinutes,
        distanceUnit,
        minutesOverride,
    });

    return (
        <div className="pointer-events-none absolute bottom-10 left-3 right-13 z-10 hidden md:flex">
            <div className="flex w-fit max-w-full flex-col gap-3 rounded-2xl bg-foreground/80 px-4 py-3.5 text-background shadow-xl backdrop-blur-md lg:px-5 lg:py-4">
                <div className="flex min-w-0 items-center gap-2">
                    {isWalking ? (
                        <Footprints
                            className="h-5 w-5 shrink-0"
                            aria-hidden="true"
                        />
                    ) : (
                        <Car className="h-5 w-5 shrink-0" aria-hidden="true" />
                    )}
                    <span className="truncate text-sm font-medium">
                        {route.start} → {route.end}
                    </span>
                </div>
                <div className="flex gap-5 lg:gap-6">
                    <div className="flex flex-col">
                        <span className="text-xl font-semibold leading-none tracking-tight tabular-nums">
                            {summary.distanceValue}
                        </span>
                        <span className="mt-1 text-xs uppercase tracking-wider opacity-70">
                            {summary.unit}
                        </span>
                    </div>
                    <div className="flex flex-col min-w-[6rem] lg:min-w-[6.5rem]">
                        <span className="text-xl font-semibold leading-none tracking-tight tabular-nums">
                            {summary.timeText}
                        </span>
                        <span className="mt-1 text-xs uppercase tracking-wider opacity-70">
                            {summary.timeLabel}
                        </span>
                    </div>
                </div>
                {comparison?.text && (
                    <div className="flex min-w-0 items-center gap-1.5 text-xs opacity-80">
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
