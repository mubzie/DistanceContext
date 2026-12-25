"use client";

import { useEffect, useMemo, useState } from "react";
import {
    MapPinned,
    Route,
    Loader2,
    MapPin,
    Search,
    X,
    RefreshCw,
    CircleAlert,
} from "lucide-react";
import { formatDistance } from "../utils/format";
import { mergePlaceLists } from "../utils/placeMatch";
import { Card, CardContent } from "./ui/card";
import { ContextSentence } from "./ContextSummary";
import { RouteSuggestions } from "./RouteSuggestions";
import { Tabs, TabsList, TabsTrigger } from "./ui/tabs";
import {
    Select,
    SelectTrigger,
    SelectValue,
    SelectContent,
    SelectItem,
} from "./ui/select";
import { Input } from "./ui/input";
import { Skeleton } from "./ui/skeleton";
import {
    Combobox,
    ComboboxInput,
    ComboboxContent,
    ComboboxList,
    ComboboxCollection,
    ComboboxEmpty,
    ComboboxItem,
} from "./ui/combobox";
import { AnchorLadder } from "./AnchorLadder";
import { LocationNoticeCard } from "./LocationNoticeCard";
import {
    compactGhostActionClasses,
    compactSolidActionClasses,
    iconActionClasses,
    textActionClasses,
} from "../lib/actionStyles";
import { formatAccuracy, WARN_ACCURACY_M } from "../utils/location";

const MIN_PLACES = 2;

const TRAVEL_MODE_LABELS = {
    walking: "Walking",
    driving: "Driving / Transit",
};

