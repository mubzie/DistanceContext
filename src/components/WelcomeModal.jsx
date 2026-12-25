import { Dialog } from "@base-ui/react/dialog";
import {
    Bookmark,
    Clock,
    LocateFixed,
    MapPin,
    Search,
    X,
} from "lucide-react";
import welcomeMapImg from "../assets/welcome-lagos-map.jpg";
import { Button } from "./ui/button";

const HIGHLIGHTS = [
    {
        icon: MapPin,
        text: "Match any distance to real routes near you",
    },
    {
        icon: Bookmark,
        text: "Pin familiar routes like Home → Work as anchors",
    },
    {
        icon: Clock,
        text: "See road distance alongside real travel times",
    },
];

export function WelcomeModal({
    open,
    onOpenChange,
    onUseLocation,
    onSetManually,
    onSkip,
}) {
    return (
        <Dialog.Root open={open} onOpenChange={onOpenChange}>
            <Dialog.Portal>
                <Dialog.Backdrop className="fixed inset-0 z-50 bg-foreground/25 backdrop-blur-sm transition-opacity duration-200 data-ending-style:opacity-0 data-starting-style:opacity-0" />
                <Dialog.Viewport className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6">
                    <Dialog.Popup className="relative w-full max-w-[780px] overflow-hidden rounded-2xl bg-background shadow-2xl ring-1 ring-foreground/10 transition-all duration-200 data-ending-style:scale-[0.98] data-ending-style:opacity-0 data-starting-style:scale-[0.98] data-starting-style:opacity-0">
                        <Dialog.Close
                            aria-label="Close welcome dialog"
                            className="absolute right-3 top-3 z-20 inline-flex size-8 items-center justify-center rounded-full bg-background/85 text-foreground shadow-sm backdrop-blur-sm transition-colors outline-none hover:bg-background focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 md:right-3.5 md:top-3.5"
                        >
                            <X className="size-4" aria-hidden="true" />
                        </Dialog.Close>

                        <div className="grid max-h-[92dvh] overflow-y-auto overflow-x-hidden md:grid-cols-2 md:overflow-hidden">
                        {/* Artwork panel — top banner on mobile, right half on desktop */}
                        <div className="relative h-48 w-full shrink-0 overflow-hidden bg-muted sm:h-56 md:order-last md:h-auto md:min-h-[470px]">
                            <img
                                src={welcomeMapImg}
                                alt="Isometric illustrated map of a sunlit lagoon crossing inspired by Lagos"
                                className="h-full w-full object-cover object-[50%_26%] md:object-center"
                            />
                            <div
                                aria-hidden="true"
                                className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-slate-900/35 to-transparent"
                            />
                            <div className="absolute inset-x-3.5 bottom-3.5 md:inset-x-4 md:bottom-4">
                                <div className="flex flex-col gap-1.5 rounded-xl bg-foreground/85 px-3.5 py-2.5 text-background shadow-xl backdrop-blur-md">
                                    <div className="flex items-center justify-between gap-3">
                                        <span className="flex items-center gap-1.5 text-xs font-medium opacity-80">
                                            <span
                                                className="h-2 w-2 rounded-full bg-map-accent"
                                                aria-hidden="true"
                                            />
                                            Example
                                        </span>
                                        <span className="text-xs font-medium tabular-nums opacity-75">
                                            24 min drive · 2 h 24 walk
                                        </span>
                                    </div>
                                    <p className="text-sm font-semibold leading-snug tracking-tight tabular-nums">
                                        12 km{" "}
                                        <span className="font-normal opacity-75">
                                            ≈
                                        </span>{" "}
                                        1.3× Third Mainland Bridge
                                    </p>
                                </div>
                            </div>
                        </div>

                        {/* Copy & actions panel */}
                        <div className="flex flex-col justify-between gap-6 p-6 sm:p-7 md:p-8">
                            <div className="space-y-4">
                                <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-muted-foreground">
                                    DistanceContext
                                </p>
                                <div className="space-y-2.5">
                                    <Dialog.Title className="text-balance text-2xl font-semibold leading-[1.15] tracking-tight text-foreground sm:text-[28px]">
                                        Distances you can actually picture.
                                    </Dialog.Title>
                                    <Dialog.Description className="text-pretty text-sm leading-relaxed text-muted-foreground">
                                        12 km is easy to read and hard to feel.
                                        Enter a distance or pick two places and
                                        we&rsquo;ll translate it into roads you
                                        already know &mdash; with honest walking
                                        and driving times.
                                    </Dialog.Description>
                                </div>

                                <ul className="space-y-2.5 pt-1">
                                    {HIGHLIGHTS.map(({ icon: Icon, text }) => (
                                        <li
                                            key={text}
                                            className="flex items-start gap-2.5 text-sm text-foreground/90"
                                        >
                                            <Icon
                                                className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                                                aria-hidden="true"
                                            />
                                            <span>{text}</span>
                                        </li>
                                    ))}
                                </ul>
                            </div>

                            <div className="space-y-2.5">
                                <Button
                                    type="button"
                                    onClick={onUseLocation}
                                    className="h-10 w-full gap-2 text-sm font-medium"
                                >
                                    <LocateFixed
                                        className="size-4"
                                        aria-hidden="true"
                                    />
                                    Use my location
                                </Button>
                                <Button
                                    type="button"
                                    variant="outline"
                                    onClick={onSetManually}
                                    className="h-10 w-full gap-2 text-sm font-medium"
                                >
                                    <Search
                                        className="size-4"
                                        aria-hidden="true"
                                    />
                                    Set a city or area
                                </Button>
                                <div className="flex items-center justify-between pt-1 text-xs text-muted-foreground">
                                    <span>Your location stays in your browser.</span>
                                    <button
                                        type="button"
                                        onClick={onSkip}
                                        className="font-medium underline underline-offset-2 transition-colors outline-none hover:text-foreground focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-ring"
                                    >
                                        Skip
                                    </button>
                                </div>
                            </div>
                        </div>
                        </div>
                    </Dialog.Popup>
                </Dialog.Viewport>
            </Dialog.Portal>
        </Dialog.Root>
    );
}
