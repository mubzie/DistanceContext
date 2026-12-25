import { useCallback, useEffect, useRef, useState } from "react";
import {
    GOOD_ACCURACY_M,
    isUsableLocation,
    LOCATION_REFRESH_AFTER_MS,
    LOCATION_SETTLE_MS,
} from "../utils/location";

const HIGH_ACCURACY_TIMEOUT_MS = 10000;
// PositionError code for a timed-out fix (PositionError.TIMEOUT === 3).
const POSITION_TIMEOUT_CODE = 3;

function locationErrorMessage(error) {
    switch (error?.code) {
        case 1:
            return "Location permission was denied. Allow access or set your location manually.";
        case 2:
            return "Your location could not be determined. Try again or set it manually.";
        case POSITION_TIMEOUT_CODE:
            return "Location request timed out. Try again or set it manually.";
        default:
            return "Location is unavailable. Try again or set it manually.";
    }
}

// Geolocation with a best-fix watch window and manual refresh path. High accuracy
// watchPosition is started and settles within LOCATION_SETTLE_MS (or early if accuracy
// <= GOOD_ACCURACY_M). The first fix is kept immediately so the UI is responsive, and
// any subsequent fix with better accuracy replaces it. Stale GPS fixes (>5 min) are
// refreshed automatically when the tab becomes visible again.
export function useGeolocation({
    autoStart = true,
    initialLocation = null,
    onUsableGpsFix = null,
} = {}) {
    const [status, setStatus] = useState(
        initialLocation ? "ready" : autoStart ? "locating" : "idle",
    );
    const [location, setLocation] = useState(initialLocation);
    const [error, setError] = useState(null);
    const [refining, setRefining] = useState(false);

    const watchRef = useRef(null);
    const settleTimerRef = useRef(null);
    const lastFixAtRef = useRef(null);

    const locationRef = useRef(null);
    locationRef.current = location;
    const onUsableGpsFixRef = useRef(onUsableGpsFix);
    onUsableGpsFixRef.current = onUsableGpsFix;

    const clearWatch = useCallback(() => {
        if (watchRef.current != null) {
            if (
                typeof navigator !== "undefined" &&
                "geolocation" in navigator &&
                typeof navigator.geolocation.clearWatch === "function"
            ) {
                navigator.geolocation.clearWatch(watchRef.current);
            }
            watchRef.current = null;
        }
        if (settleTimerRef.current != null) {
            clearTimeout(settleTimerRef.current);
            settleTimerRef.current = null;
        }
    }, []);

    const stopWatch = useCallback(() => {
        clearWatch();
        setRefining(false);
    }, [clearWatch]);

    const requestLocation = useCallback(() => {
        stopWatch();

        const isLocalHost =
            typeof window !== "undefined" &&
            ["localhost", "127.0.0.1", "[::1]", "::1"].includes(
                window.location.hostname,
            );
        if (
            typeof window !== "undefined" &&
            !window.isSecureContext &&
            !isLocalHost
        ) {
            setError(
                "Location access requires HTTPS or localhost. Set your location manually.",
            );
            setStatus("error");
            return;
        }

        if (!("geolocation" in navigator)) {
            setError(
                "Location is not supported by this browser. Set it manually.",
            );
            setStatus("error");
            return;
        }

        setStatus("locating");
        setError(null);
        setRefining(true);

        let gotAnyFix = false;
        let bestAccuracy = Infinity;

        const onPosition = (position) => {
            const accuracy = position.coords.accuracy ?? null;
            // Unknown accuracy is not "best": rank it as unknown so a later
            // numeric fix can replace it, while isUsableLocation still accepts
            // the fix.
            const accuracyValue =
                accuracy != null ? accuracy : Number.POSITIVE_INFINITY;

            if (!gotAnyFix || accuracyValue < bestAccuracy) {
                gotAnyFix = true;
                bestAccuracy = accuracyValue;
                lastFixAtRef.current = Date.now();
                const nextFix = {
                    lat: position.coords.latitude,
                    lng: position.coords.longitude,
                    accuracyMeters: accuracy,
                    source: "gps",
                };
                setLocation(nextFix);
                if (isUsableLocation(nextFix)) {
                    onUsableGpsFixRef.current?.(nextFix);
                }
                setError(null);
                setStatus("ready");
            }

            if (accuracy != null && accuracy <= GOOD_ACCURACY_M) {
                stopWatch();
            }
        };

        const onError = (err) => {
            if (gotAnyFix) return;
            stopWatch();
            setError(locationErrorMessage(err));
            // A failed refresh must not hide a location we already have.
            setStatus(locationRef.current ? "ready" : "error");
        };

        settleTimerRef.current = setTimeout(() => {
            stopWatch();
            if (!gotAnyFix) {
                setError(locationErrorMessage({ code: POSITION_TIMEOUT_CODE }));
                setStatus(locationRef.current ? "ready" : "error");
            }
        }, LOCATION_SETTLE_MS);

        if (typeof navigator.geolocation.watchPosition === "function") {
            try {
                watchRef.current = navigator.geolocation.watchPosition(
                    onPosition,
                    onError,
                    {
                        enableHighAccuracy: true,
                        timeout: HIGH_ACCURACY_TIMEOUT_MS,
                        maximumAge: 0,
                    },
                );
            } catch {
                navigator.geolocation.getCurrentPosition(onPosition, onError, {
                    enableHighAccuracy: true,
                    timeout: HIGH_ACCURACY_TIMEOUT_MS,
                    maximumAge: 0,
                });
            }
        } else {
            navigator.geolocation.getCurrentPosition(onPosition, onError, {
                enableHighAccuracy: true,
                timeout: HIGH_ACCURACY_TIMEOUT_MS,
                maximumAge: 0,
            });
        }
    }, [stopWatch]);

    useEffect(() => {
        if (!autoStart || initialLocation) {
            return () => {
                clearWatch();
            };
        }
        requestLocation();
        return () => {
            clearWatch();
        };
        // initialLocation is read once on mount; changing location later must
        // not re-trigger auto-geolocation.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [autoStart, requestLocation, clearWatch]);

    // Refresh stale GPS location when returning to the tab
    useEffect(() => {
        const handleVisibilityChange = () => {
            if (
                typeof document === "undefined" ||
                document.visibilityState !== "visible"
            ) {
                return;
            }
            if (
                location?.source === "gps" &&
                status === "ready" &&
                lastFixAtRef.current != null &&
                Date.now() - lastFixAtRef.current > LOCATION_REFRESH_AFTER_MS
            ) {
                requestLocation();
            }
        };

        if (typeof document !== "undefined") {
            document.addEventListener("visibilitychange", handleVisibilityChange);
            return () => {
                document.removeEventListener(
                    "visibilitychange",
                    handleVisibilityChange,
                );
            };
        }
    }, [location?.source, status, requestLocation]);

    const setManualLocation = useCallback(
        (lat, lng) => {
            stopWatch();
            lastFixAtRef.current = Date.now();
            setLocation({ lat, lng, accuracyMeters: null, source: "manual" });
            setStatus("ready");
            setError(null);
        },
        [stopWatch],
    );

    return {
        location,
        loading: status === "locating",
        refining,
        error,
        status,
        source: location?.source ?? null,
        accuracyMeters: location?.accuracyMeters ?? null,
        requestLocation,
        setManualLocation,
    };
}
