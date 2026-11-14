import { haversineDistanceKm } from "./distance";

// Map play is measured the same way as landmark spans: straight-line
// kilometres along a polyline. Pieces are never stretched to fill a longer
// driving route, and a piece that would run past the end is left off.

function asLngLat(coord) {
    const lng = Number(coord?.[0]);
    const lat = Number(coord?.[1]);
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) return null;
    return [lng, lat];
}

function segmentKm(a, b) {
    return haversineDistanceKm([a[1], a[0]], [b[1], b[0]]);
}

export function polylineLengthKm(coords) {
    if (!Array.isArray(coords) || coords.length < 2) return 0;
    let total = 0;
    let prev = asLngLat(coords[0]);
    if (!prev) return 0;
    for (let i = 1; i < coords.length; i += 1) {
        const next = asLngLat(coords[i]);
        if (!next) continue;
        total += segmentKm(prev, next);
        prev = next;
    }
    return total;
}

function cumulativeKm(coords) {
    const points = [];
    const cum = [];
    let prev = null;
    let total = 0;
    for (const coord of coords ?? []) {
        const point = asLngLat(coord);
        if (!point) continue;
        if (prev) total += segmentKm(prev, point);
        points.push(point);
        cum.push(total);
        prev = point;
    }
    return { points, cum };
}

function pointAt(points, cum, distanceKm) {
    if (!points.length) return null;
    if (distanceKm <= 0) return points[0];
    const total = cum[cum.length - 1];
    if (distanceKm >= total) return points[points.length - 1];

    let index = 1;
    while (index < cum.length && cum[index] < distanceKm) index += 1;
    const span = cum[index] - cum[index - 1];
    const t = span === 0 ? 0 : (distanceKm - cum[index - 1]) / span;
    const [lng1, lat1] = points[index - 1];
    const [lng2, lat2] = points[index];
    return [lng1 + (lng2 - lng1) * t, lat1 + (lat2 - lat1) * t];
}

// Inclusive slice of a GeoJSON line from startKm to endKm. Returns [] when
// the slice is shorter than about 50 m, which is too small to draw.
export function slicePolyline(coords, startKm, endKm) {
    const { points, cum } = cumulativeKm(coords);
    if (points.length < 2) return [];
    const total = cum[cum.length - 1];
    const start = Math.max(0, startKm);
    const end = Math.min(total, endKm);
    if (end - start < 0.05) return [];

    const sliced = [pointAt(points, cum, start)];
    for (let i = 1; i < points.length - 1; i += 1) {
        if (cum[i] > start && cum[i] < end) sliced.push(points[i]);
    }
    sliced.push(pointAt(points, cum, end));
    return sliced;
}

export function pointAtDistance(coords, distanceKm) {
    const { points, cum } = cumulativeKm(coords);
    if (!points.length) return null;
    return pointAt(points, cum, distanceKm);
}

// Length of each straight copy laid along the route. `times` of 1.3 is one
// full span plus a 0.3 span. Fractions and "same" are a single piece.
export function pieceLengthsKm(frame) {
    const span = Number(frame?.spanKm);
    if (!Number.isFinite(span) || span <= 0) return [];

    if (frame.kind === "fraction") {
        const percent = Number(frame.percent);
        if (!Number.isFinite(percent) || percent <= 0) return [];
        return [(span * percent) / 100];
    }
    if (frame.kind === "same") return [span];
    if (frame.kind !== "times") return [];

    const times = Number(frame.times);
    if (!Number.isFinite(times) || times <= 0) return [];
    const full = Math.floor(times);
    const fraction = Math.round((times - full) * 10) / 10;
    const lengths = Array.from({ length: full }, () => span);
    if (fraction >= 0.1) {
        lengths.push(Math.round(span * fraction * 1000) / 1000);
    }
    return lengths;
}

export function tileLandmark(frame, routeCoords) {
    const lengths = pieceLengthsKm(frame);
    const label = frame?.anchor?.label;
    if (!lengths.length || !label) return [];

    const total = polylineLengthKm(routeCoords);
    if (total <= 0) return [];

    const pieces = [];
    let cursor = 0;
    for (const lengthKm of lengths) {
        if (cursor + lengthKm > total + 1e-6) break;
        const coordinates = slicePolyline(routeCoords, cursor, cursor + lengthKm);
        if (coordinates.length >= 2) {
            pieces.push({ coordinates, lengthKm, label });
        }
        cursor += lengthKm;
    }
    return pieces;
}

export function placeNearestRadius(places, origin, radiusKm) {
    const lat = Number(origin?.lat);
    const lng = Number(origin?.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    if (!Number.isFinite(radiusKm) || radiusKm <= 0) return null;

    let best = null;
    for (const place of places ?? []) {
        const placeLat = Number(place?.lat);
        const placeLng = Number(place?.lng);
        if (!place?.name) continue;
        if (!Number.isFinite(placeLat) || !Number.isFinite(placeLng)) continue;
        const distanceKm = haversineDistanceKm([lat, lng], [placeLat, placeLng]);
        const deltaKm = Math.abs(distanceKm - radiusKm);
        if (!best || deltaKm < best.deltaKm) {
            best = { place, distanceKm, deltaKm };
        }
    }
    return best;
}

// A long trip still finishes in a few seconds. Real 30 km/h would take minutes.
export function travelDurationMs(lengthKm) {
    if (!Number.isFinite(lengthKm) || lengthKm <= 0) return 0;
    return Math.min(8000, Math.max(3000, lengthKm * 400));
}

export function frameLegend(frame) {
    const label = frame?.anchor?.label;
    if (!label) return "";
    if (frame.kind === "times") return `${frame.ladder} ${label}`;
    if (frame.kind === "fraction") return `${frame.percent}% of ${label}`;
    if (frame.kind === "same") return `the length of ${label}`;
    return "";
}
