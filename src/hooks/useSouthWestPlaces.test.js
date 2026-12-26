import { afterEach, describe, expect, it, vi } from "vitest";
import {
    _resetSouthWestPlacesCacheForTest,
    loadSouthWestPlaces,
} from "./useSouthWestPlaces";
import { findStaticPlace } from "../utils/staticPlaces";

describe("loadSouthWestPlaces", () => {
    afterEach(() => {
        _resetSouthWestPlacesCacheForTest();
    });

    it("caches successful dataset loads across repeated calls", async () => {
        const places = [{ name: "Ogijo", lat: 6.6955, lng: 3.5117, stateCode: "NG-OG" }];
        const loader = vi.fn().mockResolvedValue({ default: places });

        await expect(loadSouthWestPlaces(loader)).resolves.toBe(places);
        await expect(loadSouthWestPlaces(loader)).resolves.toBe(places);
        expect(loader).toHaveBeenCalledTimes(1);
    });

    it("clears the rejected promise so subsequent retries can succeed", async () => {
        const places = [{ name: "Sagamu", lat: 6.8477, lng: 3.6441, stateCode: "NG-OG" }];
        const loader = vi
            .fn()
            .mockRejectedValueOnce(new Error("Chunk load failed"))
            .mockResolvedValueOnce({ default: places });

        await expect(loadSouthWestPlaces(loader)).rejects.toThrow("Chunk load failed");
        await expect(loadSouthWestPlaces(loader)).resolves.toBe(places);
        expect(loader).toHaveBeenCalledTimes(2);
    });

    it("resolves South-West settlements from the full dataset without an active location", async () => {
        const dataset = await loadSouthWestPlaces();
        const ogijo = findStaticPlace(dataset, "Ogijo");
        expect(ogijo?.name).toBe("Ogijo");
        expect(ogijo?.stateCode).toBe("NG-OG");
    });
});
