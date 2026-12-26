import { formatDistance } from "../utils/format";
import { Badge } from "./ui/badge";

// Supporting detail for the context sentence, rendered deliberately outside
// the ContextSentence live region: that region is polite-announced on every
// change, and re-reading the whole ladder on each keystroke would make typing
// a distance painful with a screen reader.
export function AnchorLadder({
    frames = [],
    distanceUnit,
    focusedFrameId = null,
    viewingLandmark = false,
    onFocusFrame,
}) {
    if (!frames.length) return null;

    return (
        <ul
            aria-label="How this distance compares"
            className="flex w-full flex-col gap-2"
        >
            {frames.map((frame) => {
                const selected = frame.anchor.id === focusedFrameId;
                const distance = formatDistance(frame.spanKm, distanceUnit);
                const comparison =
                    frame.kind === "same"
                        ? "about the same length"
                        : `${frame.ladder} of this distance`;
                const ariaLabel = selected
                    ? viewingLandmark
                        ? `${frame.anchor.label}, ${distance}, shown on the map. Hide`
                        : `${frame.anchor.label}, ${distance}, active route comparison. Clear`
                    : `Show ${frame.anchor.label}, ${distance}, ${comparison}`;
                return (
                    <li key={frame.anchor.id}>
                        <button
                            type="button"
                            aria-pressed={selected}
                            aria-label={ariaLabel}
                            onClick={() =>
                                onFocusFrame?.(selected ? null : frame)
                            }
                            className="flex w-full min-h-11 items-center gap-3 rounded-lg bg-muted px-4 py-3 text-left outline-none transition-colors hover:bg-muted-foreground/10 focus-visible:ring-3 focus-visible:ring-ring/50 aria-pressed:ring-2 aria-pressed:ring-foreground/40"
                        >
                            <Badge variant="secondary" className="tabular-nums">
                                {frame.ladder}
                            </Badge>
                            <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">
                                {frame.anchor.label}
                            </span>
                            <span className="shrink-0 text-sm font-medium tabular-nums text-foreground">
                                {distance}
                            </span>
                        </button>
                    </li>
                );
            })}
        </ul>
    );
}
