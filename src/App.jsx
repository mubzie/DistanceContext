import { lazy, Suspense, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { DistanceInput } from "./components/DistanceInput";
import { AnchorPanel } from "./components/AnchorPanel";
import { ContextMetrics } from "./components/ContextSummary";
import { WelcomeModal } from "./components/WelcomeModal";
import { Card, CardContent } from "./components/ui/card";
import { useDistanceContext } from "./hooks/useDistanceContext";

const WELCOME_SEEN_KEY = "dc_seen_welcome";
const AUTO_LOCATE_KEY = "dc_auto_locate";

function readStorageFlag(key) {
    try {
        return localStorage.getItem(key) === "1";
    } catch {
        return false;
    }
}

function writeStorageFlag(key) {
    try {
        localStorage.setItem(key, "1");
    } catch {
        // Ignore storage failures so the modal still dismisses for the session.
    }
}

const RouteMap = lazy(() =>
    import("./components/RouteMap").then((m) => ({ default: m.RouteMap })),
);

export default function App() {
    // Capture once on mount so closing the welcome modal never unexpectedly
    // triggers auto-geolocation when the user picked "Set manually" or "Skip".
    // Auto-geolocation only starts on later visits after explicit opt-in.
    const [initialWelcomeSeen] = useState(() =>
        readStorageFlag(WELCOME_SEEN_KEY),
    );
    const [initialAutoLocate] = useState(() =>
        readStorageFlag(AUTO_LOCATE_KEY),
    );
    const [welcomeOpen, setWelcomeOpen] = useState(!initialWelcomeSeen);
    const [openLocationSearchNonce, setOpenLocationSearchNonce] = useState(0);
    const context = useDistanceContext({ autoLocate: initialAutoLocate });

    const dismissWelcome = () => {
        writeStorageFlag(WELCOME_SEEN_KEY);
        setWelcomeOpen(false);
    };

    const handleWelcomeOpenChange = (nextOpen) => {
        if (!nextOpen) {
            writeStorageFlag(WELCOME_SEEN_KEY);
        }
        setWelcomeOpen(nextOpen);
    };

    const handleRequestLocation = () => {
        writeStorageFlag(AUTO_LOCATE_KEY);
        context.requestLocation();
    };

    const handleWelcomeUseLocation = () => {
        dismissWelcome();
        handleRequestLocation();
    };

    const handleWelcomeSetManually = () => {
        dismissWelcome();
        setOpenLocationSearchNonce((count) => count + 1);
    };
    // Focus is tied to the current trip. A new distance or pair makes the
    // stored id stale in the same render, so the camera can return without
    // waiting for an effect.
    const routeIdentity = context.mapRoute
        ? `${context.mode}|${context.routeDistanceKm}|${context.mapRoute.start}|${context.mapRoute.end}`
        : `${context.mode}|${context.routeDistanceKm}|`;
    const [focus, setFocus] = useState({ id: null, identity: "", viewing: false });
    const isCurrentRouteFocus = focus.identity === routeIdentity;
    const focusedFrameId = isCurrentRouteFocus ? focus.id : null;
    const viewingLandmark = isCurrentRouteFocus ? focus.viewing : false;
    const focusedFrame =
        context.anchorFrames.find((frame) => frame.anchor.id === focusedFrameId) ??
        null;
    const comparisonFrame = focusedFrame ?? context.primaryAnchorFrame ?? null;

    const onFocusFrame = (frame) => {
        setFocus({
            id: frame?.anchor?.id ?? null,
            identity: routeIdentity,
            viewing: Boolean(frame?.anchor?.id),
        });
    };

    const onExitLandmark = () => {
        setFocus((current) =>
            current.identity === routeIdentity
                ? { ...current, viewing: false }
                : current,
        );
    };

    useEffect(() => {
        document.title = "DistanceContext";
    }, []);

    return (
        <main className="h-screen overflow-hidden relative bg-[radial-gradient(circle_at_top,_rgba(148,163,184,0.18),_transparent_38%)]">
            <div className="mx-auto flex flex-col md:flex-row h-full w-full">
                <div className="md:sticky md:top-0 h-[40vh] min-h-[192px] md:h-screen md:min-h-0 w-full md:w-[min(600px,45vw)] md:order-last shrink-0 overflow-hidden">
                    <Suspense
                        fallback={
                            <Card className="h-full w-full rounded-none">
                                <CardContent className="flex min-h-0 flex-1 flex-col p-2">
                                    <div className="flex min-h-0 flex-1 items-center justify-center rounded-xl bg-muted/60 md:rounded-[.5rem]">
                                        <div className="flex items-center gap-2 rounded-full bg-background/80 px-3.5 py-2 text-xs font-medium text-muted-foreground shadow-sm backdrop-blur-sm">
                                            <Loader2
                                                className="h-3.5 w-3.5 animate-spin"
                                                aria-hidden="true"
                                            />
                                            Loading map&hellip;
                                        </div>
                                    </div>
                                </CardContent>
                            </Card>
                        }
                    >
                        <RouteMap
                            route={context.mapRoute}
                            actualRouteCoords={context.actualRouteCoords}
                            isRouteLoading={context.isRouteLoading}
                            userLocation={context.userLocation}
                            activeLocation={context.activeLocation}
                            mode={context.mode}
                            routeDistanceKm={context.routeDistanceKm}
                            displayDistanceKm={context.displayDistanceKm}
                            actualRouteKm={context.actualRouteKm}
                            estimatedMinutes={context.estimatedMinutes}
                            travelMode={context.travelMode}
                            distanceUnit={context.distanceUnit}
                            focusedFrame={focusedFrame}
                            comparisonFrame={comparisonFrame}
                            onExitLandmark={onExitLandmark}
                            nearbyPlaces={context.nearbyPlaces}
                        />
                    </Suspense>
                </div>

                <div className="left-panel flex flex-1 gap-6 flex-col px-4 py-8 md:px-6 md:py-14 overflow-y-auto">
                    <div className="mx-auto my-auto w-full max-w-[600px] flex flex-col gap-6">
                        <DistanceInput
                            {...context}
                            requestLocation={handleRequestLocation}
                            focusedFrameId={focusedFrameId}
                            viewingLandmark={viewingLandmark}
                            onFocusFrame={onFocusFrame}
                            openLocationSearchNonce={openLocationSearchNonce}
                        />
                        <ContextMetrics
                            routeDistanceKm={context.routeDistanceKm}
                            displayDistanceKm={context.displayDistanceKm}
                            baseDistanceKm={context.baseDistanceKm}
                            estimatedMinutes={context.estimatedMinutes}
                            travelMode={context.travelMode}
                            route={context.mapRoute}
                            mode={context.mode}
                            distanceUnit={context.distanceUnit}
                            actualRouteKm={context.actualRouteKm}
                        />
                        <AnchorPanel
                            anchors={context.anchors}
                            maxAnchors={context.maxAnchors}
                            mapRoute={context.mapRoute}
                            pinCurrentRoute={context.pinCurrentRoute}
                            removeAnchor={context.removeAnchor}
                            renameAnchor={context.renameAnchor}
                            distanceUnit={context.distanceUnit}
                            setMode={context.setMode}
                            setCustomStart={context.setCustomStart}
                            setCustomEnd={context.setCustomEnd}
                            onUseAnchor={context.selectAnchorRoute}
                            onSelect={() => context.setHasStartedContext(true)}
                        />
                        <div className="flex justify-center pb-2">
                            <button
                                type="button"
                                onClick={() => setWelcomeOpen(true)}
                                className="text-xs text-muted-foreground underline underline-offset-4 transition-colors outline-none hover:text-foreground focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-ring"
                            >
                                How DistanceContext works
                            </button>
                        </div>
                    </div>
                </div>
            </div>
            <WelcomeModal
                open={welcomeOpen}
                onOpenChange={handleWelcomeOpenChange}
                onUseLocation={handleWelcomeUseLocation}
                onSetManually={handleWelcomeSetManually}
                onSkip={dismissWelcome}
            />
        </main>
    );
}
