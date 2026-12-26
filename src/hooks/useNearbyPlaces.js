import { useState, useEffect, useRef } from "react";
import { haversineDistanceKm } from "../utils/distance";

const CACHE_TTL = 12 * 60 * 60 * 1000;
const CACHE_MAX_DISTANCE_KM = 5;
const MAX_CACHE_ENTRIES = 5;
const TOP_PLACES = 30;
const MIN_USABLE_PLACES = 2;
const TOTAL_SEARCH_TIMEOUT_MS = 15000;
const EMPTY_PLACES = [];

export function coordKey(lat, lng) {
    return `${Number(lat).toFixed(4)},${Number(lng).toFixed(4)}`;
}

export function resolveActivePlaces(placesState, activeKey) {
    if (!activeKey || !placesState || placesState.key !== activeKey) {
        return EMPTY_PLACES;
    }
    return placesState.items;
}

// Context search is adaptive: start tight around the user (10 km),
// widen to 25 km only if fewer than 2 places are found.
const RADIUS_STAGES = [10000, 25000];

export async function collectStagedPlaces(
    stages,
    fetcher,
    isEnough = () => false,
) {
    const collected = [];
    let anySuccess = false;
    let lastError = null;

    for (const radius of stages) {
        try {
            const data = await fetcher(radius);
            anySuccess = true;
            if (Array.isArray(data?.elements)) {
                collected.push(...data.elements);
            }
            if (isEnough(collected)) {
                break;
            }
        } catch (err) {
            if (err?.name === "AbortError" || err?.status === 429) throw err;
            lastError = err;
        }
    }

    if (!anySuccess && lastError) {
        throw lastError;
    }

    return collected;
}

async function fetchPlaces(lat, lng, radius, signal) {
    const roundedLat = Number(lat).toFixed(3);
    const roundedLng = Number(lng).toFixed(3);
    const res = await fetch(
        `/api/places?lat=${roundedLat}&lng=${roundedLng}&radius=${radius}`,
        {
            headers: { Accept: "application/json" },
            signal,
        },
    );
    if (res.status === 429) {
        const err = new Error("Nearby places are busy.");
        err.status = 429;
        throw err;
    }
    if (!res.ok) {
        const err = new Error(`Places API HTTP ${res.status}`);
        err.status = res.status;
        throw err;
    }
    const data = await res.json();
    if (!data || !Array.isArray(data.elements)) {
        throw new Error("Invalid places response");
    }
    return data;
}

const PLACE_WEIGHT = {
    city: 5,
    town: 4,
    suburb: 3,
    village: 2,
    neighbourhood: 1,
};

// Named, well-known features complement settlements — many regions don't tag
// neighbourhoods at all, and a market, station, or hospital is just as good
// as local distance context as a suburb is.
const FEATURE_WEIGHT = {
    university: 4,
    college: 3,
    hospital: 4,
    marketplace: 3,
    townhall: 3,
    stadium: 3,
    library: 2,
    police: 2,
    station: 4,
    museum: 3,
    attraction: 3,
    zoo: 3,
    gallery: 2,
    viewpoint: 2,
    supermarket: 2,
    mall: 2,
    department_store: 2,
};

function elementWeight(el) {
    const placeType = el.tags?.place;
    if (placeType && PLACE_WEIGHT[placeType] != null) {
        return PLACE_WEIGHT[placeType];
    }
    const amenity = el.tags?.amenity;
    if (amenity && FEATURE_WEIGHT[amenity] != null) {
        return FEATURE_WEIGHT[amenity];
    }
    if (el.tags?.railway === "station") {
        return FEATURE_WEIGHT.station;
    }
    const tourism = el.tags?.tourism;
    if (tourism && FEATURE_WEIGHT[tourism] != null) {
        return FEATURE_WEIGHT[tourism];
    }
    const shop = el.tags?.shop;
    if (shop && FEATURE_WEIGHT[shop] != null) {
        return FEATURE_WEIGHT[shop];
    }
    return 1;
}

// Dedup by name and by coordinates (~110 m clusters), keep the highest-scoring
// name of each cluster, rank by importance − distance so local wins.
// Handles both nodes (el.lat, el.lon) and ways/relations (el.center.lat, el.center.lon).
export function normalizeElements(elements, lat, lng) {
    const seen = new Set();
    const byCoord = new Map();
    for (const el of elements) {
        const name = el.tags?.name;
        if (!name || seen.has(name)) continue;
        const elLat = el.center?.lat ?? el.lat;
        const elLon = el.center?.lon ?? el.lon;
        if (
            elLat == null ||
            elLon == null ||
            !Number.isFinite(elLat) ||
            !Number.isFinite(elLon)
        ) {
            continue;
        }

        seen.add(name);
        const distanceKm = haversineDistanceKm([elLat, elLon], [lat, lng]);
        const score = elementWeight(el) * 100 - distanceKm;
        const coordKey = `${elLat.toFixed(3)},${elLon.toFixed(3)}`;
        const existing = byCoord.get(coordKey);
        if (existing && existing.score >= score) continue;
        byCoord.set(coordKey, {
            name,
            lat: elLat,
            lng: elLon,
            placeType: el.tags?.place,
            distanceKm,
            score,
        });
    }
    return [...byCoord.values()].sort((a, b) => b.score - a.score);
}

function cacheKey(lat, lng) {
    return `nearby_places_v7_${lat.toFixed(2)}_${lng.toFixed(2)}`;
}

