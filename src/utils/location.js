export const MAX_USABLE_ACCURACY_M = 2000;
export const WARN_ACCURACY_M = 500;
export const GOOD_ACCURACY_M = 200;
export const LOCATION_SETTLE_MS = 10000;
export const LOCATION_REFRESH_AFTER_MS = 5 * 60 * 1000;

export function isUsableLocation(location) {
    if (!location) return false;
    if (location.source === "manual") return true;
    if (location.accuracyMeters == null) return true; // browser omitted accuracy
    return location.accuracyMeters <= MAX_USABLE_ACCURACY_M;
}

export function formatAccuracy(meters) {
    if (meters == null) return "";
    if (meters >= 1000) {
        const km = meters / 1000;
        return `±${Number.isInteger(km) ? km : km.toFixed(1)} km`;
    }
    return `±${Math.round(meters)} m`;
}

export function pickLocationLabel({ address, displayName } = {}) {
    const a = address ?? {};
    return (
        a.neighbourhood ||
        a.suburb ||
        a.village ||
        a.hamlet ||
        a.city_district ||
        a.town ||
        a.city ||
        a.county ||
        displayName?.split(",")[0]?.trim() ||
        ""
    );
}

export function regionFromAddress(address) {
    const a = address ?? {};
    return {
        state: a.state ?? null,
        stateCode: a["ISO3166-2-lvl4"] ?? null,
    };
}

export const LAGOS_FALLBACK_RADIUS_KM = 50;

export function shouldUseLagosFallback({ state, stateCode, distanceKm } = {}) {
    const inLagos = stateCode === "NG-LA" || state === "Lagos State";
    return (
        inLagos &&
        Number.isFinite(distanceKm) &&
        distanceKm <= LAGOS_FALLBACK_RADIUS_KM
    );
}
