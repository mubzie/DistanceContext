import { useCallback, useEffect, useMemo, useState } from "react";
import {
    findStaticPlace,
    isSouthWestState,
    isWithinSouthWestBounds,
    nearestStaticPlaces,
} from "../utils/staticPlaces";

let cachedPlacesPromise = null;
let cachedPlaces = null;

export function _resetSouthWestPlacesCacheForTest() {
    cachedPlacesPromise = null;
    cachedPlaces = null;
}

export function loadSouthWestPlaces(
    loader = () => import("../data/southWestPlaces.json"),
) {
    if (cachedPlaces) {
        return Promise.resolve(cachedPlaces);
    }
    if (!cachedPlacesPromise) {
        cachedPlacesPromise = loader()
            .then((m) => {
                cachedPlaces = m.default ?? m;
                return cachedPlaces;
            })
            .catch((err) => {
                cachedPlacesPromise = null;
                throw err;
            });
    }
    return cachedPlacesPromise;
}

/**
 * Hook providing static populated places for the six South-West Nigerian states.
 * The 1.1 MB dataset is imported only once the location is known to be inside
 * the region (or inside the South-West bounding box while the state resolves),
 * never for an outside-region user, and is cached at module level.
 */
export function useSouthWestPlaces(activeLocation, stateCode = null) {
    const [dataset, setDataset] = useState(cachedPlaces);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);

    const shouldLoad = Boolean(
        activeLocation &&
            (stateCode
                ? isSouthWestState(stateCode)
                : isWithinSouthWestBounds(activeLocation.lat, activeLocation.lng)),
    );

    useEffect(() => {
        if (!shouldLoad) {
            setLoading(false);
            setError(null);
            return;
        }

        if (cachedPlaces) {
            setDataset(cachedPlaces);
            setLoading(false);
            setError(null);
            return;
        }

        let cancelled = false;
        setLoading(true);
        setError(null);

        loadSouthWestPlaces()
            .then((data) => {
                if (!cancelled) {
                    setDataset(data);
                    setLoading(false);
                }
            })
            .catch(() => {
                if (!cancelled) {
                    setDataset(null);
                    setLoading(false);
                    setError(new Error("Saved places are unavailable."));
                }
            });

        return () => {
            cancelled = true;
        };
    }, [shouldLoad]);

    const places = useMemo(() => {
        if (!dataset || !activeLocation) return [];
        return nearestStaticPlaces(dataset, activeLocation, {
            stateCode,
            radiusKm: 50,
            limit: 30,
        });
    }, [dataset, activeLocation?.lat, activeLocation?.lng, stateCode]);

    const findPlace = useCallback(
        (query) => findStaticPlace(dataset, query, activeLocation),
        [dataset, activeLocation?.lat, activeLocation?.lng],
    );

    return { places, loading, error, findPlace };
}
