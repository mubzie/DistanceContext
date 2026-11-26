import { MapPin, RefreshCw } from "lucide-react";

// Amber notice for location states that need the user's attention: an
// approximate fix or a failed location request. Both states use the same card
// anatomy so they cannot drift apart. Presentation only: DistanceInput keeps
// the conditions, the copy and the two actions.
export function LocationNoticeCard({
    title,
    message,
    badge = null,
    onRetry,
    retryLabel = "Retry",
    onSetManually,
    setManuallyLabel = "Set manually",
}) {
    return (
        <div className="flex w-full flex-col gap-2 rounded-lg border border-dashed border-warning-700 bg-warning-50 p-2">
            <div className="flex w-full items-center gap-2">
                <MapPin
                    className="size-4 shrink-0 text-warning-800"
                    aria-hidden="true"
                />
                <span className="whitespace-nowrap text-sm font-medium leading-5 tracking-[-0.1504px] text-warning-800">
                    {title}
                </span>
                {badge && (
                    <span className="shrink-0 whitespace-nowrap rounded-full bg-warning-100 px-2 py-0.5 text-[11px] font-medium uppercase leading-[14.286px] tracking-[0.3672px] text-warning-900">
                        {badge}
                    </span>
                )}
            </div>
            <p className="text-[13px] leading-5 text-warning-900">{message}</p>
            <div className="flex w-full items-center gap-2 pt-1">
                <button
                    type="button"
                    onClick={onRetry}
                    className="inline-flex h-8 shrink-0 items-center gap-1 rounded-[4px] px-1 text-warning-800 transition-colors hover:bg-warning-100/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-warning-700/60 focus-visible:ring-offset-2 focus-visible:ring-offset-warning-50"
                >
                    <RefreshCw className="size-3" aria-hidden="true" />
                    <span className="text-sm font-normal leading-5">
                        {retryLabel}
                    </span>
                </button>
                <button
                    type="button"
                    onClick={onSetManually}
                    className="inline-flex h-8 shrink-0 items-center justify-center rounded-[4px] bg-warning-900 px-1.5 text-warning-50 transition-colors hover:bg-warning-900/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-warning-900/50 focus-visible:ring-offset-2 focus-visible:ring-offset-warning-50"
                >
                    <span className="text-sm font-normal leading-5">
                        {setManuallyLabel}
                    </span>
                </button>
            </div>
        </div>
    );
}
