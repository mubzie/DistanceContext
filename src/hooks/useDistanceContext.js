import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useGeolocation } from "./useGeolocation";
import { useNearbyPlaces } from "./useNearbyPlaces";
import {
    loadSouthWestPlaces,
    useSouthWestPlaces,
} from "./useSouthWestPlaces";
import { useGeocodedPlace } from "./useGeocodedPlace";
import { useAnchors } from "./useAnchors";
import {
    DEFAULT_FRAME_LIMIT,
    buildAnchorFrames,
    framePhrase,
    isDistinctAnchor,
} from "../utils/anchor";
import { landmarkFrames } from "../data/landmarks";
import { haversineDistanceKm, toKilometers } from "../utils/distance";
import { formatDistance, formatTime } from "../utils/format";
import { bestLocalMatch, mergePlaceLists } from "../utils/placeMatch";
import { getPlacesStatus } from "../utils/placesStatus";
import { LAGOS_PLACES } from "../data/lagosPlaces";
import {
    reverseGeocode,
    forwardGeocode,
    locationViewbox,
} from "../utils/geocode";
import { findKnownLocation } from "../data/knownLocations";
import { findStaticPlace as findStaticPlaceInDataset } from "../utils/staticPlaces";
import {
    clearManualLocation,
    isUsableLocation,
    loadManualLocation,
    saveManualLocation,
    shouldUseLagosFallback,
} from "../utils/location";
import { fetchOsrmRoute } from "../utils/routing";

const speedByMode = {
    walking: 5,
    driving: 30,
};

const LAGOS_CENTER = { lat: 6.5244, lng: 3.3792 };
const PREFS_KEY = "dc_prefs";
const EMPTY_PLACES = [];

// Local-context guardrail: routes between places farther apart than this are
// outside the app's purpose (and would produce absurd OSRM fetches), so they
// are blocked with a clear message instead of drawn.
const MAX_ROUTE_KM = 100;

// Pairs closer than this are meaningless as context (duplicate OSM nodes,
// same place mapped twice) — they'd render as "0.0 km" and win the closest
// match for tiny inputs, so they're kept out entirely.
const MIN_PAIR_KM = 0.5;

function loadPrefs() {
    try {
        const raw = localStorage.getItem(PREFS_KEY);
        return raw ? JSON.parse(raw) : {};
    } catch {
        return {};
    }
}