// Older cache versions may hold empty or region-wrong place arrays
// written by earlier fallback bugs. Purge legacy keys and expired entries, and
// keep only a bounded number of valid grid cells so concurrent tabs or nearby
// movements do not wipe each other's fresh cache.
function purgeStaleCache(currentKey, now = Date.now()) {
    try {
        const toRemove = [];
        const validEntries = [];
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (!key || !key.startsWith("nearby_places_v") || key === currentKey) {
                continue;
            }
            if (!key.startsWith("nearby_places_v7_")) {
                toRemove.push(key);
                continue;
            }
            try {
                const parsed = JSON.parse(localStorage.getItem(key) || "");
                if (!parsed || !Number.isFinite(parsed.ts) || now - parsed.ts > CACHE_TTL) {
                    toRemove.push(key);
                } else {
                    validEntries.push({ key, ts: parsed.ts });
                }
            } catch {
                toRemove.push(key);
            }
        }
        for (const key of toRemove) localStorage.removeItem(key);

        if (validEntries.length >= MAX_CACHE_ENTRIES) {
            validEntries.sort((a, b) => b.ts - a.ts);
            for (const entry of validEntries.slice(MAX_CACHE_ENTRIES - 1)) {
                localStorage.removeItem(entry.key);
            }
        }
    } catch {
        // Storage disabled or restricted.
    }
}

// Cache entries remember where they were fetched; they're only reused when the
// user is still within CACHE_MAX_DISTANCE_KM of that spot.
function loadCache(lat, lng) {
    try {
        const raw = localStorage.getItem(cacheKey(lat, lng));
        if (!raw) return null;
        const { data, ts, lat: cachedLat, lng: cachedLng } = JSON.parse(raw);
        if (Date.now() - ts > CACHE_TTL) {
            localStorage.removeItem(cacheKey(lat, lng));
            return null;
        }
        if (cachedLat == null || cachedLng == null) return null;
        if (
            haversineDistanceKm([cachedLat, cachedLng], [lat, lng]) >
            CACHE_MAX_DISTANCE_KM
        ) {
            return null;
        }
        return data;
    } catch {
        return null;
    }
}

function writeCache(lat, lng, data) {
    try {
        localStorage.setItem(
            cacheKey(lat, lng),
            JSON.stringify({ data, ts: Date.now(), lat, lng }),
        );
    } catch {
        /* localStorage full */
    }
}

export function useNearbyPlaces(location) {
    const [placesState, setPlacesState] = useState({
        key: null,
        items: EMPTY_PLACES,
    });
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);
    const [retryCount, setRetryCount] = useState(0);
    const abortRef = useRef(null);

    const activeKey = location ? coordKey(location.lat, location.lng) : null;

    useEffect(() => {
        // No confirmed location yet (GPS pending/denied, no manual choice):
        // no nearby search, no context, no errors — the UI shows its own
        // location-required state.
        if (!location || !activeKey) {
            abortRef.current?.abort();
            abortRef.current = null;
            setPlacesState({ key: null, items: EMPTY_PLACES });
            setLoading(false);
            setError(null);
            return;
        }

        const { lat, lng } = location;

        if (abortRef.current) abortRef.current.abort();

        const key = cacheKey(lat, lng);
        purgeStaleCache(key);

        const cached = loadCache(lat, lng);
        if (cached) {
            setPlacesState({ key: activeKey, items: cached });
            setLoading(false);
            setError(null);
            return;
        }

        const controller = new AbortController();
        abortRef.current = controller;
        let timedOut = false;
        const timeoutId = setTimeout(() => {
            timedOut = true;
            controller.abort();
        }, TOTAL_SEARCH_TIMEOUT_MS);

        setPlacesState({ key: activeKey, items: EMPTY_PLACES });
        setLoading(true);
        setError(null);

        (async () => {
            const collected = await collectStagedPlaces(
                RADIUS_STAGES,
                (radius) => fetchPlaces(lat, lng, radius, controller.signal),
                (elements) =>
                    normalizeElements(elements, lat, lng).length >=
                    MIN_USABLE_PLACES,
            );

            if (abortRef.current !== controller) return;

            const unique = normalizeElements(collected, lat, lng);
            if (unique.length >= MIN_USABLE_PLACES) {
                const top = unique.slice(0, TOP_PLACES);
                setPlacesState({ key: activeKey, items: top });
                if (top.length > 0) writeCache(lat, lng, top);
                setError(null);
                setLoading(false);
            } else {
                setPlacesState({ key: activeKey, items: EMPTY_PLACES });
                setLoading(false);
                setError(
                    "No nearby places found.",
                );
            }
        })().catch((err) => {
            if (abortRef.current !== controller) return;
            if (err.name === "AbortError" && !timedOut) return;
            setPlacesState({ key: activeKey, items: EMPTY_PLACES });
            setError(
                timedOut
                    ? "Nearby search timed out."
                    : (err?.status === 429 || /429/.test(err.message || ""))
                      ? "Nearby places are busy."
                      : "Nearby places are unavailable.",
            );
            setLoading(false);
        })
            .finally(() => {
                if (abortRef.current === controller) {
                    clearTimeout(timeoutId);
                    setLoading(false);
                }
            });

        return () => {
            clearTimeout(timeoutId);
            if (abortRef.current === controller) {
                abortRef.current = null;
            }
            controller.abort();
        };
    }, [location?.lat, location?.lng, activeKey, retryCount]);

    const places = resolveActivePlaces(placesState, activeKey);

    return { places, loading, error, retry: () => setRetryCount((c) => c + 1) };
}
