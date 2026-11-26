import { Car, Footprints } from "lucide-react";
import { routeSummary } from "../utils/routeSummary";

// Mobile route summary, docked at the seam between the map and the sheet. It
// carries exactly the data MapOverlay shows, so the 40vh canvas stays clear of
// the route and its labels. Every number comes from routeSummary, the same
// model the desktop card uses, so the two surfaces cannot disagree.
export function RouteSeamBar({
    route,
    distanceKm,
    estimatedMinutes,
    travelMode,
    distanceUnit,
    minutesOverride = null,
    comparison = null,
    isRouteLoading = false,
}) {
    // Same guard as the card: no route, no summary. The bar is absent exactly
    // when the desktop card would be, and it is not in flow until then.
    if (!route || !distanceKm) return null;

    const isWalking = travelMode === "walking";
    const summary = routeSummary({
        distanceKm,
        estimatedMinutes,
        distanceUnit,
        minutesOverride,
    });
    const legend = !isRouteLoading && comparison?.text ? comparison : null;
    const subtitle = isRouteLoading
        ? "Updating route…"
        : legend
          ? legend.text
          : isWalking
            ? "Walking route"
            : "Driving route";

    // The metrics keep one compact format whether or not the clock counts, so
    // the bar never changes height and the map canvas never resizes mid-trip.
    return (
        <div className="flex h-12 shrink-0 items-center justify-between gap-2 rounded-b-xl border-t border-background/10 bg-foreground px-3 text-background sm:gap-3 sm:px-4 md:hidden">
            <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-map-accent/15 text-map-accent sm:size-7">
                    {isWalking ? (
                        <Footprints className="size-3.5" aria-hidden="true" />
                    ) : (
                        <Car className="size-3.5" aria-hidden="true" />
                    )}
                </span>
                <span className="flex min-w-0 flex-col leading-tight">
                    <span className="truncate text-[13px] font-semibold tracking-tight">
                        {route.start} → {route.end}
                    </span>
                    {/* One fixed slot: loading, legend and mode text swap here
                        instead of adding rows, so the bar keeps its height. */}
                    <span className="flex min-w-0 items-center gap-1 text-[10px] text-background/60">
                        {legend && (
                            <svg
                                width="12"
                                height="3"
                                viewBox="0 0 12 3"
                                aria-hidden="true"
                                className="shrink-0"
                            >
                                <line
                                    x1="0.5"
                                    y1="1.5"
                                    x2="11.5"
                                    y2="1.5"
                                    stroke={legend.color}
                                    strokeWidth="2"
                                    strokeLinecap="round"
                                    strokeDasharray="2 2"
                                />
                            </svg>
                        )}
                        <span className="min-w-0 truncate">{subtitle}</span>
                    </span>
                </span>
            </div>
            <div className="flex shrink-0 items-center justify-end gap-1.5 whitespace-nowrap text-[13px] font-semibold tabular-nums">
                <span>{summary.distanceText}</span>
                <span aria-hidden="true" className="text-background/30">
                    ·
                </span>
                <span>
                    {summary.isCounting
                        ? `${summary.timeText} elapsed`
                        : summary.timeText}
                </span>
                {summary.isCounting && (
                    // The word "elapsed" above is the primary cue; the pulse
                    // only reinforces it, so reduced motion can stop it without
                    // removing the meaning.
                    <span
                        aria-hidden="true"
                        className="size-1.5 shrink-0 rounded-full bg-emerald-400 animate-pulse motion-reduce:animate-none"
                    />
                )}
            </div>
        </div>
    );
}
