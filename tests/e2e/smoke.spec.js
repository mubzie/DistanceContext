import { test, expect } from "@playwright/test";

const BLANK_STYLE = {
    version: 8,
    sources: {},
    layers: [
        {
            id: "background",
            type: "background",
            paint: { "background-color": "#f1f5f9" },
        },
    ],
};

const IBADAN_MANUAL = {
    lat: 7.3776,
    lng: 3.9059,
    name: "Ibadan",
    state: "Oyo",
    stateCode: "NG-OY",
};

const LAGOS_MANUAL = {
    lat: 6.5244,
    lng: 3.3792,
    name: "Lagos",
    state: "Lagos State",
    stateCode: "NG-LA",
};

const LAGOS_OVERPASS_PLACES = {
    elements: [
        {
            type: "node",
            id: 101,
            lat: 6.5115,
            lon: 3.37,
            tags: { name: "LagosUniqueSpotA", place: "suburb" },
        },
        {
            type: "node",
            id: 102,
            lat: 6.5025,
            lon: 3.359,
            tags: { name: "LagosUniqueSpotB", place: "suburb" },
        },
    ],
};

const IBADAN_OVERPASS_PLACES = {
    elements: [
        {
            type: "node",
            id: 201,
            lat: 7.3878,
            lon: 3.8963,
            tags: { name: "Dugbe", place: "suburb" },
        },
        {
            type: "node",
            id: 202,
            lat: 7.4066,
            lon: 3.9142,
            tags: { name: "Bodija", place: "suburb" },
        },
    ],
};

async function stubExternalMapTraffic(page) {
    await page.route("https://basemaps.cartocdn.com/**", (route) => {
        if (route.request().url().endsWith("style.json")) {
            return route.fulfill({
                status: 200,
                contentType: "application/json",
                body: JSON.stringify(BLANK_STYLE),
            });
        }
        return route.fulfill({ status: 204, body: "" });
    });

    await page.route("https://router.project-osrm.org/**", (route) =>
        route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({
                code: "Ok",
                routes: [
                    {
                        distance: 3200,
                        duration: 240,
                        geometry: {
                            type: "LineString",
                            coordinates: [
                                [3.8963, 7.3878],
                                [3.9059, 7.397],
                                [3.9142, 7.4066],
                            ],
                        },
                    },
                ],
            }),
        }),
    );
}

async function seedStorage(page, entries) {
    await page.addInitScript((data) => {
        for (const [key, value] of Object.entries(data)) {
            localStorage.setItem(key, value);
        }
    }, entries);
}

