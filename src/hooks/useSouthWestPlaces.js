import { useEffect, useMemo, useState } from "react";
import { nearestStaticPlaces } from "../utils/staticPlaces";

let cachedPlacesPromise = null;
let cachedPlaces = null;

function loadPlaces() {
    if (cachedPlaces) {
        return Promise.resolve(cachedPlaces);
    }
    if (!cachedPlacesPromise) {
        cachedPlacesPromise = import("../data/southWestPlaces.json").then(
            (m) => {
                cachedPlaces = m.default ?? m;
                return cachedPlaces;
            },
        );
    }
    return cachedPlacesPromise;
}

/**
 * Hook providing static populated places for the six South-West Nigerian states.
 * Dynamically imports southWestPlaces.json once into module cache, then computes
 * nearest places within 50 km (up to 30) for the active location.
 */
export function useSouthWestPlaces(activeLocation, stateCode = null) {
    const [dataset, setDataset] = useState(cachedPlaces);
    const [loading, setLoading] = useState(!cachedPlaces);

    useEffect(() => {
        if (cachedPlaces) {
            setDataset(cachedPlaces);
            setLoading(false);
            return;
        }

        let cancelled = false;
        loadPlaces().then((data) => {
            if (!cancelled) {
                setDataset(data);
                setLoading(false);
            }
        });

        return () => {
            cancelled = true;
        };
    }, []);

    const places = useMemo(() => {
        if (!dataset || !activeLocation) return [];
        return nearestStaticPlaces(dataset, activeLocation, {
            stateCode,
            radiusKm: 50,
            limit: 30,
        });
    }, [dataset, activeLocation?.lat, activeLocation?.lng, stateCode]);

    return {
        places,
        loading,
    };
}
