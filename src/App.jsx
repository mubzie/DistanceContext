import { lazy, Suspense, useEffect, useState } from "react";
import { DistanceInput } from "./components/DistanceInput";
import { AnchorPanel } from "./components/AnchorPanel";
import { ContextMetrics } from "./components/ContextSummary";
import { Skeleton } from "./components/ui/skeleton";
import { useDistanceContext } from "./hooks/useDistanceContext";

const RouteMap = lazy(() =>
    import("./components/RouteMap").then((m) => ({ default: m.RouteMap })),
);

export default function App() {
    const context = useDistanceContext();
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
                <div className="md:sticky md:top-0 h-[40vh] md:h-screen w-full md:w-[min(600px,45vw)] md:order-last shrink-0 overflow-hidden">
                    <Suspense
                        fallback={
                            <div className="flex h-full w-full items-center justify-center">
                                <Skeleton className="h-full w-full rounded-none" />
                            </div>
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
                            focusedFrameId={focusedFrameId}
                            viewingLandmark={viewingLandmark}
                            onFocusFrame={onFocusFrame}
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
                    </div>
                </div>
            </div>
        </main>
    );
}