test.describe("DistanceContext smoke tests", () => {
    test.beforeEach(async ({ page }) => {
        await stubExternalMapTraffic(page);
    });

    test("welcome modal scrolls cleanly on short md+ viewport (844x390)", async ({
        page,
    }) => {
        await page.setViewportSize({ width: 844, height: 390 });
        await page.goto("/");

        const dialog = page.getByRole("dialog");
        await expect(dialog).toBeVisible();

        const scrollInfo = await dialog.evaluate((el) => {
            const grid = el.querySelector("div.grid");
            const style = grid ? getComputedStyle(grid) : null;
            return {
                overflowY: style?.overflowY,
                scrollHeight: grid?.scrollHeight ?? 0,
                clientHeight: grid?.clientHeight ?? 0,
            };
        });

        expect(["auto", "scroll"]).toContain(scrollInfo.overflowY);
        expect(scrollInfo.scrollHeight).toBeGreaterThan(scrollInfo.clientHeight);

        const skipBtn = dialog.getByRole("button", { name: "Skip" });
        const manualBtn = dialog.getByRole("button", {
            name: "Set a city or area",
        });
        const useLocBtn = dialog.getByRole("button", {
            name: "Use my location",
        });

        await skipBtn.scrollIntoViewIfNeeded();
        await expect(useLocBtn).toBeVisible();
        await expect(manualBtn).toBeVisible();
        await expect(skipBtn).toBeVisible();

        const clipped = await dialog.evaluate((el) => {
            const grid = el.querySelector("div.grid");
            const gridRect = grid.getBoundingClientRect();
            const skipRect = Array.from(el.querySelectorAll("button"))
                .find((b) => b.textContent?.trim() === "Skip")
                .getBoundingClientRect();
            return skipRect.bottom > gridRect.bottom + 2;
        });
        expect(clipped).toBe(false);
    });

    test("skipping welcome modal does not auto-locate on reload", async ({
        page,
    }) => {
        let geoCalled = false;
        await page.addInitScript(() => {
            if (navigator.geolocation) {
                const notify = () => {
                    window.__dcGeoCalled = true;
                };
                navigator.geolocation.watchPosition = () => {
                    notify();
                    return 1;
                };
                navigator.geolocation.getCurrentPosition = () => {
                    notify();
                };
            }
        });

        await page.goto("/");
        await page.getByRole("button", { name: "Skip" }).click();
        await expect(page.getByRole("dialog")).toBeHidden();

        const stored = await page.evaluate(() => ({
            seen: localStorage.getItem("dc_seen_welcome"),
            autoLocate: localStorage.getItem("dc_auto_locate"),
        }));
        expect(stored.seen).toBe("1");
        expect(stored.autoLocate).toBeNull();

        await page.reload();
        await expect(page.getByRole("dialog")).toHaveCount(0);
        await expect(
            page.getByText("Detecting your location"),
        ).toHaveCount(0);
        geoCalled = await page.evaluate(() => Boolean(window.__dcGeoCalled));
        expect(geoCalled).toBe(false);
    });

    test("ranks Ibadan as Oyo city and cancels in-flight location search", async ({
        page,
    }) => {
        await seedStorage(page, { dc_seen_welcome: "1" });

        let releaseAbuja;
        const abujaGate = new Promise((resolve) => {
            releaseAbuja = resolve;
        });

        await page.route("**/api/places**", (route) =>
            route.fulfill({
                status: 200,
                contentType: "application/json",
                body: JSON.stringify(IBADAN_OVERPASS_PLACES),
            }),
        );

        await page.route("**/api/geocode**", async (route) => {
            const url = new URL(route.request().url());
            if (url.searchParams.get("q") === "Abuja") {
                await abujaGate;
                return route.fulfill({
                    status: 200,
                    contentType: "application/json",
                    body: JSON.stringify([
                        {
                            name: "Abuja",
                            display_name: "Abuja, Federal Capital Territory, Nigeria",
                            lat: "9.0765",
                            lon: "7.3986",
                            importance: 0.9,
                            address: {
                                city: "Abuja",
                                state: "Federal Capital Territory",
                                "ISO3166-2-lvl4": "NG-FC",
                            },
                        },
                    ]),
                });
            }
            return route.fulfill({ status: 404, body: JSON.stringify({ code: "NOT_FOUND" }) });
        });

        await page.goto("/");

        // 1. Search "Ibadan" — must pick Oyo city (NG-OY), not Ogun village (NG-OG)
        await page.getByRole("button", { name: "Set location" }).click();
        await page.getByLabel("Search for a city or area").fill("Ibadan");
        await page.getByRole("button", { name: "Search for location" }).click();

        await expect(page.getByText("Ibadan", { exact: true })).toBeVisible();
        const savedIbadan = await page.evaluate(() =>
            JSON.parse(localStorage.getItem("dc_manual_location")),
        );
        expect(savedIbadan.stateCode).toBe("NG-OY");
        expect(savedIbadan.lat).toBeCloseTo(7.3776, 3);
        expect(savedIbadan.lng).toBeCloseTo(3.9059, 3);

        // 2. Start searching "Abuja", cancel before it resolves, then release response
        await page.getByRole("button", { name: "Change" }).click();
        await page.getByLabel("Search for a city or area").fill("Abuja");
        const abujaRequest = page.waitForRequest(
            (req) =>
                req.url().includes("/api/geocode") &&
                req.url().includes("q=Abuja"),
        );
        await page.getByRole("button", { name: "Search for location" }).click();
        await abujaRequest;

        await page.getByRole("button", { name: "Cancel location search" }).click();
        releaseAbuja();
        await page.waitForTimeout(200);

        await expect(page.getByText("Ibadan", { exact: true })).toBeVisible();
        const savedAfterCancel = await page.evaluate(() =>
            JSON.parse(localStorage.getItem("dc_manual_location")),
        );
        expect(savedAfterCancel.name).toBe("Ibadan");
        expect(savedAfterCancel.stateCode).toBe("NG-OY");
    });

    test("free-text By Route search outside Lagos does not loop /api/geocode", async ({
        page,
    }) => {
        await seedStorage(page, {
            dc_seen_welcome: "1",
            dc_manual_location: JSON.stringify(IBADAN_MANUAL),
        });

        await page.route("**/api/places**", (route) =>
            route.fulfill({
                status: 200,
                contentType: "application/json",
                body: JSON.stringify(IBADAN_OVERPASS_PLACES),
            }),
        );

        let searchHits = 0;
        await page.route("**/api/geocode**", (route) => {
            const url = new URL(route.request().url());
            if (url.searchParams.get("mode") === "search") {
                searchHits += 1;
            }
            return route.fulfill({
                status: 404,
                contentType: "application/json",
                body: JSON.stringify({
                    code: "NOT_FOUND",
                    error: 'Location "NowhereVilleXYZ" was not found.',
                }),
            });
        });

        await page.goto("/");
        await page.getByRole("tab", { name: "By Route" }).click();
        await page.locator("#start-place").fill("NowhereVilleXYZ");

        // Wait well past the 400ms debounce to prove no repeated loop occurs
        await page.waitForTimeout(2000);
        expect(searchHits).toBe(1);
    });

    test("clears previous city live places while fetching a new location", async ({
        page,
    }) => {
        await seedStorage(page, {
            dc_seen_welcome: "1",
            dc_manual_location: JSON.stringify(LAGOS_MANUAL),
        });

        let releaseAbujaPlaces;
        const abujaPlacesGate = new Promise((resolve) => {
            releaseAbujaPlaces = resolve;
        });

        await page.route("**/api/places**", async (route) => {
            const url = new URL(route.request().url());
            const lat = Number(url.searchParams.get("lat"));
            if (lat > 8) {
                await abujaPlacesGate;
                return route.fulfill({
                    status: 200,
                    contentType: "application/json",
                    body: JSON.stringify({
                        elements: [
                            {
                                type: "node",
                                id: 301,
                                lat: 9.0765,
                                lon: 7.3986,
                                tags: { name: "Wuse", place: "suburb" },
                            },
                            {
                                type: "node",
                                id: 302,
                                lat: 9.0579,
                                lon: 7.4951,
                                tags: { name: "Garki", place: "suburb" },
                            },
                        ],
                    }),
                });
            }
            return route.fulfill({
                status: 200,
                contentType: "application/json",
                body: JSON.stringify(LAGOS_OVERPASS_PLACES),
            });
        });

        await page.route("**/api/geocode**", (route) =>
            route.fulfill({
                status: 200,
                contentType: "application/json",
                body: JSON.stringify([
                    {
                        name: "Abuja",
                        display_name: "Abuja, Federal Capital Territory, Nigeria",
                        lat: "9.0765",
                        lon: "7.3986",
                        importance: 0.9,
                        address: {
                            city: "Abuja",
                            state: "Federal Capital Territory",
                            "ISO3166-2-lvl4": "NG-FC",
                        },
                    },
                ]),
            }),
        );

        await page.goto("/");
        // Confirm Lagos live places loaded first
        await expect(page.getByText(/LagosUniqueSpotA/).first()).toBeVisible();

        // Switch to Abuja whose /api/places request stays pending
        await page.getByRole("button", { name: "Change" }).click();
        await page.getByLabel("Search for a city or area").fill("Abuja");
        await page.getByRole("button", { name: "Search for location" }).click();

        await expect(page.getByText("Abuja", { exact: true })).toBeVisible();
        await expect(page.getByText(/LagosUniqueSpotA/)).toHaveCount(0);
        await expect(
            page.getByText(/Finding places near you/),
        ).toBeVisible();

        releaseAbujaPlaces();
        await expect(page.getByText(/Wuse/).first()).toBeVisible();
    });

    test("curated Lagos pick keeps region metadata via reverse geocode", async ({
        page,
    }) => {
        await seedStorage(page, {
            dc_seen_welcome: "1",
            dc_manual_location: JSON.stringify(LAGOS_MANUAL),
        });

        await page.route("**/api/places**", (route) =>
            route.fulfill({
                status: 200,
                contentType: "application/json",
                body: JSON.stringify(LAGOS_OVERPASS_PLACES),
            }),
        );

        await page.route("**/api/geocode**", (route) => {
            const url = new URL(route.request().url());
            if (url.searchParams.get("mode") === "reverse") {
                return route.fulfill({
                    status: 200,
                    contentType: "application/json",
                    body: JSON.stringify({
                        lat: "6.5835",
                        lon: "3.3572",
                        display_name: "Ikeja GRA, Lagos State, Nigeria",
                        address: {
                            suburb: "Ikeja GRA",
                            state: "Lagos State",
                            "ISO3166-2-lvl4": "NG-LA",
                        },
                    }),
                });
            }
            return route.fulfill({ status: 404, body: "{}" });
        });

        await page.goto("/");
        await page.getByRole("button", { name: "Change" }).click();
        await page.getByLabel("Search for a city or area").fill("Ikeja GRA");
        await page.getByRole("button", { name: "Search for location" }).click();

        await expect(page.getByText("Ikeja GRA", { exact: true })).toBeVisible();
        await expect
            .poll(async () =>
                page.evaluate(
                    () =>
                        JSON.parse(localStorage.getItem("dc_manual_location"))
                            ?.stateCode ?? null,
                ),
            )
            .toBe("NG-LA");
    });

    test("anchor rename cancel restores focus to Rename button", async ({
        page,
    }) => {
        await seedStorage(page, {
            dc_seen_welcome: "1",
            dc_manual_location: JSON.stringify(IBADAN_MANUAL),
        });

        await page.route("**/api/places**", (route) =>
            route.fulfill({
                status: 200,
                contentType: "application/json",
                body: JSON.stringify(IBADAN_OVERPASS_PLACES),
            }),
        );

        await page.goto("/");
        await page.locator("#distance").fill("5");
        await page.getByRole("button", { name: /Pin the route from/ }).click();

        const renameBtn = page.getByRole("button", { name: /^Rename / }).first();
        await expect(renameBtn).toBeVisible();
        await renameBtn.click();

        const input = page.getByLabel("Anchor name");
        await expect(input).toBeFocused();
        await input.press("Escape");

        await expect(renameBtn).toBeFocused();
    });

    test("mobile route fit clears action row at 320x568 and combobox flips", async ({
        page,
    }) => {
        await page.setViewportSize({ width: 320, height: 568 });
        await seedStorage(page, {
            dc_seen_welcome: "1",
            dc_manual_location: JSON.stringify(IBADAN_MANUAL),
        });

        await page.route("**/api/places**", (route) =>
            route.fulfill({
                status: 200,
                contentType: "application/json",
                body: JSON.stringify(IBADAN_OVERPASS_PLACES),
            }),
        );

        await page.goto("/");
        await page.locator("#distance").fill("5");

        const walkBtn = page.getByRole("button", { name: /Walk this route|Drive this route/ });
        await expect(walkBtn).toBeVisible();

        // Wait for MapLibre initial load + requestAnimationFrame fitBounds
        await page.waitForTimeout(1200);

        const geometry = await page.evaluate(() => {
            const actionBtn = Array.from(document.querySelectorAll("button")).find(
                (b) => /Walk this route|Drive this route/.test(b.textContent || ""),
            );
            const actionRow = actionBtn?.parentElement;
            const actionRect = actionRow?.getBoundingClientRect();
            const mapEl = document.querySelector(".maplibregl-map");
            const mapRect = mapEl?.getBoundingClientRect();
            const markerRects = Array.from(
                document.querySelectorAll(".maplibregl-marker button"),
            )
                .map((btn) => ({
                    label: btn.getAttribute("aria-label"),
                    rect: btn.getBoundingClientRect().toJSON(),
                }))
                .filter((m) => m.label && m.label !== "You are here");
            return {
                mapHeight: mapRect?.height ?? 0,
                actionRect: actionRect?.toJSON() ?? null,
                markerRects,
            };
        });

        expect(geometry.actionRect).not.toBeNull();
        expect(geometry.markerRects.length).toBeGreaterThanOrEqual(2);
        for (const marker of geometry.markerRects) {
            expect(
                marker.rect.top,
                `Marker "${marker.label}" overlapped the action row`,
            ).toBeGreaterThanOrEqual(geometry.actionRect.bottom - 1);
        }

        // Combobox flip near bottom of mobile viewport
        await page.getByRole("tab", { name: "By Route" }).click();
        const endInput = page.locator("#end-place");
        await endInput.evaluate((el) => el.scrollIntoView({ block: "end" }));
        await endInput.click();
        await endInput.fill("Du");

        const popup = page.locator('[data-slot="combobox-content"]');
        await expect(popup).toBeVisible();
        const box = await popup.boundingBox();
        expect(box?.height ?? 0).toBeGreaterThan(24);
    });

    test("location bar Use my location persists opt-in and auto-locates on reload", async ({
        page,
    }) => {
        await seedStorage(page, { dc_seen_welcome: "1" });

        await page.addInitScript(() => {
            window.__dcGeoCalls = 0;
            const sendFix = (onSuccess) => {
                window.__dcGeoCalls += 1;
                setTimeout(() => {
                    onSuccess({
                        coords: {
                            latitude: 7.3776,
                            longitude: 3.9059,
                            accuracy: 50,
                        },
                    });
                }, 10);
            };
            navigator.geolocation.watchPosition = (onSuccess) => {
                sendFix(onSuccess);
                return 1;
            };
            navigator.geolocation.getCurrentPosition = (onSuccess) => {
                sendFix(onSuccess);
            };
            navigator.geolocation.clearWatch = () => {};
        });

        await page.route("**/api/places**", (route) =>
            route.fulfill({
                status: 200,
                contentType: "application/json",
                body: JSON.stringify(IBADAN_OVERPASS_PLACES),
            }),
        );

        await page.route("**/api/geocode**", (route) => {
            const url = new URL(route.request().url());
            if (url.searchParams.get("mode") === "reverse") {
                return route.fulfill({
                    status: 200,
                    contentType: "application/json",
                    body: JSON.stringify({
                        lat: "7.3776",
                        lon: "3.9059",
                        display_name: "Ibadan, Oyo State, Nigeria",
                        address: {
                            city: "Ibadan",
                            state: "Oyo State",
                            "ISO3166-2-lvl4": "NG-OY",
                        },
                    }),
                });
            }
            return route.fulfill({ status: 404, body: "{}" });
        });

        await page.goto("/");
        expect(await page.evaluate(() => window.__dcGeoCalls)).toBe(0);

        await page.getByRole("button", { name: "Use my location" }).click();
        await expect(page.getByText("Ibadan", { exact: true })).toBeVisible();
        expect(
            await page.evaluate(() => localStorage.getItem("dc_auto_locate")),
        ).toBe("1");

        await page.reload();
        await expect
            .poll(() => page.evaluate(() => window.__dcGeoCalls))
            .toBeGreaterThanOrEqual(1);
        await expect(page.getByText("Ibadan", { exact: true })).toBeVisible();
    });

    for (const viewport of [
        { width: 568, height: 320 },
        { width: 667, height: 375 },
    ]) {
        test(`short landscape route fit clears action row at ${viewport.width}x${viewport.height}`, async ({
            page,
        }) => {
            await page.setViewportSize(viewport);
            await seedStorage(page, {
                dc_seen_welcome: "1",
                dc_manual_location: JSON.stringify(IBADAN_MANUAL),
            });

            await page.route("**/api/places**", (route) =>
                route.fulfill({
                    status: 200,
                    contentType: "application/json",
                    body: JSON.stringify(IBADAN_OVERPASS_PLACES),
                }),
            );

            await page.goto("/");
            await page.locator("#distance").fill("5");

            const walkBtn = page.getByRole("button", {
                name: /Walk this route|Drive this route/,
            });
            await expect(walkBtn).toBeVisible();
            await page.waitForTimeout(1200);

            const geometry = await page.evaluate(() => {
                const actionBtn = Array.from(
                    document.querySelectorAll("button"),
                ).find((b) =>
                    /Walk this route|Drive this route/.test(
                        b.textContent || "",
                    ),
                );
                const actionRect =
                    actionBtn?.parentElement?.getBoundingClientRect();
                const mapRect = document
                    .querySelector(".maplibregl-map")
                    ?.getBoundingClientRect();
                const markerRects = Array.from(
                    document.querySelectorAll(".maplibregl-marker button"),
                )
                    .map((btn) => ({
                        label: btn.getAttribute("aria-label"),
                        rect: btn.getBoundingClientRect().toJSON(),
                    }))
                    .filter((m) => m.label && m.label !== "You are here");
                return {
                    mapHeight: mapRect?.height ?? 0,
                    actionRect: actionRect?.toJSON() ?? null,
                    markerRects,
                };
            });

            expect(geometry.actionRect).not.toBeNull();
            expect(geometry.mapHeight).toBeGreaterThanOrEqual(120);
            expect(geometry.markerRects.length).toBeGreaterThanOrEqual(2);
            for (const marker of geometry.markerRects) {
                expect(
                    marker.rect.top,
                    `Marker "${marker.label}" overlapped action row at ${viewport.width}x${viewport.height} (map=${geometry.mapHeight}, actionBottom=${geometry.actionRect.bottom}, markerTop=${marker.rect.top})`,
                ).toBeGreaterThanOrEqual(geometry.actionRect.bottom);
            }
        });
    }
});
