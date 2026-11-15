/**
 * Derive the nearby-places UI status.
 *
 * Saved places (static South-West dataset or curated Lagos set) must win over a
 * pending live request: otherwise the form keeps showing its loading skeleton
 * until the 15s live timeout, even though a usable local list already exists.
 */
export function getPlacesStatus({
    hasLocation,
    remotePlaces = [],
    remotePlacesLoading = false,
    remotePlacesError = null,
    staticPlaces = [],
    staticPlacesLoading = false,
    useLagosCurated = false,
} = {}) {
    const hasStaticFallback =
        (Array.isArray(staticPlaces) && staticPlaces.length > 0) ||
        Boolean(useLagosCurated);
    const hasRemotePlaces =
        Array.isArray(remotePlaces) && remotePlaces.length > 0;
    const hasPlaces = hasStaticFallback || hasRemotePlaces;

    const placesLoading =
        Boolean(hasLocation) &&
        !hasPlaces &&
        Boolean(remotePlacesLoading || staticPlacesLoading);

    const placesFallback =
        Boolean(hasLocation) &&
        hasStaticFallback &&
        Boolean(remotePlacesError);

    const placesError =
        Boolean(hasLocation) && !placesFallback ? remotePlacesError : null;

    return { placesLoading, placesFallback, placesError };
}
