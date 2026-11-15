import { haversineDistanceKm } from "./distance";

export const SOUTH_WEST_STATE_CODES = [
    "NG-LA",
    "NG-OG",
    "NG-OY",
    "NG-OS",
    "NG-ON",
    "NG-EK",
];

const SOUTH_WEST_SET = new Set(SOUTH_WEST_STATE_CODES);

export function isSouthWestState(code) {
    return Boolean(code && SOUTH_WEST_SET.has(code));
}

/**
 * Coarse bounding box for the six South-West states. Used only when the
 * reverse-geocoded state is still unknown, so the 1.1 MB static dataset does
 * not load for users outside the region while their state is resolving.
 */
export function isWithinSouthWestBounds(lat, lng) {
    return (
        Number.isFinite(lat) &&
        Number.isFinite(lng) &&
        lat >= 5 &&
        lat <= 10 &&
        lng >= 2.5 &&
        lng <= 7
    );
}

/**
 * Exact display-name lookup in the full static dataset, preferring the
 * settlement nearest to the active location when a name occurs in more than
 * one state. Used by the manual location search before Nominatim, so local
 * settlement names (e.g. Ogijo) do not resolve to a nearby OSM POI whose
 * address village has a different name (e.g. Itamaga).
 */
export function findStaticPlace(places, query, location = null) {
    if (!Array.isArray(places) || typeof query !== "string") return null;
    const normalized = query.trim().toLowerCase().replace(/\s+/g, " ");
    if (!normalized) return null;

    const matches = places.filter((place) => {
        if (!place || typeof place.name !== "string") return false;
        return (
            place.name.trim().toLowerCase().replace(/\s+/g, " ") === normalized
        );
    });
    if (!matches.length) return null;
    if (matches.length === 1 || !location) return matches[0];

    const lat = Number(location.lat);
    const lng = Number(location.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return matches[0];

    return matches.reduce((best, place) => {
        const distance = haversineDistanceKm(
            [lat, lng],
            [place.lat, place.lng],
        );
        const bestDistance = haversineDistanceKm(
            [lat, lng],
            [best.lat, best.lng],
        );
        return distance < bestDistance ? place : best;
    });
}

/**
 * Filter and sort static places within radius of a given location.
 * When stateCode is provided and belongs to the South-West, restricts to that state;
 * otherwise filters strictly by proximity to the South-West dataset.
 */
export function nearestStaticPlaces(
    places,
    location,
    { stateCode = null, radiusKm = 50, limit = 30 } = {},
) {
    if (!Array.isArray(places) || !location) return [];
    const lat = Number(location.lat);
    const lng = Number(location.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return [];

    if (stateCode && !SOUTH_WEST_SET.has(stateCode)) {
        return [];
    }

    const hasStateFilter = Boolean(stateCode && SOUTH_WEST_SET.has(stateCode));

    const candidates = [];
    for (const place of places) {
        if (
            !place ||
            !Number.isFinite(place.lat) ||
            !Number.isFinite(place.lng)
        ) {
            continue;
        }

        if (hasStateFilter && place.stateCode !== stateCode) {
            continue;
        }

        const distanceKm = haversineDistanceKm(
            [lat, lng],
            [place.lat, place.lng],
        );

        if (distanceKm <= radiusKm) {
            candidates.push({
                ...place,
                distanceKm,
            });
        }
    }

    candidates.sort((a, b) => a.distanceKm - b.distanceKm);

    return candidates.slice(0, limit);
}
