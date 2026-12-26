import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import {
    Map,
    MapMarker,
    MarkerContent,
    MarkerPopup,
    MapRoute,
    MapControls,
    useMap,
    MapGeoJSON,
} from "./ui/map";
import {
    Card,
    CardHeader,
    CardContent,
} from "./ui/card";
import { Car, Footprints, Loader2, MapPin } from "lucide-react";
import { MapOverlay } from "./MapOverlay";
import { RouteSeamBar } from "./RouteSeamBar";
import { Button } from "./ui/button";
import { geojsonLineMidpoint } from "../utils/distance";
import { formatDistance } from "../utils/format";
import {
    frameLegend,
    placeNearestRadius,
    pointAtDistance,
    polylineLengthKm,
    tileLandmark,
    travelDurationMs,
} from "../utils/mapPlay";

// Sole source of the map's blue (routes, ring). MapLibre paint properties do
// not resolve CSS variables, so it's duplicated as a Tailwind token
// `--color-map-accent` in index.css for DOM-side classes; keep them in sync.
const MAP_ACCENT = "#3b82f6";

// The dashed straight-line comparison drawn between the route's endpoints.
const STRAIGHT_LINE_COLOR = "#94a3b8";

// Landmark copies laid on the route. Distinct from the blue road and the
// grey straight line; labels carry the name so colour is not the only cue.
const LANDMARK_COLOR = "#d97706";

const STRAIGHT_LINE_DASH = [4, 6];
const PLACE_LINE_DASH = [1, 1.5];
const RING_FILL_PAINT = {
    "fill-color": MAP_ACCENT,
    "fill-opacity": 0.08,
};
const RING_LINE_PAINT = {
    "line-color": MAP_ACCENT,
    "line-width": 2,
    "line-opacity": 0.4,
    "line-dasharray": [4, 8],
};
// Stable empty data for layers that stay mounted without anything to draw
// (the ring), so their mount order is fixed and no stale feature survives.
const EMPTY_FEATURE_COLLECTION = { type: "FeatureCollection", features: [] };

function prefersReducedMotion() {
    return (
        typeof window !== "undefined" &&
        window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    );
}

function frameChord(frame) {
    const start = frame?.anchor?.a;
    const end = frame?.anchor?.b;
    if (!start || !end) return [];
    if (!Number.isFinite(start.lat) || !Number.isFinite(start.lng)) return [];
    if (!Number.isFinite(end.lat) || !Number.isFinite(end.lng)) return [];
    return [
        [start.lng, start.lat],
        [end.lng, end.lat],
    ];
}

// Display-only fallback for the map before any GPS or manual location exists.
// Deliberately neutral (world view) — never a Lagos default, so the map can't
// look like it assumes a location the user hasn't given.
const NEUTRAL_CENTER = [0, 0];
const NEUTRAL_ZOOM = 2;
const REGION_ZOOM = 9;
const MAX_RING_RADIUS_KM = 2000;

function circleGeoJSON(lat, lng, radiusKm, points = 64) {
    const coords = [];
    const R = 6371;
    const effectiveRadiusKm = Math.min(Math.max(radiusKm, 0), MAX_RING_RADIUS_KM);
    for (let i = 0; i <= points; i++) {
        const bearing = (i / points) * 2 * Math.PI;
        const lat1 = (lat * Math.PI) / 180;
        const lng1 = (lng * Math.PI) / 180;
        const d = effectiveRadiusKm / R;
        const lat2 = Math.asin(
            Math.sin(lat1) * Math.cos(d) +
                Math.cos(lat1) * Math.sin(d) * Math.cos(bearing),
        );
        const lng2 =
            lng1 +
            Math.atan2(
                Math.sin(bearing) * Math.sin(d) * Math.cos(lat1),
                Math.cos(d) - Math.sin(lat1) * Math.sin(lat2),
            );
        coords.push([(lng2 * 180) / Math.PI, (lat2 * 180) / Math.PI]);
    }
    return {
        type: "FeatureCollection",
        features: [
            {
                type: "Feature",
                properties: {},
                geometry: { type: "Polygon", coordinates: [coords] },
            },
        ],
    };
}

// A distance pill pinned to a line, rendered as an HTML marker (the same
// mechanism as the endpoint markers) so it needs no glyphs from the basemap.
// The swatch reproduces the line's own style — dashed grey vs solid blue — so
// the two labels stay tellable apart without relying on colour alone; the
// words are kept for screen readers only. `pointer-events-none` keeps the
// marker from swallowing map drags.
function LineLabel({
    color,
    dashed = false,
    label,
    srLabel,
    distanceKm,
    distanceUnit,
    style,
}) {
    return (
        <MarkerContent
            className="pointer-events-none cursor-default"
            style={style}
        >
            <div className="flex max-w-[calc(100vw-4rem)] items-center gap-1.5 rounded-full bg-background/90 px-2 py-0.5 text-[11px] font-semibold shadow-md backdrop-blur-md sm:max-w-none sm:gap-2 sm:px-2.5 sm:py-1 sm:text-xs">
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
                        stroke={color}
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeDasharray={dashed ? "3 3" : undefined}
                    />
                </svg>
                {label && (
                    <span className="max-w-[7rem] truncate sm:max-w-[9rem]">
                        {label}
                    </span>
                )}
                {srLabel && <span className="sr-only">{srLabel}</span>}
                <span className="tabular-nums text-foreground shrink-0">
                    {formatDistance(distanceKm, distanceUnit)}
                </span>
            </div>
        </MarkerContent>
    );
}

