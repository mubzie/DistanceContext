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

const PLACE_TYPE_RANK = {
    city: 4,
    town: 3,
    neighbourhood: 2,
    village: 1,
};

// Local exact-match override radius. Keeps a user near a same-tier settlement
// (e.g. Ijoko near Sagamu) or a neighbourhood (e.g. Ejigbo in Lagos) on the
// nearby place without letting a distant village hijack a major city name
// (e.g. Ogun's Ibadan village when searching "Ibadan" from Lagos).
const LOCAL_EXACT_MATCH_KM = 25;

// Common local spelling aliases missing as primary GeoNames labels.
const PLACE_QUERY_ALIASES = new Map([["sagamu", "shagamu"]]);

function normalizePlaceName(value) {
    return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function compareProminence(a, b) {
    const typeDiff =
        (PLACE_TYPE_RANK[b.placeType] || 0) -
        (PLACE_TYPE_RANK[a.placeType] || 0);
    if (typeDiff !== 0) return typeDiff;
    return (Number(b.population) || 0) - (Number(a.population) || 0);
}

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
 * Exact display-name lookup in the full static dataset. Ranks same-name
 * matches by place type and population so major cities (e.g. Ibadan, Oyo, Iwo)
 * are never shadowed by unrelated villages with the same name. When an active
 * location is provided, a genuinely nearby match (<= 25 km) wins over a
 * same-tier settlement (e.g. Ijoko near Sagamu) or when it is a neighbourhood
 * (e.g. Ejigbo in Lagos).
 */
export function findStaticPlace(places, query, location = null) {
    if (!Array.isArray(places) || typeof query !== "string") return null;
    const rawNormalized = normalizePlaceName(query);
    if (!rawNormalized) return null;

    const alias = PLACE_QUERY_ALIASES.get(rawNormalized);
    const matches = places.filter((place) => {
        if (!place || typeof place.name !== "string") return false;
        const name = normalizePlaceName(place.name);
        return name === rawNormalized || (alias ? name === alias : false);
    });
    if (!matches.length) return null;
    if (matches.length === 1) return matches[0];

    const lat = location != null ? Number(location.lat) : NaN;
    const lng = location != null ? Number(location.lng) : NaN;
    const hasCoords = Number.isFinite(lat) && Number.isFinite(lng);

    const byProminence = [...matches].sort((a, b) => {
        const prom = compareProminence(a, b);
        if (prom !== 0) return prom;
        if (!hasCoords) return 0;
        return (
            haversineDistanceKm([lat, lng], [a.lat, a.lng]) -
            haversineDistanceKm([lat, lng], [b.lat, b.lng])
        );
    });
    const bestProminent = byProminence[0];
    if (!hasCoords) return bestProminent;

    let nearest = matches[0];
    let nearestDistance = haversineDistanceKm(
        [lat, lng],
        [nearest.lat, nearest.lng],
    );
    for (let i = 1; i < matches.length; i++) {
        const candidate = matches[i];
        const dist = haversineDistanceKm(
            [lat, lng],
            [candidate.lat, candidate.lng],
        );
        if (dist < nearestDistance) {
            nearest = candidate;
            nearestDistance = dist;
        }
    }

    const nearestRank = PLACE_TYPE_RANK[nearest.placeType] || 0;
    const prominentRank = PLACE_TYPE_RANK[bestProminent.placeType] || 0;
    if (
        nearestDistance <= LOCAL_EXACT_MATCH_KM &&
        (nearestRank >= prominentRank || nearest.placeType === "neighbourhood")
    ) {
        return nearest;
    }

    return bestProminent;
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