export function DistanceInput({
    mode,
    setMode,
    distanceValue,
    setDistanceValue,
    distanceUnit,
    setDistanceUnit,
    travelMode,
    setTravelMode,
    customStart,
    setCustomStart,
    customEnd,
    setCustomEnd,
    startPlaceLoading,
    startPlaceError,
    endPlaceLoading,
    endPlaceError,
    startOutsideArea,
    endOutsideArea,
    routeTooFar,
    maxRouteKm,
    routeDistanceKm,

    summary,
    displayDistanceKm,
    baseDistanceKm,
    estimatedMinutes,
    mapRoute,
    actualRouteKm,

    nearbyPlaces,
    placesLoading,
    placesError,
    placesFallback,
    retryPlaces,
    routeSuggestions,
    anchorFrames,
    focusedFrameId,
    viewingLandmark,
    onFocusFrame,
    hasStartedContext,
    setHasStartedContext,

    locationName,
    locationLoading,
    locationError,
    hasLocation,
    locationUsable,
    locationSource,
    accuracyMeters,
    requestLocation,
    locationSearchLoading,
    locationSearchError,
    clearLocationSearchError,
    handleLocationSearch,
    openLocationSearchNonce = 0,
}) {
    const [showLocationSearch, setShowLocationSearch] = useState(false);
    const [locationInput, setLocationInput] = useState("");

    const openLocationSearch = () => {
        clearLocationSearchError?.();
        setShowLocationSearch(true);
    };

    useEffect(() => {
        if (!openLocationSearchNonce) return;
        clearLocationSearchError?.();
        setShowLocationSearch(true);
    }, [openLocationSearchNonce, clearLocationSearchError]);

    const closeLocationSearch = () => {
        setShowLocationSearch(false);
        setLocationInput("");
        clearLocationSearchError?.();
    };

    const placeNames = useMemo(() => {
        return mergePlaceLists(nearbyPlaces ?? []).map((p) => p.name);
    }, [nearbyPlaces]);

    const handleSearchSubmit = async () => {
        const query = locationInput;
        if (!query.trim()) return;
        const ok = await handleLocationSearch(query);
        if (ok) {
            setShowLocationSearch(false);
            setLocationInput("");
        }
    };

    const renderLocationBar = () => {
        if (locationLoading) {
            return (
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Detecting your location&hellip;
                </div>
            );
        }

        if (showLocationSearch) {
            return (
                <div className="flex w-full flex-col gap-2">
                    <div className="flex w-full items-center gap-2">
                        <Input
                            value={locationInput}
                            onChange={(e) => setLocationInput(e.target.value)}
                            placeholder="City or area"
                            aria-label="Search for a city or area"
                            onKeyDown={(e) => {
                                if (e.key === "Enter") handleSearchSubmit();
                            }}
                        />
                        <button
                            type="button"
                            onClick={handleSearchSubmit}
                            disabled={
                                locationSearchLoading || !locationInput.trim()
                            }
                            aria-label="Search for location"
                            className={iconActionClasses}
                        >
                            {locationSearchLoading ? (
                                <Loader2
                                    className="h-4 w-4 animate-spin"
                                    aria-hidden="true"
                                />
                            ) : (
                                <Search
                                    className="h-4 w-4"
                                    aria-hidden="true"
                                />
                            )}
                        </button>
                        <button
                            type="button"
                            onClick={closeLocationSearch}
                            aria-label="Cancel location search"
                            className={iconActionClasses}
                        >
                            <X className="h-4 w-4" aria-hidden="true" />
                        </button>
                    </div>
                    {locationSearchError && (
                        <p className="text-xs text-destructive">
                            {locationSearchError}
                        </p>
                    )}
                </div>
            );
        }

        if (locationSource === "gps" && !locationUsable) {
            const formattedAcc = formatAccuracy(accuracyMeters);
            const warningCopy =
                accuracyMeters != null
                    ? `Your browser only knows your location to within ${formattedAcc.replace(/^±/, "")}. Enable precise location or set it manually.`
                    : "Your browser only has an approximate location. Enable precise location or set it manually.";

            return (
                <LocationNoticeCard
                    title="Approximate location"
                    badge={accuracyMeters != null ? formattedAcc : null}
                    message={warningCopy}
                    onRetry={requestLocation}
                    onSetManually={openLocationSearch}
                />
            );
        }

        if (locationError && !hasLocation) {
            return (
                <LocationNoticeCard
                    title="Location unavailable"
                    message={locationError}
                    onRetry={requestLocation}
                    retryLabel="Try again"
                    onSetManually={openLocationSearch}
                />
            );
        }

        return (
            <div className="flex w-full flex-wrap items-center justify-between gap-2 rounded-[4px] border border-border p-1 text-sm text-muted-foreground md:rounded-none md:border-0 md:p-0">
                <div className="flex min-w-0 flex-1 items-center gap-1 md:gap-2">
                    <MapPin className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="min-w-0 truncate">
                        {locationName ||
                            (hasLocation ? "Locating area…" : "No location set")}
                    </span>
                    {hasLocation &&
                        (locationSource === "manual" ? (
                            <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                                Manual
                            </span>
                        ) : accuracyMeters == null ||
                          accuracyMeters <= WARN_ACCURACY_M ? (
                            <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                                GPS
                            </span>
                        ) : (
                            <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                                {formatAccuracy(accuracyMeters)}
                            </span>
                        ))}
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <button
                        type="button"
                        onClick={requestLocation}
                        aria-label={
                            hasLocation ? "Refresh location" : "Use my location"
                        }
                        className={`${compactGhostActionClasses} w-8 justify-center md:w-auto md:justify-start`}
                    >
                        <RefreshCw className="size-3" aria-hidden="true" />
                        <span className="hidden text-sm font-normal leading-5 md:inline">
                            {hasLocation ? "Refresh" : "Detect"}
                        </span>
                    </button>
                    <button
                        type="button"
                        onClick={openLocationSearch}
                        className={compactSolidActionClasses}
                    >
                        <span className="text-sm font-normal leading-5">
                            {hasLocation ? "Change" : "Set location"}
                        </span>
                    </button>
                </div>
            </div>
        );
    };

    const renderPlacesStatus = () => {
        if (!hasLocation) {
            if (locationLoading) return null;
            return (
                <p className="text-sm text-muted-foreground">
                    Choose your location to see local context.
                </p>
            );
        }

        if (placesLoading) {
            return (
                <div className="flex w-full flex-col gap-3">
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Finding places near you&hellip; You can switch to By
                        Route while we look.
                    </div>
                    <div className="grid w-full gap-3 md:grid-cols-2">
                        {Array.from({ length: 6 }).map((_, i) => (
                            <div
                                key={i}
                                className="rounded-lg border border-border p-4"
                            >
                                <div className="flex items-center gap-2">
                                    <Skeleton className="h-4 w-4" />
                                    <Skeleton className="h-4 w-28" />
                                </div>
                                <Skeleton className="mt-2 h-3 w-16" />
                            </div>
                        ))}
                    </div>
                </div>
            );
        }

        if (placesFallback) {
            return (
                <div className="flex w-full flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs text-muted-foreground">
                    <span>
                        Live search offline. Showing saved places.
                    </span>
                    <button
                        type="button"
                        onClick={retryPlaces}
                        className={`${textActionClasses} shrink-0`}
                    >
                        <RefreshCw className="h-3 w-3" aria-hidden="true" />
                        Retry
                    </button>
                </div>
            );
        }

        if (placesError) {
            const isBusy = /busy|429|rate\s*limit/i.test(placesError);
            const errorCopy = isBusy
                ? "Nearby search is busy. Try again in a moment or use By Route."
                : "Nearby search is unavailable. Use By Route or retry.";

            return (
                <div className="flex w-full flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-destructive">
                    <span>{errorCopy}</span>
                    <div className="flex flex-wrap items-center gap-3">
                        <button
                            type="button"
                            onClick={() => {
                                setMode("route");
                                setShowLocationSearch(false);
                                setLocationInput("");
                            }}
                            className={textActionClasses}
                        >
                            Use By Route
                        </button>
                        <button
                            type="button"
                            onClick={retryPlaces}
                            className={textActionClasses}
                        >
                            <RefreshCw className="h-3 w-3" aria-hidden="true" />
                            Retry
                        </button>
                    </div>
                </div>
            );
        }

        if (!nearbyPlaces || nearbyPlaces.length < MIN_PLACES) {
            return (
                <p className="text-sm text-muted-foreground">
                    {nearbyPlaces?.length === 0
                        ? "No places found near this location. Try a different area."
                        : "Only one place found. Need at least two for comparisons."}
                </p>
            );
        }

        return null;
    };

    return (
        <Card className="mx-auto w-full max-w-4xl">
            <CardContent className="flex flex-col items-center gap-4 md:gap-6 p-4 sm:p-6 md:p-8">
                <div className="space-y-2 text-center">
                    <p className="text-sm font-medium uppercase tracking-[0.25em] text-muted-foreground">
                        DistanceContext
                    </p>
                    <h1 className="text-balance text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
                        Make distances feel familiar
                    </h1>
                    <p className="mx-auto max-w-2xl text-pretty text-base leading-7 text-muted-foreground">
                        Turn a number into a route you already know, plus the
                        time it would likely take.
                    </p>
                </div>

                {renderLocationBar()}

                <div className="flex w-full items-center justify-center rounded-full bg-muted p-1 md:w-max">
                    <Tabs
                        value={mode}
                        onValueChange={setMode}
                        className="w-full md:w-auto"
                    >
                        <TabsList className="h-auto w-full bg-transparent p-0 md:w-fit [--card-spacing:0px]">
                            <TabsTrigger
                                value="distance"
                                className="flex items-center gap-2 rounded-full px-2 py-2.5 data-active:bg-background data-active:text-foreground data-active:shadow-sm text-muted-foreground md:px-5"
                            >
                                <Route className="h-4 w-4" />
                                By Distance
                            </TabsTrigger>
                            <TabsTrigger
                                value="route"
                                className="flex items-center gap-2 rounded-full px-2 py-2.5 data-active:bg-background data-active:text-foreground data-active:shadow-sm text-muted-foreground md:px-5"
                            >
                                <MapPinned className="h-4 w-4" />
                                By Route
                            </TabsTrigger>
                        </TabsList>
                    </Tabs>
                </div>

                <div className="grid w-full gap-4 md:grid-cols-2">
                    <div
                        className={
                            mode === "route"
                                ? "space-y-2 md:col-span-2"
                                : "space-y-2"
                        }
                    >
                        <label
                            htmlFor="travel-mode"
                            className="text-sm font-medium text-foreground"
                        >
                            Travel mode
                        </label>
                        <Select
                            value={travelMode}
                            onValueChange={setTravelMode}
                        >
                            <SelectTrigger id="travel-mode" className="w-full">
                                <SelectValue>
                                    {(value) =>
                                        TRAVEL_MODE_LABELS[value] ?? value
                                    }
                                </SelectValue>
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="walking">
                                    {TRAVEL_MODE_LABELS.walking}
                                </SelectItem>
                                <SelectItem value="driving">
                                    {TRAVEL_MODE_LABELS.driving}
                                </SelectItem>
                            </SelectContent>
                        </Select>
                    </div>

                    {mode === "distance" ? (
                        <div className="grid grid-cols-[1fr_120px] gap-3">
                            <div className="space-y-2">
                                <label
                                    htmlFor="distance"
                                    className="text-sm font-medium text-foreground"
                                >
                                    Distance
                                </label>
                                <Input
                                    id="distance"
                                    type="text"
                                    inputMode="decimal"
                                    pattern="[0-9]*[.]?[0-9]*"
                                    placeholder="0"
                                    value={distanceValue}
                                    onValueChange={(value) => {
                                        const cleaned = String(value ?? "")
                                            .replace(/[^0-9.]/g, "")
                                            .replace(/(\..*)\./g, "$1");
                                        setDistanceValue(cleaned);
                                        if (
                                            cleaned &&
                                            Number(cleaned) > 0
                                        ) {
                                            setHasStartedContext(true);
                                        }
                                    }}
                                />
                            </div>
                            <div className="space-y-2">
                                <label
                                    htmlFor="distance-unit"
                                    className="text-sm font-medium text-foreground"
                                >
                                    Unit
                                </label>
                                <Select
                                    value={distanceUnit}
                                    onValueChange={setDistanceUnit}
                                >
                                    <SelectTrigger id="distance-unit" className="w-full">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="km">km</SelectItem>
                                        <SelectItem value="miles">
                                            miles
                                        </SelectItem>
                                    </SelectContent>
                                </Select>
                            </div>
                        </div>
                    ) : (
                        <div className="grid gap-3 sm:grid-cols-2 md:col-span-2">
                            <PlaceCombobox
                                id="start-place"
                                label="Start"
                                placeholder="Start location"
                                value={customStart}
                                onValueChange={setCustomStart}
                                items={placeNames}
                                error={startPlaceError}
                                loading={startPlaceLoading}
                                outsideArea={startOutsideArea}
                            />
                            <PlaceCombobox
                                id="end-place"
                                label="End"
                                placeholder="End location"
                                value={customEnd}
                                onValueChange={setCustomEnd}
                                items={placeNames}
                                error={endPlaceError}
                                loading={endPlaceLoading}
                                outsideArea={endOutsideArea}
                            />
                            {routeTooFar && (
                                <p className="sm:col-span-2 flex items-center gap-1.5 text-xs text-destructive">
                                    <CircleAlert className="h-3.5 w-3.5 shrink-0" />
                                    Too far for local context &mdash;
                                    that&rsquo;s{" "}
                                    {formatDistance(
                                        routeDistanceKm,
                                        distanceUnit,
                                    )}
                                    . Routes are limited to {maxRouteKm} km. Try
                                    places closer together.
                                </p>
                            )}
                        </div>
                    )}
                </div>

                {renderPlacesStatus()}

                <div className="w-full">
                    {mapRoute && (hasStartedContext || mode === "route") ? (
                        <div className="flex flex-col gap-3">
                            <ContextSentence
                                summary={summary}
                                route={mapRoute}
                            />
                            <AnchorLadder
                                frames={anchorFrames}
                                distanceUnit={distanceUnit}
                                focusedFrameId={focusedFrameId}
                                viewingLandmark={viewingLandmark}
                                onFocusFrame={onFocusFrame}
                            />
                        </div>
                    ) : (
                        <RouteSuggestions
                            routeSuggestions={routeSuggestions}
                            nearbyPlaces={nearbyPlaces}
                            placesLoading={placesLoading}
                            placesError={placesError}
                            distanceUnit={distanceUnit}
                            customStart={customStart}
                            customEnd={customEnd}
                            setMode={setMode}
                            setCustomStart={setCustomStart}
                            setCustomEnd={setCustomEnd}
                            onSelect={() => setHasStartedContext(true)}
                        />
                    )}
                </div>
            </CardContent>
        </Card>
    );
}