export function RouteMap({
    route,
    actualRouteCoords,
    actualRouteKm,
    isRouteLoading,
    userLocation,
    activeLocation,
    mode,
    routeDistanceKm,
    displayDistanceKm,
    estimatedMinutes,
    travelMode,
    distanceUnit,
    focusedFrame = null,
    comparisonFrame = null,
    onExitLandmark = null,
    nearbyPlaces = [],
}) {
    const [animProgress, setAnimProgress] = useState(1);
    const [straightLabelCollides, setStraightLabelCollides] = useState(false);
    // route: the trip owns the camera. landmark / ring / travel take it.
    // held: the user dragged during a trip, so nothing may pull the camera back.
    const [camera, setCamera] = useState("route");
    const [ringPick, setRingPick] = useState(null);
    const [spinNonce, setSpinNonce] = useState(0);
    const [travelProgress, setTravelProgress] = useState(null);
    const [travelRunning, setTravelRunning] = useState(false);
    const [travelStarting, setTravelStarting] = useState(false);
    const [travelFollow, setTravelFollow] = useState(false);
    const [refitNonce, setRefitNonce] = useState(0);
    const followRef = useRef(false);
    const travelRef = useRef(null);
    const animRef = useRef(null);
    const startTimeRef = useRef(null);
    const mapRef = useRef(null);
    const actionRowRef = useRef(null);
    const startingCleanupRef = useRef(null);

    useEffect(() => {
        if (!actualRouteCoords || actualRouteCoords.length < 2) {
            setAnimProgress(1);
            return;
        }

        if (prefersReducedMotion()) {
            setAnimProgress(1);
            return;
        }

        if (animRef.current) cancelAnimationFrame(animRef.current);
        setAnimProgress(0);
        startTimeRef.current = null;

        const animate = (timestamp) => {
            if (!startTimeRef.current) startTimeRef.current = timestamp;
            const elapsed = timestamp - startTimeRef.current;
            const t = Math.min(elapsed / 800, 1);
            setAnimProgress(t);
            if (t < 1) animRef.current = requestAnimationFrame(animate);
        };

        animRef.current = requestAnimationFrame(animate);
        return () => {
            if (animRef.current) cancelAnimationFrame(animRef.current);
        };
    }, [actualRouteCoords]);

    const [bouncing, setBouncing] = useState(false);

    useEffect(() => {
        if (route) {
            setBouncing(true);
            const timer = setTimeout(() => setBouncing(false), 400);
            return () => clearTimeout(timer);
        }
    }, [route?.start, route?.end]);

    const markerClass = `h-4 w-4 rounded-full border-2 border-white shadow-lg ${
        bouncing ? "animate-bounce motion-reduce:animate-none" : ""
    }`;

    // Browser geolocation may be denied on mobile; fall back to the app's
    // active location (real GPS or the default area) so the distance ring
    // still responds to input.
    const ringLocation = userLocation ?? activeLocation;

    const center = route
        ? [
              (route.startCoords[1] + route.endCoords[1]) / 2,
              (route.startCoords[0] + route.endCoords[0]) / 2,
          ]
        : ringLocation
          ? [ringLocation.lng, ringLocation.lat]
          : NEUTRAL_CENTER;

    const mapZoom = route ? 10 : ringLocation ? REGION_ZOOM : NEUTRAL_ZOOM;

    const straightLineCoords = useMemo(
        () =>
            route
                ? [
                      [route.startCoords[1], route.startCoords[0]],
                      [route.endCoords[1], route.endCoords[0]],
                  ]
                : [],
        [route?.startCoords, route?.endCoords],
    );

    const hasRouteLine = actualRouteCoords?.length > 1;

    const routeLine = useMemo(
        () => (hasRouteLine ? actualRouteCoords : straightLineCoords),
        [hasRouteLine, actualRouteCoords, straightLineCoords],
    );

    const animatedCoords = useMemo(
        () =>
            actualRouteCoords && actualRouteCoords.length > 1
                ? actualRouteCoords.slice(
                      0,
                      Math.max(
                          1,
                          Math.floor(animProgress * actualRouteCoords.length),
                      ),
                  )
                : [],
        [actualRouteCoords, animProgress],
    );

    // Each label carries its own line's length: the dashed line is the endpoint
    // span, the route line the road distance OSRM measured for it.
    const straightLineKm = route?.baseDistanceKm ?? routeDistanceKm;
    const routeLineKm = actualRouteKm ?? displayDistanceKm;

    // When the road barely deviates the dashed line hides under the route, so
    // its label would only repeat the same number. Half a kilometre or 5% of
    // the span counts as "the same line".
    const linesCoincide =
        hasRouteLine &&
        straightLineKm > 0 &&
        Math.abs(routeLineKm - straightLineKm) <
            Math.max(0.5, straightLineKm * 0.05);

    const straightLabelPos = route
        ? geojsonLineMidpoint(straightLineCoords)
        : null;
    const routeLabelPos = hasRouteLine
        ? geojsonLineMidpoint(actualRouteCoords)
        : null;

    // Reveal the route label as its line finishes drawing instead of floating
    // ahead of the animation.
    const routeLabelOpacity = Math.min(
        1,
        Math.max(0, (animProgress - 0.75) / 0.25),
    );

    const showRing =
        mode === "distance" && routeDistanceKm > 0 && Boolean(ringLocation);
    // Memoised so the per-frame travel renders don't hand MapGeoJSON a new
    // object and re-upload the ring on every animation frame.
    const ringData = useMemo(
        () =>
            showRing
                ? circleGeoJSON(
                      ringLocation.lat,
                      ringLocation.lng,
                      routeDistanceKm,
                  )
                : null,
        [showRing, ringLocation?.lat, ringLocation?.lng, routeDistanceKm],
    );

    const pairKey = route
        ? `${mode}|${route.start}|${route.end}|${routeDistanceKm}`
        : `${mode}|${routeDistanceKm}`;
    const lineKey = hasRouteLine
        ? `${actualRouteCoords.length}:${actualRouteCoords[0][0]}:${actualRouteCoords[actualRouteCoords.length - 1][0]}`
        : "straight";
    const focusedId = focusedFrame?.anchor?.id ?? null;

    useEffect(() => {
        const wasStarting = Boolean(startingCleanupRef.current);
        if (startingCleanupRef.current) {
            startingCleanupRef.current();
            startingCleanupRef.current = null;
        }
        setTravelStarting(false);
        setCamera("route");
        setRingPick(null);
        setTravelRunning(false);
        setTravelProgress(null);
        setTravelFollow(false);
        followRef.current = false;
        if (wasStarting) setRefitNonce((count) => count + 1);
    }, [pairKey]);

    useEffect(() => {
        if (startingCleanupRef.current) {
            startingCleanupRef.current();
            startingCleanupRef.current = null;
        }
        setTravelStarting(false);
        setTravelRunning(false);
        setTravelProgress(null);
        setTravelFollow(false);
        followRef.current = false;
        setCamera((current) => (current === "travel" ? "route" : current));
    }, [lineKey]);

    useEffect(() => {
        if (startingCleanupRef.current) {
            startingCleanupRef.current();
            startingCleanupRef.current = null;
        }
        setTravelStarting(false);
        if (!focusedId || frameChord(focusedFrame).length < 2) {
            setCamera((current) => (current === "landmark" ? "route" : current));
            return;
        }
        setCamera("landmark");
        setRingPick(null);
        setTravelRunning(false);
        setTravelProgress(null);
        setTravelFollow(false);
        followRef.current = false;
        // The id is the only signal that the selection changed. Re-running on
        // the frame object would pull the camera back after Back to route.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [focusedId]);

    useEffect(() => {
        return () => {
            if (startingCleanupRef.current) {
                startingCleanupRef.current();
                startingCleanupRef.current = null;
            }
        };
    }, []);

    const tiles = useMemo(
        () => tileLandmark(comparisonFrame, routeLine),
        [comparisonFrame, routeLine],
    );
    const tileData = useMemo(
        () => ({
            type: "FeatureCollection",
            features: tiles.map((piece) => ({
                type: "Feature",
                properties: {},
                geometry: {
                    type: "LineString",
                    coordinates: piece.coordinates,
                },
            })),
        }),
        [tiles],
    );
    const landmarkCoords = frameChord(focusedFrame);
    const landmarkLabelPos =
        landmarkCoords.length === 2
            ? geojsonLineMidpoint(landmarkCoords)
            : null;
    const showTiles =
        tiles.length > 0 &&
        (camera === "route" || camera === "travel" || camera === "held");
    const showLandmark = camera === "landmark" && landmarkCoords.length === 2;
    const routeDimmed = camera === "landmark" || camera === "ring";
    const contextOpacity = routeDimmed ? 0.35 : 1;
    const routeLineOpacity = routeDimmed ? 0.3 : 0.9;
    const routeHaloOpacity = routeDimmed ? 0.05 : 0.15;
    const straightOpacity = routeDimmed ? 0.2 : 0.5;

    const tileLinePaint = useMemo(
        () => ({
            "line-color": LANDMARK_COLOR,
            "line-width": 4,
            "line-opacity": routeDimmed ? 0.25 : 0.9,
            "line-dasharray": [1.5, 3],
        }),
        [routeDimmed],
    );

    const travelLength = useMemo(() => polylineLengthKm(routeLine), [routeLine]);
    // The final comparison dot only helps when the copies stop short of the
    // destination; at the route end the destination pin already marks it.
    const tiledKm = useMemo(
        () => tiles.reduce((sum, piece) => sum + piece.lengthKm, 0),
        [tiles],
    );
    const tilesReachEnd = travelLength > 0 && tiledKm >= travelLength - 0.05;
    const lastTile = tiles[tiles.length - 1];
    const tileEndCoord = lastTile
        ? lastTile.coordinates[lastTile.coordinates.length - 1]
        : null;
    const lookAheadKm = useMemo(
        () => Math.min(0.12, Math.max(0.04, travelLength * 0.08)),
        [travelLength],
    );
    const travelerPoint = useMemo(
        () =>
            travelProgress == null
                ? null
                : pointAtDistance(routeLine, travelProgress * travelLength),
        [routeLine, travelProgress, travelLength],
    );
    const followCenter = useMemo(
        () =>
            travelProgress == null
                ? null
                : pointAtDistance(
                      routeLine,
                      Math.min(
                          travelLength,
                          travelProgress * travelLength + lookAheadKm,
                      ),
                  ),
        [routeLine, travelProgress, travelLength, lookAheadKm],
    );
    const canTravel =
        hasRouteLine &&
        animProgress >= 1 &&
        !isRouteLoading &&
        travelLength > 0.2 &&
        !travelStarting;
    const canSpin =
        mode === "distance" &&
        routeDistanceKm > 0 &&
        Boolean(ringLocation) &&
        (nearbyPlaces?.length ?? 0) > 0;
    // Same guard as the summary components: with nothing to show the map
    // keeps all four rounded corners instead of a square seam.
    const showSeamBar = Boolean(route && displayDistanceKm);
    const countingTime = travelRunning && travelProgress != null;
    const minutesOverride = countingTime
        ? estimatedMinutes * travelProgress
        : null;
    // Both surfaces show the same legend; building it once keeps the
    // desktop card and the mobile seam bar from disagreeing.
    const comparisonLegend = showTiles
        ? { text: frameLegend(comparisonFrame), color: LANDMARK_COLOR }
        : null;

    useEffect(() => {
        if (!travelRunning) return undefined;
        const duration = travelDurationMs(travelLength);
        if (!duration) {
            setTravelRunning(false);
            return undefined;
        }
        let start = null;
        const step = (timestamp) => {
            if (!start) start = timestamp;
            const t = Math.min((timestamp - start) / duration, 1);
            setTravelProgress(t);
            if (t < 1) {
                travelRef.current = requestAnimationFrame(step);
                return;
            }
            setTravelRunning(false);
            setTravelFollow(false);
            const stillFollowing = followRef.current;
            followRef.current = false;
            setCamera(stillFollowing ? "route" : "held");
        };
        travelRef.current = requestAnimationFrame(step);
        return () => {
            if (travelRef.current) cancelAnimationFrame(travelRef.current);
        };
    }, [travelRunning, travelLength]);

    const releaseFollow = useCallback(() => {
        followRef.current = false;
        setTravelFollow(false);
    }, []);

    const stopTravel = useCallback(() => {
        // Cancelling the lead-in stops the camera mid-move; ask FitRouteBounds
        // to restore the route framing instead of leaving an intermediate zoom.
        const wasStarting = Boolean(startingCleanupRef.current);
        if (startingCleanupRef.current) {
            startingCleanupRef.current();
            startingCleanupRef.current = null;
        }
        setTravelStarting(false);
        setTravelRunning(false);
        setTravelProgress(null);
        setTravelFollow(false);
        followRef.current = false;
        setCamera("route");
        if (wasStarting) setRefitNonce((count) => count + 1);
    }, []);

    const startTravel = useCallback(() => {
        if (!canTravel) return;
        setRingPick(null);
        if (prefersReducedMotion()) {
            setTravelProgress(1);
            setTravelRunning(false);
            setTravelFollow(false);
            followRef.current = false;
            setCamera("route");
            return;
        }

        const map = mapRef.current;
        const lookAhead = Math.min(0.12, Math.max(0.04, travelLength * 0.08));
        const firstCenter = pointAtDistance(
            routeLine,
            Math.min(travelLength, lookAhead),
        );

        if (!map || !firstCenter) {
            setTravelProgress(0);
            setTravelRunning(true);
            setTravelFollow(true);
            followRef.current = true;
            setCamera("travel");
            return;
        }

        const currentZoom =
            typeof map.getZoom === "function" ? map.getZoom() : 10;
        const followZoom = Math.min(15, Math.max(13, currentZoom + 2));

        if (startingCleanupRef.current) {
            startingCleanupRef.current();
            startingCleanupRef.current = null;
        }

        setTravelStarting(true);

        let started = false;
        let fallbackTimer = null;

        const startTrip = () => {
            if (started) return;
            started = true;
            if (fallbackTimer) clearTimeout(fallbackTimer);
            map.off("moveend", startTrip);
            startingCleanupRef.current = null;
            setTravelStarting(false);
            setTravelProgress(0);
            setTravelRunning(true);
            setTravelFollow(true);
            followRef.current = true;
            setCamera("travel");
        };

        startingCleanupRef.current = () => {
            if (started) return;
            started = true;
            if (fallbackTimer) clearTimeout(fallbackTimer);
            map.off("moveend", startTrip);
            map.stop();
        };

        map.easeTo({ center: firstCenter, zoom: followZoom, duration: 700 });
        // Attach after easeTo: stopping an in-flight fit fires its own
        // moveend, and that must not start the trip before the lead-in runs.
        map.on("moveend", startTrip);
        // If the camera is already at the target, no moveend is guaranteed;
        // start anyway so the button cannot get stuck on Stop.
        fallbackTimer = setTimeout(startTrip, 1000);
    }, [canTravel, routeLine, travelLength]);

    const spinRing = useCallback(() => {
        if (!canSpin) return;
        const pick = placeNearestRadius(
            nearbyPlaces,
            ringLocation,
            routeDistanceKm,
        );
        if (!pick) return;
        setTravelRunning(false);
        setTravelProgress(null);
        setTravelFollow(false);
        followRef.current = false;
        setRingPick(pick);
        setSpinNonce((nonce) => nonce + 1);
        setCamera("ring");
    }, [canSpin, nearbyPlaces, ringLocation, routeDistanceKm]);

    const backToRoute = useCallback(() => {
        stopTravel();
        setRingPick(null);
        onExitLandmark?.();
    }, [stopTravel, onExitLandmark]);
    const ringMiss =
        ringPick != null &&
        ringPick.deltaKm > Math.max(0.5, routeDistanceKm * 0.15);
    let mapStatus = "";
    if (showLandmark) {
        mapStatus = `Showing ${focusedFrame.anchor.label}`;
    } else if (camera === "ring" && ringPick) {
        mapStatus = `${ringPick.place.name} is ${formatDistance(ringPick.distanceKm, distanceUnit)} from you`;
    } else if (travelRunning || travelStarting) {
        mapStatus =
            travelMode === "walking" ? "Walking the route" : "Driving the route";
    } else if (travelProgress != null && travelProgress >= 1) {
        mapStatus = "End of the route";
    }
    const showBack = camera !== "route" || ringPick != null;
    const isTraveling = travelRunning || travelStarting;

    return (
        <Card className="rounded-none w-full h-full">
            <CardHeader className="hidden md:block">
                <div className="flex items-center justify-between">
                    {isRouteLoading && (
                        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                            <Loader2 className="size-3 animate-spin" />
                            Routing...
                        </div>
                    )}
                </div>
            </CardHeader>
            <CardContent className="flex min-h-0 flex-1 flex-col p-2">
                {/* The map and the summary are one rounded panel: the map
                    keeps the top corners, the footer closes the bottom. On
                    desktop the footer is hidden and the map rounds fully. */}
                <div
                    className={`relative min-h-0 flex-1 overflow-hidden md:rounded-[.5rem] ${
                        showSeamBar ? "rounded-t-xl" : "rounded-xl"
                    }`}
                >
                    <Map
                        ref={mapRef}
                        center={center}
                        zoom={mapZoom}
                        theme="light"
                        className="h-full w-full"
                    >
                        <RecenterOnLocation
                            location={ringLocation}
                            route={route || camera !== "route"}
                        />
                        {camera === "route" && route && (
                            <FitRouteBounds
                                route={route}
                                actualRouteCoords={actualRouteCoords}
                                nonce={refitNonce}
                                actionRowRef={actionRowRef}
                            />
                        )}
                        {camera === "landmark" && landmarkCoords.length === 2 && (
                            <FitPositions positions={landmarkCoords} />
                        )}
                        {(camera === "ring" ||
                            (camera === "route" &&
                                mode === "distance" &&
                                !route)) &&
                            ringLocation &&
                            routeDistanceKm > 0 && (
                                <FitDistanceRing
                                    key={
                                        camera === "ring"
                                            ? `spin-${spinNonce}`
                                            : "idle"
                                    }
                                    location={ringLocation}
                                    radiusKm={routeDistanceKm}
                                    delay={camera === "ring" ? 0 : 350}
                                    include={camera === "ring" ? ringPick?.place : null}
                                />
                            )}
                        {camera === "travel" && travelFollow && followCenter && (
                            <FollowTraveler
                                lng={followCenter[0]}
                                lat={followCenter[1]}
                            />
                        )}
                        {camera === "travel" && (
                            <CancelFollowOnDrag onDrag={releaseFollow} />
                        )}
                        <LabelCollisionCheck
                            straightPos={straightLabelPos}
                            routePos={!linesCoincide ? routeLabelPos : null}
                            onCollideChange={setStraightLabelCollides}
                        />
                        {/* The ring is mounted with the base layers, before the
                            route, so its fill sits under the road instead of on
                            top of it. Empty data draws nothing. */}
                        <MapGeoJSON
                            data={ringData ?? EMPTY_FEATURE_COLLECTION}
                            fillPaint={RING_FILL_PAINT}
                            linePaint={RING_LINE_PAINT}
                        />
                        {/* This mounts before the route layers below so the road stays
                            on top where the two overlap. It is always mounted for the
                            same reason the route layers are: MapLibre appends layers
                            in mount order, and an empty source draws nothing. */}
                        <MapRoute
                            coordinates={straightLineCoords}
                            color={STRAIGHT_LINE_COLOR}
                            width={2}
                            opacity={straightOpacity}
                            dashArray={STRAIGHT_LINE_DASH}
                        />
                        {/* These two layers must stay mounted and stay before the comparison
                            layer below. MapLibre appends layers in mount order; remounting the
                            route later puts the solid blue line over the amber tiles and hides
                            them. Empty coordinates are fine — MapRoute clears the source so
                            no stale line is left behind. */}
                        <MapRoute
                            coordinates={animatedCoords}
                            color={MAP_ACCENT}
                            width={12}
                            opacity={routeHaloOpacity}
                            interactive={false}
                        />
                        <MapRoute
                            coordinates={animatedCoords}
                            color={MAP_ACCENT}
                            width={4}
                            opacity={routeLineOpacity}
                        />
                        {showTiles && (
                            <MapGeoJSON
                                data={tileData}
                                fillPaint={false}
                                interactive={false}
                                linePaint={tileLinePaint}
                            />
                        )}
                        {showTiles && tiles.length > 1 && (
                            <>
                                {tiles.slice(1).map((piece, i) => (
                                    <MapMarker
                                        key={`tile-boundary-start-${i + 1}`}
                                        longitude={piece.coordinates[0][0]}
                                        latitude={piece.coordinates[0][1]}
                                        className="pointer-events-none"
                                    >
                                        <MarkerContent aria-hidden="true" className="pointer-events-none">
                                            <div
                                                className="h-1.5 w-1.5 rounded-full ring-1 ring-white"
                                                style={{ backgroundColor: LANDMARK_COLOR }}
                                            />
                                        </MarkerContent>
                                    </MapMarker>
                                ))}
                                {!tilesReachEnd && tileEndCoord && (
                                    <MapMarker
                                        key="tile-boundary-end"
                                        longitude={tileEndCoord[0]}
                                        latitude={tileEndCoord[1]}
                                        className="pointer-events-none"
                                    >
                                        <MarkerContent aria-hidden="true" className="pointer-events-none">
                                            <div
                                                className="h-1.5 w-1.5 rounded-full ring-1 ring-white"
                                                style={{ backgroundColor: LANDMARK_COLOR }}
                                            />
                                        </MarkerContent>
                                    </MapMarker>
                                )}
                            </>
                        )}
                        {showLandmark && (
                            <MapRoute
                                coordinates={landmarkCoords}
                                color={LANDMARK_COLOR}
                                width={5}
                                opacity={0.95}
                                interactive={false}
                            />
                        )}
                        {showLandmark && landmarkLabelPos && (
                            <MapMarker
                                longitude={landmarkLabelPos[0]}
                                latitude={landmarkLabelPos[1]}
                                offset={[0, -16]}
                                className="pointer-events-none"
                            >
                                <LineLabel
                                    color={LANDMARK_COLOR}
                                    label={focusedFrame.anchor.label}
                                    distanceKm={focusedFrame.spanKm}
                                    distanceUnit={distanceUnit}
                                />
                            </MapMarker>
                        )}
                        {travelerPoint && (
                            <MapMarker
                                longitude={travelerPoint[0]}
                                latitude={travelerPoint[1]}
                            >
                                <MarkerContent
                                    aria-hidden="true"
                                    className="pointer-events-none cursor-default"
                                >
                                    <div className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-white bg-foreground text-background shadow-lg">
                                        {travelMode === "walking" ? (
                                            <Footprints className="h-4 w-4" />
                                        ) : (
                                            <Car className="h-4 w-4" />
                                        )}
                                    </div>
                                </MarkerContent>
                            </MapMarker>
                        )}
                        {camera === "ring" && ringPick && ringLocation && (
                            <>
                                <MapRoute
                                    coordinates={[
                                        [ringLocation.lng, ringLocation.lat],
                                        [ringPick.place.lng, ringPick.place.lat],
                                    ]}
                                    color={MAP_ACCENT}
                                    width={3}
                                    opacity={0.9}
                                    dashArray={PLACE_LINE_DASH}
                                    interactive={false}
                                />
                                <MapMarker
                                    longitude={ringPick.place.lng}
                                    latitude={ringPick.place.lat}
                                    className="pointer-events-none"
                                >
                                    <MarkerContent className="pointer-events-none cursor-default">
                                        <span className="flex max-w-[calc(100vw-4rem)] items-center gap-1.5 rounded-full bg-background/90 px-2 py-0.5 text-[11px] font-semibold text-foreground shadow-md backdrop-blur-md sm:max-w-none sm:gap-2 sm:px-2.5 sm:py-1 sm:text-xs">
                                            <span
                                                className="h-2 w-2 shrink-0 rounded-full bg-map-accent"
                                                aria-hidden="true"
                                            />
                                            <span className="max-w-[7rem] truncate sm:max-w-[10rem]">
                                                {ringPick.place.name}
                                            </span>
                                            <span className="shrink-0 tabular-nums text-muted-foreground">
                                                {formatDistance(
                                                    ringPick.distanceKm,
                                                    distanceUnit,
                                                )}
                                                {ringMiss ? " · closest" : ""}
                                            </span>
                                        </span>
                                    </MarkerContent>
                                </MapMarker>
                            </>
                        )}
                        {straightLabelPos && !linesCoincide && !straightLabelCollides && (
                            <MapMarker
                                longitude={straightLabelPos[0]}
                                latitude={straightLabelPos[1]}
                                offset={[0, -14]}
                                className="pointer-events-none"
                            >
                                <LineLabel
                                    color={STRAIGHT_LINE_COLOR}
                                    dashed
                                    srLabel="Straight line"
                                    distanceKm={straightLineKm}
                                    distanceUnit={distanceUnit}
                                    style={{
                                        opacity:
                                            camera === "ring"
                                                ? 0
                                                : contextOpacity,
                                    }}
                                />
                            </MapMarker>
                        )}
                        {routeLabelPos && (
                            <MapMarker
                                longitude={routeLabelPos[0]}
                                latitude={routeLabelPos[1]}
                                offset={[0, 16]}
                                className="pointer-events-none"
                            >
                                <LineLabel
                                    color={MAP_ACCENT}
                                    srLabel="Route"
                                    distanceKm={routeLineKm}
                                    distanceUnit={distanceUnit}
                                    style={{
                                        opacity:
                                            travelRunning ||
                                            travelStarting ||
                                            camera === "ring"
                                                ? 0
                                                : routeLabelOpacity *
                                                  contextOpacity,
                                    }}
                                />
                            </MapMarker>
                        )}
                        {route && (
                            <>
                                <MapMarker
                                    longitude={route.startCoords[1]}
                                    latitude={route.startCoords[0]}
                                >
                                    <MarkerContent style={{ opacity: contextOpacity }}>
                                        <button
                                            type="button"
                                            aria-label={route.start}
                                            className="block cursor-pointer rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                                        >
                                            <div
                                                className={`${markerClass} bg-foreground`}
                                            />
                                        </button>
                                    </MarkerContent>
                                    <MarkerPopup>{route.start}</MarkerPopup>
                                </MapMarker>
                                <MapMarker
                                    longitude={route.endCoords[1]}
                                    latitude={route.endCoords[0]}
                                >
                                    <MarkerContent style={{ opacity: contextOpacity }}>
                                        <button
                                            type="button"
                                            aria-label={route.end}
                                            className="block cursor-pointer rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                                        >
                                            <div
                                                className={`${markerClass} bg-foreground`}
                                            />
                                        </button>
                                    </MarkerContent>
                                    <MarkerPopup>{route.end}</MarkerPopup>
                                </MapMarker>
                            </>
                        )}
                        {userLocation && (
                                <MapMarker
                                    longitude={userLocation.lng}
                                    latitude={userLocation.lat}
                                >
                                    <MarkerContent>
                                        <button
                                            type="button"
                                            aria-label="You are here"
                                            className="relative block cursor-pointer rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                                        >
                                            <div className="absolute inset-0 h-4 w-4 rounded-full animate-pulse-soft motion-reduce:animate-none" />
                                            <div className="relative h-4 w-4 rounded-full border-2 border-white bg-map-accent shadow-lg ring-2 ring-map-accent/50" />
                                        </button>
                                    </MarkerContent>
                                    <MarkerPopup>You are here</MarkerPopup>
                                </MapMarker>
                        )}
                        <MapControls
                            showZoom
                            showCompass={false}
                            showLocate={false}
                            showFullscreen={false}
                        />
                    </Map>
                    {!ringLocation && !route && (
                        <div className="pointer-events-none absolute inset-x-3 top-3 z-10 flex justify-center md:top-6">
                            <div className="flex max-w-full items-center gap-1.5 whitespace-nowrap rounded-xl bg-background/90 px-3.5 py-2 text-sm font-medium text-foreground shadow-md backdrop-blur-md">
                                <MapPin className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                                <span className="truncate">Set your location to begin</span>
                            </div>
                        </div>
                    )}
                    <div
                        ref={actionRowRef}
                        className={`absolute left-3 z-10 flex max-w-[calc(100%-1.5rem)] flex-wrap items-center gap-1.5 sm:gap-2 ${
                            !ringLocation && !route ? "top-16" : "top-3"
                        }`}
                    >
                        <p className="sr-only" role="status">
                            {mapStatus}
                        </p>
                        {isTraveling ? (
                            <Button
                                type="button"
                                className="h-10 px-2.5 text-xs shadow-md sm:px-3 sm:text-sm md:h-8"
                                aria-label={
                                    travelMode === "walking"
                                        ? "Stop walking this route"
                                        : "Stop driving this route"
                                }
                                onClick={stopTravel}
                            >
                                Stop
                            </Button>
                        ) : showBack ? (
                            <Button
                                type="button"
                                className="h-10 px-2.5 text-xs shadow-md sm:px-3 sm:text-sm md:h-8"
                                onClick={backToRoute}
                            >
                                Back to route
                            </Button>
                        ) : (
                            <>
                                {canTravel && (
                                    <Button
                                        type="button"
                                        className="h-10 gap-1 px-2.5 text-xs shadow-md sm:gap-1.5 sm:px-3 sm:text-sm md:h-8"
                                        onClick={startTravel}
                                    >
                                        {travelMode === "walking" ? (
                                            <>
                                                <Footprints
                                                    className="h-3.5 w-3.5"
                                                    aria-hidden="true"
                                                />
                                                Walk this route
                                            </>
                                        ) : (
                                            <>
                                                <Car
                                                    className="h-3.5 w-3.5"
                                                    aria-hidden="true"
                                                />
                                                Drive this route
                                            </>
                                        )}
                                    </Button>
                                )}
                                {canSpin && (
                                    <Button
                                        type="button"
                                        variant="outline"
                                        className="h-10 bg-background/90 px-2.5 text-xs shadow-md sm:px-3 sm:text-sm md:h-8"
                                        onClick={spinRing}
                                    >
                                        Somewhere this far
                                    </Button>
                                )}
                            </>
                        )}
                    </div>
                    <MapOverlay
                        route={route}
                        distanceKm={displayDistanceKm}
                        estimatedMinutes={estimatedMinutes}
                        minutesOverride={minutesOverride}
                        travelMode={travelMode}
                        distanceUnit={distanceUnit}
                        comparison={comparisonLegend}
                    />
                </div>
                <RouteSeamBar
                    route={route}
                    distanceKm={displayDistanceKm}
                    estimatedMinutes={estimatedMinutes}
                    minutesOverride={minutesOverride}
                    travelMode={travelMode}
                    distanceUnit={distanceUnit}
                    comparison={comparisonLegend}
                    isRouteLoading={isRouteLoading}
                />
            </CardContent>
        </Card>
    );
}

const MOBILE_ACTION_ROW_FALLBACK_BOTTOM = 52; // top-3 (12px) + h-10 (40px)
const MOBILE_MARKER_RADIUS_PX = 8; // h-4 w-4 marker
const MOBILE_MARKER_CLEARANCE = MOBILE_MARKER_RADIUS_PX + 4;
const MIN_FIT_BAND_PX = 40;

export function getRouteFitPadding(
    container,
    { actionBottom = 0, isDesktop } = {},
) {
    const height = container?.clientHeight || 0;
    const desktop =
        isDesktop ??
        (typeof window !== "undefined" &&
            window.matchMedia?.("(min-width: 768px)").matches);

    if (desktop) {
        return {
            top: 64,
            // Leave room for the bottom-left floating MapOverlay card and
            // bottom-right attribution pill without crushing short viewports.
            bottom: height ? Math.min(188, Math.round(height * 0.28)) : 168,
            left: 56,
            right: 60,
        };
    }

    const rowBottom =
        actionBottom > 0 ? actionBottom : MOBILE_ACTION_ROW_FALLBACK_BOTTOM;
    const minClearTop = Math.ceil(rowBottom + MOBILE_MARKER_RADIUS_PX);
    const desiredTop = Math.ceil(rowBottom + MOBILE_MARKER_CLEARANCE);
    const desiredBottom = height
        ? Math.min(52, Math.round(height * 0.19))
        : 48;
    const maxTop = height
        ? Math.max(minClearTop, height - desiredBottom - MIN_FIT_BAND_PX)
        : desiredTop;

    return {
        // Clear the measured top-left action row (handles wrapping at narrow
        // widths) plus marker radius, without exceeding container height.
        top: height
            ? Math.min(
                  height - desiredBottom - 1,
                  Math.min(desiredTop, maxTop),
              )
            : desiredTop,
        // Clear marker radius + bottom-right attribution pill.
        bottom: desiredBottom,
        left: 44,
        right: 52,
    };
}

function FitRouteBounds({
    route,
    actualRouteCoords,
    nonce = 0,
    actionRowRef,
}) {
    const { map, isLoaded } = useMap();

    const fitKey =
        actualRouteCoords?.length > 1
            ? `osrm:${actualRouteCoords[0][0].toFixed(4)},${actualRouteCoords[0][1].toFixed(4)}-${actualRouteCoords[actualRouteCoords.length - 1][0].toFixed(4)},${actualRouteCoords[actualRouteCoords.length - 1][1].toFixed(4)}`
            : `route:${route.startCoords[0].toFixed(4)},${route.startCoords[1].toFixed(4)}-${route.endCoords[0].toFixed(4)},${route.endCoords[1].toFixed(4)}`;

    useEffect(() => {
        if (!map || !isLoaded) return;

        const container = map.getContainer();
        if (!container) return;

        const readActionBottom = () => {
            const el = actionRowRef?.current;
            if (!el || !el.offsetHeight) return 0;
            return el.offsetTop + el.offsetHeight;
        };

        const applyFit = (instant = false) => {
            if (!container.clientHeight) return;
            map.resize();

            const padding = getRouteFitPadding(container, {
                actionBottom: readActionBottom(),
            });
            const reduceMotion = instant || prefersReducedMotion();

            if (actualRouteCoords?.length > 1) {
                let minLng = Infinity,
                    maxLng = -Infinity,
                    minLat = Infinity,
                    maxLat = -Infinity;
                for (const [lng, lat] of actualRouteCoords) {
                    if (lng < minLng) minLng = lng;
                    if (lng > maxLng) maxLng = lng;
                    if (lat < minLat) minLat = lat;
                    if (lat > maxLat) maxLat = lat;
                }
                const lngPad = Math.max((maxLng - minLng) * 0.1, 0.005);
                const latPad = Math.max((maxLat - minLat) * 0.1, 0.005);
                map.fitBounds(
                    [
                        [minLng - lngPad, minLat - latPad],
                        [maxLng + lngPad, maxLat + latPad],
                    ],
                    {
                        padding,
                        maxZoom: 14,
                        animate: !reduceMotion,
                        duration: reduceMotion ? 0 : 1000,
                    },
                );
            } else {
                const sw = [route.startCoords[1], route.startCoords[0]];
                const ne = [route.endCoords[1], route.endCoords[0]];
                map.fitBounds([sw, ne], {
                    padding,
                    maxZoom: 14,
                    animate: !reduceMotion,
                    duration: reduceMotion ? 0 : 1000,
                });
            }
        };

        // Defer one frame so sibling layout shifts (e.g. RouteSeamBar docking
        // under the map on mobile) settle before resize + fitBounds measure.
        const rafId = requestAnimationFrame(() => applyFit(false));

        // Re-fit when the map container or overlay action row resizes (e.g.
        // wrapping buttons on narrow viewports or orientation change) so pins
        // stay clear of overlays and viewport edges mid-route.
        let lastWidth = container.clientWidth;
        let lastHeight = container.clientHeight;
        let lastActionBottom = readActionBottom();
        let resizeTimer = null;
        const observer =
            typeof ResizeObserver !== "undefined"
                ? new ResizeObserver(() => {
                      const nextWidth = container.clientWidth;
                      const nextHeight = container.clientHeight;
                      const nextActionBottom = readActionBottom();
                      if (
                          Math.abs(nextWidth - lastWidth) <= 4 &&
                          Math.abs(nextHeight - lastHeight) <= 4 &&
                          Math.abs(nextActionBottom - lastActionBottom) <= 4
                      ) {
                          return;
                      }
                      lastWidth = nextWidth;
                      lastHeight = nextHeight;
                      lastActionBottom = nextActionBottom;
                      if (resizeTimer) clearTimeout(resizeTimer);
                      resizeTimer = setTimeout(() => applyFit(true), 120);
                  })
                : null;
        observer?.observe(container);
        if (actionRowRef?.current) {
            observer?.observe(actionRowRef.current);
        }

        return () => {
            cancelAnimationFrame(rafId);
            if (resizeTimer) clearTimeout(resizeTimer);
            observer?.disconnect();
        };
        // nonce lets a cancelled trip lead-in restore the route framing
        // without remounting this component.
    }, [map, isLoaded, fitKey, nonce, actionRowRef]);

    return null;
}

// Fallback viewport control while a distance is entered but no route pair has
// matched yet (nearby places still loading or unavailable): fit the radius
// ring around the active location so the map still responds to input. Once a
// route exists, FitRouteBounds owns the viewport. Debounced so fast typing
// ("25" as "2" then "5") doesn't fire a fit per keystroke.
function FitDistanceRing({ location, radiusKm, delay = 350, include = null }) {
    const { map, isLoaded } = useMap();

    useEffect(() => {
        if (!map || !isLoaded || !location || !(radiusKm > 0)) return;

        const container = map.getContainer();
        if (!container || !container.clientHeight) return;
        map.resize();

        const reduceMotion = prefersReducedMotion();

        const timer = setTimeout(() => {
            const lat = location.lat;
            const lng = location.lng;
            const fitRadiusKm = Math.min(radiusKm, MAX_RING_RADIUS_KM);
            const dLat = fitRadiusKm / 111.32;
            const cosLat = Math.max(0.1, Math.cos((lat * Math.PI) / 180));
            const dLng = fitRadiusKm / (111.32 * cosLat);
            const sw = [lng - dLng, Math.max(-85, lat - dLat)];
            const ne = [lng + dLng, Math.min(85, lat + dLat)];
            if (include) {
                const incLng = Number(include.lng);
                const incLat = Number(include.lat);
                if (Number.isFinite(incLng) && Number.isFinite(incLat)) {
                    sw[0] = Math.min(sw[0], incLng);
                    sw[1] = Math.min(sw[1], incLat);
                    ne[0] = Math.max(ne[0], incLng);
                    ne[1] = Math.max(ne[1], incLat);
                }
            }
            map.fitBounds(
                [sw, ne],
                {
                    padding: 56,
                    maxZoom: 13,
                    animate: !reduceMotion,
                    duration: reduceMotion ? 0 : 600,
                },
            );
        }, delay);

        return () => clearTimeout(timer);
    }, [map, isLoaded, location?.lat, location?.lng, radiusKm, delay, include?.lat, include?.lng]);

    return null;
}

// Keeps the viewport on the active location when no route owns it (routes are
// fitted by FitRouteBounds). Fires only when the location or route presence
// actually changes, so user panning isn't fought on unrelated re-renders.
function RecenterOnLocation({ location, route }) {
    const { map, isLoaded } = useMap();

    const locationKey = location
        ? `${location.lat.toFixed(4)},${location.lng.toFixed(4)}`
        : "default";
    const routeActive = Boolean(route);

    useEffect(() => {
        if (!map || !isLoaded || routeActive) return;

        const center = location
            ? [location.lng, location.lat]
            : NEUTRAL_CENTER;
        const reduceMotion = prefersReducedMotion();
        map.flyTo({
            center,
            zoom: location ? REGION_ZOOM : NEUTRAL_ZOOM,
            duration: reduceMotion ? 0 : 800,
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [map, isLoaded, locationKey, routeActive]);

    return null;
}

function FitPositions({ positions }) {
    const { map, isLoaded } = useMap();
    const key = positions
        .map((point) => `${point[0].toFixed(5)},${point[1].toFixed(5)}`)
        .join("|");

    useEffect(() => {
        if (!map || !isLoaded || positions.length === 0) return;
        const container = map.getContainer();
        if (!container || !container.clientHeight) return;
        map.resize();

        let minLng = Infinity;
        let maxLng = -Infinity;
        let minLat = Infinity;
        let maxLat = -Infinity;
        for (const [lng, lat] of positions) {
            if (lng < minLng) minLng = lng;
            if (lng > maxLng) maxLng = lng;
            if (lat < minLat) minLat = lat;
            if (lat > maxLat) maxLat = lat;
        }
        const reduceMotion = prefersReducedMotion();
        map.fitBounds(
            [
                [minLng, minLat],
                [maxLng, maxLat],
            ],
            {
                padding: { top: 64, bottom: 60, left: 64, right: 64 },
                maxZoom: 14,
                animate: !reduceMotion,
                duration: reduceMotion ? 0 : 800,
            },
        );
        // positions is captured with key; the string is the change signal.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [map, isLoaded, key]);

    return null;
}

function FollowTraveler({ lng, lat }) {
    const { map, isLoaded } = useMap();

    useEffect(() => {
        if (!map || !isLoaded || !Number.isFinite(lng) || !Number.isFinite(lat)) {
            return;
        }
        map.jumpTo({ center: [lng, lat] });
    }, [map, isLoaded, lng, lat]);

    return null;
}

function CancelFollowOnDrag({ onDrag }) {
    const { map, isLoaded } = useMap();

    useEffect(() => {
        if (!map || !isLoaded) return undefined;
        const stop = () => onDrag();
        map.on("dragstart", stop);
        return () => map.off("dragstart", stop);
    }, [map, isLoaded, onDrag]);

    return null;
}

function LabelCollisionCheck({ straightPos, routePos, onCollideChange }) {
    const { map, isLoaded } = useMap();
    const sLng = straightPos?.[0];
    const sLat = straightPos?.[1];
    const rLng = routePos?.[0];
    const rLat = routePos?.[1];

    useEffect(() => {
        if (
            !map ||
            !isLoaded ||
            typeof map.project !== "function" ||
            sLng == null ||
            sLat == null ||
            rLng == null ||
            rLat == null
        ) {
            onCollideChange(false);
            return undefined;
        }

        const check = () => {
            const straightPoint = map.project([sLng, sLat]);
            const routePoint = map.project([rLng, rLat]);
            const dx = Math.abs(straightPoint.x - routePoint.x);
            const dy = Math.abs(
                (straightPoint.y - 14) - (routePoint.y + 16),
            );
            onCollideChange(dx < 120 && dy < 34);
        };

        check();
        map.on("moveend", check);
        map.on("zoomend", check);
        map.on("resize", check);
        return () => {
            map.off("moveend", check);
            map.off("zoomend", check);
            map.off("resize", check);
        };
    }, [map, isLoaded, sLng, sLat, rLng, rLat, onCollideChange]);

    return null;
}
