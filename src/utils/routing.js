const OSRM_BASE_URL = "https://router.project-osrm.org/route/v1";
export const OSRM_TIMEOUT_MS = 10000;

function isValidCoordPair(pair) {
    return (
        Array.isArray(pair) &&
        pair.length >= 2 &&
        Number.isFinite(Number(pair[0])) &&
        Number.isFinite(Number(pair[1]))
    );
}

/**
 * Fetch a road route geometry and distance from OSRM.
 *
 * Returns `{ coords, distanceKm }` on success, or `null` when OSRM cannot
 * route, returns non-OK HTTP status, sends invalid JSON, or times out locally.
 * Throws `AbortError` only when cancelled by the caller's external `signal`.
 */
export async function fetchOsrmRoute(
    profile,
    startCoords,
    endCoords,
    { signal, timeoutMs = OSRM_TIMEOUT_MS } = {},
) {
    if (!isValidCoordPair(startCoords) || !isValidCoordPair(endCoords)) {
        return null;
    }

    if (signal?.aborted) {
        const abortErr = new Error("Aborted");
        abortErr.name = "AbortError";
        throw abortErr;
    }

    const startLat = Number(startCoords[0]);
    const startLng = Number(startCoords[1]);
    const endLat = Number(endCoords[0]);
    const endLng = Number(endCoords[1]);

    const controller = new AbortController();
    let timedOut = false;
    const timeoutId =
        timeoutMs > 0
            ? setTimeout(() => {
                  timedOut = true;
                  controller.abort();
              }, timeoutMs)
            : null;

    const onCallerAbort = () => controller.abort();
    signal?.addEventListener("abort", onCallerAbort, { once: true });

    try {
        const url = `${OSRM_BASE_URL}/${profile}/${startLng},${startLat}%3B${endLng},${endLat}?overview=full&geometries=geojson&alternatives=false`;
        const res = await fetch(url, { signal: controller.signal });
        if (!res.ok) return null;

        let data;
        try {
            data = await res.json();
        } catch {
            return null;
        }

        if (data?.code !== "Ok" || !Array.isArray(data.routes) || !data.routes.length) {
            return null;
        }

        const route = data.routes[0];
        const coords = route?.geometry?.coordinates;
        const distance = Number(route?.distance);
        if (!Array.isArray(coords) || coords.length < 2 || !Number.isFinite(distance)) {
            return null;
        }

        return {
            coords,
            distanceKm: distance / 1000,
        };
    } catch (err) {
        if (signal?.aborted) throw err;
        if (timedOut || err?.name === "AbortError") return null;
        return null;
    } finally {
        if (timeoutId != null) clearTimeout(timeoutId);
        signal?.removeEventListener("abort", onCallerAbort);
    }
}
