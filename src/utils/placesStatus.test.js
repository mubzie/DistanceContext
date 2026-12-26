import { describe, expect, it } from "vitest";
import { getPlacesStatus } from "./placesStatus";

const savedPlaces = [
    { name: "Ogijo", lat: 6.6955, lng: 3.5117 },
    { name: "Ikorodu", lat: 6.6194, lng: 3.5105 },
];

describe("getPlacesStatus", () => {
    it("does not block on live loading when saved places exist", () => {
        const status = getPlacesStatus({
            hasLocation: true,
            remotePlacesLoading: true,
            staticPlaces: savedPlaces,
        });

        expect(status.placesLoading).toBe(false);
        expect(status.placesFallback).toBe(false);
        expect(status.placesError).toBe(null);
    });

    it("does not block when live places are already available while saved data loads", () => {
        const status = getPlacesStatus({
            hasLocation: true,
            remotePlaces: savedPlaces,
            staticPlacesLoading: true,
        });

        expect(status.placesLoading).toBe(false);
    });

    it("marks fallback when the live request fails and saved places exist", () => {
        const status = getPlacesStatus({
            hasLocation: true,
            remotePlacesError: "Nearby search timed out.",
            staticPlaces: savedPlaces,
        });

        expect(status.placesFallback).toBe(true);
        expect(status.placesError).toBe(null);
        expect(status.placesLoading).toBe(false);
    });

    it("keeps the loading state when neither live nor saved data exists", () => {
        const status = getPlacesStatus({
            hasLocation: true,
            remotePlacesLoading: true,
            staticPlaces: [],
        });

        expect(status.placesLoading).toBe(true);
        expect(status.placesFallback).toBe(false);
    });

    it("surfaces the live error when no fallback exists", () => {
        const status = getPlacesStatus({
            hasLocation: true,
            remotePlacesError: "Nearby search timed out.",
            staticPlaces: [],
        });

        expect(status.placesFallback).toBe(false);
        expect(status.placesError).toBe("Nearby search timed out.");
        expect(status.placesLoading).toBe(false);
    });

    it("accepts the curated Lagos set as fallback data", () => {
        const status = getPlacesStatus({
            hasLocation: true,
            remotePlacesError: "Nearby search timed out.",
            staticPlaces: [],
            useLagosCurated: true,
        });

        expect(status.placesFallback).toBe(true);
        expect(status.placesError).toBe(null);
    });

    it("returns no places status before a location exists", () => {
        const status = getPlacesStatus({
            hasLocation: false,
            remotePlacesLoading: true,
            staticPlaces: savedPlaces,
        });

        expect(status).toEqual({
            placesLoading: false,
            placesFallback: false,
            placesError: null,
        });
    });
});