function savePrefs(prefs) {
    try {
        localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {
        // Ignore: preferences degrade to session-only when storage is unavailable.
    }
}

export function useDistanceContext({ autoLocate = true } = {}) {
    const [savedManualLocation] = useState(loadManualLocation);
    const initialLocation = useMemo(
        () =>
            savedManualLocation
                ? {
                      lat: savedManualLocation.lat,
                      lng: savedManualLocation.lng,
                      accuracyMeters: null,
                      source: "manual",
                  }
                : null,
        [savedManualLocation],
    );
    const handleUsableGpsFix = useCallback(() => {
        setPendingManualRegion(null);
        clearManualLocation();
    }, []);
    const {
        location: geoLocation,
        loading: geoLoading,
        error: geoError,
        source: locationSource,
        accuracyMeters,
        requestLocation,
        setManualLocation,
    } = useGeolocation({
        autoStart: autoLocate && !savedManualLocation,
        initialLocation,
        onUsableGpsFix: handleUsableGpsFix,
    });

    // No implicit default location: context only exists once a confirmed GPS
    // fix or a manual location exists. Unusable fixes (accuracy > 2 km) are
    // gated out so a coarse network guess never produces a false map pin,
    // false places fetch, or incorrect regional context.
    const locationUsable = isUsableLocation(geoLocation);
    const activeLocation = locationUsable ? geoLocation : null;
    const hasLocation = Boolean(activeLocation);

    const [locationName, setLocationName] = useState(
        savedManualLocation?.name ?? "",
    );
    const [locationRegion, setLocationRegion] = useState(
        savedManualLocation
            ? {
                  state: savedManualLocation.state ?? null,
                  stateCode: savedManualLocation.stateCode ?? null,
              }
            : null,
    );
    const [pendingManualRegion, setPendingManualRegion] = useState(() =>
        savedManualLocation &&
        !savedManualLocation.state &&
        !savedManualLocation.stateCode
            ? {
                  lat: savedManualLocation.lat,
                  lng: savedManualLocation.lng,
                  name: savedManualLocation.name,
              }
            : null,
    );
    const [locationSearchLoading, setLocationSearchLoading] = useState(false);
    const [locationSearchError, setLocationSearchError] = useState(null);
    const locationSearchIdRef = useRef(0);
    const locationSearchAbortRef = useRef(null);

    const {
        places: remotePlaces,
        loading: remotePlacesLoading,
        error: remotePlacesError,
        retry: retryPlaces,
    } = useNearbyPlaces(activeLocation);

    const {
        places: staticPlaces,
        loading: staticPlacesLoading,
        findPlace: findStaticPlace,
    } = useSouthWestPlaces(activeLocation, locationRegion?.stateCode);

    // Curated Lagos places and landmarks only apply when the user is confirmed
    // to be in Lagos State (NG-LA) and within 50 km of central Lagos.
    const useLagosCurated = useMemo(() => {
        if (!activeLocation) return false;
        const distanceKm = haversineDistanceKm(
            [activeLocation.lat, activeLocation.lng],
            [LAGOS_CENTER.lat, LAGOS_CENTER.lng],
        );
        return shouldUseLagosFallback({
            state: locationRegion?.state,
            stateCode: locationRegion?.stateCode,
            distanceKm,
        });
    }, [activeLocation, locationRegion]);

    const nearbyPlaces = useMemo(() => {
        if (!activeLocation) return [];
        return mergePlaceLists(
            remotePlaces ?? [],
            staticPlaces,
            useLagosCurated ? LAGOS_PLACES : [],
        );
    }, [activeLocation, remotePlaces, staticPlaces, useLagosCurated]);

    // Static data must win over the live loading state: when saved places are
    // available, show the local list immediately and let the live request fill
    // in later. The fallback notice only appears after a live failure.
    const { placesLoading, placesFallback, placesError } = getPlacesStatus({
        hasLocation,
        remotePlaces,
        remotePlacesLoading,
        remotePlacesError,
        staticPlaces,
        staticPlacesLoading,
        useLagosCurated,
    });

    const saved = loadPrefs();

    const [mode, setMode] = useState("distance");
    const [distanceValue, setDistanceValue] = useState("");
    const [distanceUnit, setDistanceUnit] = useState(
        saved.distanceUnit ?? "km",
    );
    const [travelMode, setTravelMode] = useState(saved.travelMode ?? "walking");
    const [customStart, setCustomStart] = useState("");
    const [customEnd, setCustomEnd] = useState("");
    const [selectedAnchor, setSelectedAnchor] = useState(null);

    // Session-only: suggestions are a first-run affordance. Once the user
    // enters a distance or picks a suggestion, they never come back until a
    // full reload. Never persisted.
    const [hasStartedContext, setHasStartedContext] = useState(false);

    // Anchors are the user's own known routes (Home → Work, the school run).
    // Kept in their own storage record so prefs can't overwrite them.
    const {
        anchors,
        addAnchor,
        removeAnchor,
        renameAnchor,
        canAdd: canAddAnchor,
        maxAnchors,
    } = useAnchors();

    useEffect(() => {
        savePrefs({ travelMode, distanceUnit });
    }, [travelMode, distanceUnit]);

    useEffect(() => {
        if (!activeLocation) {
            setLocationName("");
            setLocationRegion(null);
            setPendingManualRegion(null);
            return;
        }

        if (locationSource === "manual") {
            return;
        }

        // A new coordinate invalidates the previous area and region. Clear
        // them before the request so the curated Lagos fallback stays off
        // until the new region resolves; otherwise a previous Lagos name or
        // region can linger over a new Ogun fix for the geocode timeout.
        setLocationName("");
        setLocationRegion(null);
        setPendingManualRegion(null);

        const controller = new AbortController();

        reverseGeocode(activeLocation.lat, activeLocation.lng, {
            signal: controller.signal,
        })
            .then((result) => {
                if (controller.signal.aborted) return;
                setLocationName(result.name);
                setLocationRegion({
                    state: result.state ?? null,
                    stateCode: result.stateCode ?? null,
                });
            })
            .catch(() => {
                if (controller.signal.aborted) return;
                const latStr = `${Math.abs(activeLocation.lat).toFixed(2)}°${activeLocation.lat >= 0 ? "N" : "S"}`;
                const lngStr = `${Math.abs(activeLocation.lng).toFixed(2)}°${activeLocation.lng >= 0 ? "E" : "W"}`;
                setLocationName(`${latStr}, ${lngStr}`);
                setLocationRegion(null);
            });

        return () => {
            controller.abort();
        };
    }, [activeLocation?.lat, activeLocation?.lng, locationSource]);

    // Enrich manual selections whose source list lacks state metadata (e.g.
    // curated LAGOS_PLACES entries like "Ikeja GRA" or Overpass POIs) so
    // regional curation stays accurate without hardcoding NG-LA for Ogun towns.
    useEffect(() => {
        if (locationSource !== "manual" || !pendingManualRegion) return;

        const { lat, lng, name } = pendingManualRegion;
        const controller = new AbortController();

        reverseGeocode(lat, lng, { signal: controller.signal })
            .then((result) => {
                if (controller.signal.aborted) return;
                const state = result.state ?? null;
                const stateCode = result.stateCode ?? null;
                if (state || stateCode) {
                    setLocationRegion({ state, stateCode });
                    saveManualLocation({ lat, lng, name, state, stateCode });
                }
                setPendingManualRegion(null);
            })
            .catch(() => {
                if (controller.signal.aborted) return;
                setPendingManualRegion(null);
            });

        return () => {
            controller.abort();
        };
    }, [locationSource, pendingManualRegion]);

    useEffect(() => {
        setSelectedAnchor(null);
        setCustomStart("");
        setCustomEnd("");
    }, [activeLocation?.lat, activeLocation?.lng]);

    const updateCustomStart = useCallback((value) => {
        setSelectedAnchor(null);
        setCustomStart(value);
    }, []);

    const updateCustomEnd = useCallback((value) => {
        setSelectedAnchor(null);
        setCustomEnd(value);
    }, []);

    const selectAnchorRoute = useCallback((anchor) => {
        if (!anchor?.a || !anchor?.b) return;
        setSelectedAnchor(anchor);
        setHasStartedContext(true);
        setMode("route");
        setCustomStart(anchor.a.name);
        setCustomEnd(anchor.b.name);
    }, []);

    useEffect(() => {
        return () => {
            locationSearchAbortRef.current?.abort();
        };
    }, []);

    const clearLocationSearchError = useCallback(() => {
        setLocationSearchError(null);
    }, []);

    const cancelLocationSearch = useCallback(() => {
        locationSearchIdRef.current += 1;
        locationSearchAbortRef.current?.abort();
        locationSearchAbortRef.current = null;
        setLocationSearchLoading(false);
        setLocationSearchError(null);
    }, []);

    const handleLocationSearch = useCallback(
        async (query) => {
            const trimmed = query.trim();
            if (!trimmed) return false;

            const requestId = ++locationSearchIdRef.current;
            locationSearchAbortRef.current?.abort();
            const controller = new AbortController();
            locationSearchAbortRef.current = controller;

            setLocationSearchLoading(true);
            setLocationSearchError(null);
            try {
                const applyLocal = (place, { enrichRegion = false } = {}) => {
                    if (requestId !== locationSearchIdRef.current) return false;
                    const state = place.state ?? null;
                    const stateCode = place.stateCode ?? null;
                    setManualLocation(place.lat, place.lng);
                    setLocationName(place.name);
                    setLocationRegion({ state, stateCode });
                    setPendingManualRegion(
                        enrichRegion && !state && !stateCode
                            ? {
                                  lat: place.lat,
                                  lng: place.lng,
                                  name: place.name,
                              }
                            : null,
                    );
                    saveManualLocation({
                        lat: place.lat,
                        lng: place.lng,
                        name: place.name,
                        state,
                        stateCode,
                    });
                    return true;
                };

                // Local settlements beat Nominatim POIs: "Ogijo" is a
                // settlement in the static dataset, while Nominatim's top
                // matches are Ogijo-named POIs addressed to Itamaga village.
                const knownLocation = findKnownLocation(trimmed);
                if (knownLocation) return applyLocal(knownLocation);

                const staticMatch = findStaticPlace(trimmed);
                if (staticMatch) return applyLocal(staticMatch);

                const localMatch = bestLocalMatch(trimmed, [nearbyPlaces]);
                if (localMatch) {
                    return applyLocal(localMatch.place, { enrichRegion: true });
                }

                const searchAnchor = geoLocation ?? activeLocation;
                try {
                    const staticDataset = await loadSouthWestPlaces();
                    if (
                        controller.signal.aborted ||
                        requestId !== locationSearchIdRef.current
                    ) {
                        return false;
                    }
                    const lazyStaticMatch = findStaticPlaceInDataset(
                        staticDataset,
                        trimmed,
                        searchAnchor,
                    );
                    if (lazyStaticMatch) return applyLocal(lazyStaticMatch);
                } catch {
                    // Static dataset failed to load; continue to live geocoding.
                }

                const result = await forwardGeocode(trimmed, {
                    signal: controller.signal,
                    viewbox: searchAnchor
                        ? locationViewbox(searchAnchor.lat, searchAnchor.lng)
                        : undefined,
                });
                return applyLocal(result);
            } catch (err) {
                if (
                    err?.name === "AbortError" ||
                    requestId !== locationSearchIdRef.current
                ) {
                    return false;
                }
                setLocationSearchError(
                    err.message ||
                        "Location search is unavailable. Check your connection and try again.",
                );
                return false;
            } finally {
                if (requestId === locationSearchIdRef.current) {
                    setLocationSearchLoading(false);
                    if (locationSearchAbortRef.current === controller) {
                        locationSearchAbortRef.current = null;
                    }
                }
            }
        },
        [
            activeLocation,
            geoLocation,
            setManualLocation,
            findStaticPlace,
            nearbyPlaces,
        ],
    );

    const placePairs = useMemo(() => {
        if (!nearbyPlaces || nearbyPlaces.length < 2) return [];
        const pairs = [];
        for (let i = 0; i < nearbyPlaces.length; i++) {
            for (let j = i + 1; j < nearbyPlaces.length; j++) {
                const a = nearbyPlaces[i];
                const b = nearbyPlaces[j];
                const baseDistanceKm = haversineDistanceKm(
                    [a.lat, a.lng],
                    [b.lat, b.lng],
                );
                if (baseDistanceKm < MIN_PAIR_KM) continue;
                pairs.push({
                    start: a.name,
                    end: b.name,
                    startCoords: [a.lat, a.lng],
                    endCoords: [b.lat, b.lng],
                    baseDistanceKm,
                });
            }
        }
        pairs.sort((a, b) => a.baseDistanceKm - b.baseDistanceKm);
        return pairs;
    }, [nearbyPlaces]);

    // Local place names resolve instantly; anything else is geocoded via
    // Nominatim (biased toward the active location) so the boxes accept any
    // city or area. The curated index is only consulted when the user is in
    // its region (the Lagos fallback is active).
    const curatedPlaces = useLagosCurated ? LAGOS_PLACES : EMPTY_PLACES;
    const anchorEndpoints = useMemo(
        () => anchors.flatMap((anchor) => [anchor.a, anchor.b]),
        [anchors],
    );
    const extraPlaces = useMemo(
        () => [...curatedPlaces, ...anchorEndpoints],
        [curatedPlaces, anchorEndpoints],
    );
    const {
        place: startPlace,
        loading: startPlaceLoading,
        error: startPlaceError,
        isGeocoded: startIsGeocoded,
        outsideArea: startOutsideArea,
    } = useGeocodedPlace(
        customStart,
        nearbyPlaces,
        activeLocation,
        extraPlaces,
    );
    const {
        place: endPlace,
        loading: endPlaceLoading,
        error: endPlaceError,
        isGeocoded: endIsGeocoded,
        outsideArea: endOutsideArea,
    } = useGeocodedPlace(customEnd, nearbyPlaces, activeLocation, extraPlaces);

    const activeSelectedAnchor =
        selectedAnchor &&
        mode === "route" &&
        customStart === selectedAnchor.a.name &&
        customEnd === selectedAnchor.b.name
            ? selectedAnchor
            : null;
    const resolvedStartPlace = activeSelectedAnchor?.a ?? startPlace;
    const resolvedEndPlace = activeSelectedAnchor?.b ?? endPlace;

    const routeDistanceKm = useMemo(() => {
        if (mode === "route") {
            if (resolvedStartPlace && resolvedEndPlace) {
                return haversineDistanceKm(
                    [resolvedStartPlace.lat, resolvedStartPlace.lng],
                    [resolvedEndPlace.lat, resolvedEndPlace.lng],
                );
            }
            return 0;
        }
        return toKilometers(Number(distanceValue) || 0, distanceUnit);
    }, [mode, resolvedStartPlace, resolvedEndPlace, distanceValue, distanceUnit]);

    // Anchors frame the entered distance against routes the user already knows.
    // They are compared as straight-line spans (the same measure routeDistanceKm
    // uses), never against OSRM road distance, so anchor framing and the
    // "Base route" metric can't contradict each other.
    // In route mode, exclude the active route itself so pinning a route never
    // compares it to itself.
    const anchorFrames = useMemo(() => {
        if (!routeDistanceKm) return [];
        const eligibleAnchors =
            mode === "route" && resolvedStartPlace && resolvedEndPlace
                ? anchors.filter((anchor) =>
                      isDistinctAnchor(anchor, [
                          { a: resolvedStartPlace, b: resolvedEndPlace },
                      ]),
                  )
                : anchors;
        const frames = buildAnchorFrames(routeDistanceKm, eligibleAnchors);
        // User anchors take precedence; landmarks only fill the remaining
        // slots, and strictly inside Lagos State (NG-LA) so Lagos bridges
        // and roads are never presented as context for Ogun or other states.
        if (!useLagosCurated || frames.length >= DEFAULT_FRAME_LIMIT) {
            return frames;
        }
        return [
            ...frames,
            ...landmarkFrames(routeDistanceKm, {
                limit: DEFAULT_FRAME_LIMIT - frames.length,
                excludeIds: frames.map((frame) => frame.anchor.id),
            }),
        ];
    }, [
        anchors,
        mode,
        resolvedStartPlace,
        resolvedEndPlace,
        routeDistanceKm,
        useLagosCurated,
    ]);

    const primaryAnchorFrame = anchorFrames[0] ?? null;

    // Blocked routes: both ends resolved but farther apart than the local
    // context allows. Kept out of contextualRoute so no OSRM request is made
    // and no summary/map route is produced; the input shows the reason.
    const routeTooFar =
        mode === "route" &&
        resolvedStartPlace &&
        resolvedEndPlace &&
        routeDistanceKm > MAX_ROUTE_KM;

    const contextualRoute = useMemo(() => {
        if (mode === "route") {
            if (routeTooFar) return null;
            if (resolvedStartPlace && resolvedEndPlace) {
                return {
                    start: resolvedStartPlace.name,
                    end: resolvedEndPlace.name,
                    startCoords: [resolvedStartPlace.lat, resolvedStartPlace.lng],
                    endCoords: [resolvedEndPlace.lat, resolvedEndPlace.lng],
                    baseDistanceKm: haversineDistanceKm(
                        [resolvedStartPlace.lat, resolvedStartPlace.lng],
                        [resolvedEndPlace.lat, resolvedEndPlace.lng],
                    ),
                };
            }
            return null;
        }

        if (!placePairs.length) return null;

        // No context until a distance is actually entered — an empty input
        // must not resolve to a "closest pair" and render the context card.
        if (!routeDistanceKm) return null;

        return placePairs.reduce((best, pair) => {
            const bestDelta = Math.abs(best.baseDistanceKm - routeDistanceKm);
            const currentDelta = Math.abs(
                pair.baseDistanceKm - routeDistanceKm,
            );
            return currentDelta < bestDelta ? pair : best;
        });
    }, [
        mode,
        routeTooFar,
        resolvedStartPlace,
        resolvedEndPlace,
        placePairs,
        routeDistanceKm,
    ]);

    const routeSuggestions = useMemo(() => {
        if (!placePairs.length) return [];
        const sortedByDist = [...placePairs].sort(
            (a, b) => a.baseDistanceKm - b.baseDistanceKm,
        );
        const n = sortedByDist.length;
        const bucketSize = Math.ceil(n / 3);
        const buckets = [
            sortedByDist.slice(0, bucketSize),
            sortedByDist.slice(bucketSize, 2 * bucketSize),
            sortedByDist.slice(2 * bucketSize),
        ];
        return buckets.flatMap((bucket) =>
            bucket
                .map((p) => ({
                    ...p,
                    delta: Math.abs(p.baseDistanceKm - routeDistanceKm),
                }))
                .sort((a, b) => a.delta - b.delta)
                .slice(0, 2),
        );
    }, [placePairs, routeDistanceKm]);

    const [actualRouteCoords, setActualRouteCoords] = useState(null);
    const [actualRouteKm, setActualRouteKm] = useState(null);
    const [isRouteLoading, setIsRouteLoading] = useState(false);
    const abortRef = useRef(null);

    const baseDistanceKm = contextualRoute?.baseDistanceKm ?? 0;
    // Closest-pair matching forces this near 1 wherever places are dense
    // (every Lagos input from 1–100 km formats as 1.0x). It is only useful
    // in the sentence below, when the nearest real pair is actually much
    // shorter than the distance entered.
    const multiplier = baseDistanceKm ? routeDistanceKm / baseDistanceKm : 1;
    const speed = speedByMode[travelMode];

    // Route mode shows the real road distance from OSRM once loaded (the
    // straight-line distance until then); distance mode shows the entered
    // distance. Time is always distance ÷ travel-mode speed — OSRM's own
    // duration is not trusted because its public foot profile returns
    // driving-like times, making walking and driving look identical.
    const displayDistanceKm =
        mode === "route" && actualRouteKm != null
            ? actualRouteKm
            : routeDistanceKm;
    const estimatedMinutes = (displayDistanceKm / speed) * 60;

    const summary = useMemo(() => {
        if (!contextualRoute || !routeDistanceKm) return "";
        const travelWord =
            travelMode === "walking" ? "walking" : "driving or transit";
        const roundedMultiplier = Math.max(1, Math.round(multiplier));
        const timeLabel = formatTime(estimatedMinutes);

        // A pinned anchor outranks the algorithmic pair — it is the framing the
        // user chose. It names routeDistanceKm (the span the frame was built
        // from) so the sentence agrees with itself; the road distance is still
        // reported separately in the metrics card.
        if (primaryAnchorFrame) {
            // The frame replaces the clause that normally carries the travel
            // mode ("is like walking from A to B"), which orphans the estimate —
            // "40 minutes" of what? Name the mode and tie the number to the
            // route on the map: there it is the road distance, which is longer
            // than the straight-line span the frame itself describes.
            const timeClause =
                travelMode === "walking"
                    ? `Walking the route shown takes about ${timeLabel}.`
                    : `Driving the route shown takes about ${timeLabel}.`;
            return `${formatDistance(routeDistanceKm, distanceUnit)} is ${framePhrase(primaryAnchorFrame)}. ${timeClause}`;
        }

        const distanceLabel = formatDistance(displayDistanceKm, distanceUnit);
        return `${distanceLabel} is like ${travelWord} from ${contextualRoute.start} to ${contextualRoute.end}${roundedMultiplier > 1 ? ` ${roundedMultiplier} times` : ""}. It will take you about ${timeLabel}.`;
    }, [
        contextualRoute,
        displayDistanceKm,
        distanceUnit,
        estimatedMinutes,
        multiplier,
        primaryAnchorFrame,
        routeDistanceKm,
        travelMode,
    ]);

    const mapRoute = contextualRoute;

    // Pins whatever route is on screen — the algorithmic pair in distance mode,
    // the chosen pair in route mode — as an anchor the user can name.
    const pinCurrentRoute = useCallback(() => {
        if (!mapRoute) return { ok: false, reason: "no-route" };
        return addAnchor({
            label: `${mapRoute.start} → ${mapRoute.end}`,
            a: {
                name: mapRoute.start,
                lat: mapRoute.startCoords[0],
                lng: mapRoute.startCoords[1],
            },
            b: {
                name: mapRoute.end,
                lat: mapRoute.endCoords[0],
                lng: mapRoute.endCoords[1],
            },
        });
    }, [mapRoute, addAnchor]);

    const osrmProfile = travelMode === "walking" ? "foot" : "driving";

    // Stable key for the route fetch: the pair coordinates + profile. Typing a
    // new distance that keeps the same matched pair must not refetch, and this
    // must not rely on object identity — so key on the coordinates themselves.
    const routeKey = useMemo(() => {
        if (!mapRoute?.startCoords || !mapRoute?.endCoords) return null;
        return `${mapRoute.startCoords.join(",")}|${mapRoute.endCoords.join(",")}`;
    }, [mapRoute?.startCoords, mapRoute?.endCoords]);

    useEffect(() => {
        if (!routeKey || !mapRoute?.startCoords || !mapRoute?.endCoords) {
            if (abortRef.current) {
                abortRef.current.abort();
                abortRef.current = null;
            }
            setIsRouteLoading(false);
            setActualRouteCoords(null);
            setActualRouteKm(null);
            return;
        }

        // Clear the previous pair's geometry before fetching, so the map never
        // draws a stale path under the new markers while loading.
        setActualRouteCoords(null);
        setActualRouteKm(null);

        if (abortRef.current) abortRef.current.abort();
        const controller = new AbortController();
        abortRef.current = controller;

        setIsRouteLoading(true);

        fetchOsrmRoute(osrmProfile, mapRoute.startCoords, mapRoute.endCoords, {
            signal: controller.signal,
        })
            .then((result) => {
                if (abortRef.current !== controller) return;
                if (result) {
                    setActualRouteCoords(result.coords);
                    setActualRouteKm(result.distanceKm);
                } else {
                    setActualRouteCoords(null);
                    setActualRouteKm(null);
                }
            })
            .catch((err) => {
                if (abortRef.current !== controller) return;
                if (err?.name !== "AbortError") {
                    setActualRouteCoords(null);
                    setActualRouteKm(null);
                }
            })
            .finally(() => {
                if (abortRef.current === controller) {
                    abortRef.current = null;
                    setIsRouteLoading(false);
                }
            });

        return () => {
            controller.abort();
            if (abortRef.current === controller) {
                abortRef.current = null;
            }
        };
        // Deps are the stable pair key + profile; `mapRoute` is derived from the
        // same coordinates, so this closure is always current when it runs.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [routeKey, osrmProfile]);

    return {
        mode,
        setMode,
        distanceValue,
        setDistanceValue,
        distanceUnit,
        setDistanceUnit,
        travelMode,
        setTravelMode,
        customStart,
        setCustomStart: updateCustomStart,
        customEnd,
        setCustomEnd: updateCustomEnd,
        selectAnchorRoute,
        startPlaceLoading,
        startPlaceError,
        endPlaceLoading,
        endPlaceError,
        startIsGeocoded,
        endIsGeocoded,
        startOutsideArea,
        endOutsideArea,
        routeTooFar,
        maxRouteKm: MAX_ROUTE_KM,

        userLocation: activeLocation,
        activeLocation,
        hasLocation,
        locationUsable,
        locationRegion,
        locationSource,
        accuracyMeters,
        requestLocation,
        locationLoading: geoLoading,
        locationError: geoError,
        nearbyPlaces,
        placesLoading,
        placesError,
        placesFallback,
        retryPlaces,

        locationName,
        locationSearchLoading,
        locationSearchError,
        clearLocationSearchError,
        cancelLocationSearch,
        handleLocationSearch,

        routeSuggestions,
        routeDistanceKm,
        displayDistanceKm,
        baseDistanceKm,
        estimatedMinutes,
        summary,
        mapRoute,
        actualRouteCoords,
        actualRouteKm,
        isRouteLoading,
        hasStartedContext,
        setHasStartedContext,

        anchors,
        anchorFrames,
        primaryAnchorFrame,
        pinCurrentRoute,
        removeAnchor,
        renameAnchor,
        canAddAnchor,
        maxAnchors,
    };
}