function PlaceCombobox({
    id,
    label,
    placeholder,
    value,
    onValueChange,
    items,
    error,
    loading,
    outsideArea,
}) {
    return (
        <div className="space-y-2">
            <label
                htmlFor={id}
                className="text-sm font-medium text-foreground"
            >
                {label}
            </label>
            <Combobox
                items={items}
                value={value || null}
                onValueChange={(next) => onValueChange(next ?? "")}
                inputValue={value}
                onInputValueChange={onValueChange}
                autoHighlight
            >
                <ComboboxInput id={id} placeholder={placeholder} />
                <ComboboxContent>
                    <ComboboxList>
                        <ComboboxCollection>
                            {(name) => (
                                <ComboboxItem key={name} value={name}>
                                    {name}
                                </ComboboxItem>
                            )}
                        </ComboboxCollection>
                    </ComboboxList>
                    <ComboboxEmpty>
                        No nearby match &mdash; press Enter to search this
                        place.
                    </ComboboxEmpty>
                </ComboboxContent>
            </Combobox>
            {error ? (
                <p className="text-xs text-destructive">{error}</p>
            ) : loading ? (
                <p className="flex items-center gap-1 text-xs text-muted-foreground">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    Finding {value.trim()}&hellip;
                </p>
            ) : outsideArea ? (
                <p className="text-xs text-muted-foreground">
                    Outside your nearby area
                </p>
            ) : null}
        </div>
    );
}
