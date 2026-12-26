import { defineConfig, devices } from "@playwright/test";

// Clear DISPLAY/WAYLAND_DISPLAY so WSLg does not stall requestAnimationFrame in
// headless Chromium on WSL2. Harmless in standard headless CI environments.
const headlessEnv = { ...process.env };
delete headlessEnv.DISPLAY;
delete headlessEnv.WAYLAND_DISPLAY;

export default defineConfig({
    testDir: "./tests/e2e",
    fullyParallel: true,
    workers: process.env.CI ? 2 : 2,
    forbidOnly: Boolean(process.env.CI),
    retries: process.env.CI ? 1 : 0,
    reporter: process.env.CI ? "github" : "list",
    use: {
        baseURL: "http://127.0.0.1:4173",
        trace: "on-first-retry",
        launchOptions: {
            env: headlessEnv,
        },
    },
    webServer: {
        command: "npx vite --host 127.0.0.1 --port 4173 --strictPort",
        url: "http://127.0.0.1:4173",
        reuseExistingServer: !process.env.CI,
        timeout: 30_000,
    },
    projects: [
        {
            name: "chromium",
            use: { ...devices["Desktop Chrome"] },
        },
    ],
});
