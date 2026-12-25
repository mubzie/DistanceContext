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
export const MANUAL_LOCATION_KEY = "dc_manual_location";

export function shouldUseLagosFallback({ state, stateCode, distanceKm } = {}) {
    const inLagos = stateCode === "NG-LA" || state === "Lagos State";
    return (
        inLagos &&
        Number.isFinite(distanceKm) &&
        distanceKm <= LAGOS_FALLBACK_RADIUS_KM
    );
}

export function sanitizeManualLocation(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const lat = Number(raw.lat);
    const lng = Number(raw.lng);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90) return null;
    if (!Number.isFinite(lng) || lng < -180 || lng > 180) return null;
    const name = typeof raw.name === "string" ? raw.name.trim() : "";
    if (!name) return null;
    return {
        lat,
        lng,
        name,
        state: typeof raw.state === "string" && raw.state.trim() ? raw.state.trim() : null,
        stateCode:
            typeof raw.stateCode === "string" && raw.stateCode.trim()
                ? raw.stateCode.trim()
                : null,
    };
}

export function loadManualLocation(storage = typeof localStorage !== "undefined" ? localStorage : null) {
    if (!storage) return null;
    try {
        const raw = storage.getItem(MANUAL_LOCATION_KEY);
        if (!raw) return null;
        return sanitizeManualLocation(JSON.parse(raw));
    } catch {
        return null;
    }
}

export function saveManualLocation(
    place,
    storage = typeof localStorage !== "undefined" ? localStorage : null,
) {
    if (!storage) return false;
    const clean = sanitizeManualLocation(place);
    if (!clean) return false;
    try {
        storage.setItem(MANUAL_LOCATION_KEY, JSON.stringify(clean));
        return true;
    } catch {
        return false;
    }
}

export function clearManualLocation(
    storage = typeof localStorage !== "undefined" ? localStorage : null,
) {
    if (!storage) return;
    try {
        storage.removeItem(MANUAL_LOCATION_KEY);
    } catch {
        // Ignore storage errors.
    }
}
