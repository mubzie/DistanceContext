import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";
import placesHandler from "./api/places.js";
import geocodeHandler from "./api/geocode.js";

function apiDevProxy(pathPrefix, handler, fallbackError) {
  return {
    name: `distance-context-${pathPrefix.replace(/\W+/g, "-")}-proxy`,
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const requestUrl = new URL(req.url || "/", "http://localhost");
        if (requestUrl.pathname !== pathPrefix) {
          next();
          return;
        }

        req.query = Object.fromEntries(requestUrl.searchParams.entries());
        try {
          await handler(req, res);
        } catch {
          if (!res.headersSent) {
            res.statusCode = 502;
            res.setHeader("Content-Type", "application/json; charset=utf-8");
            res.end(
              JSON.stringify({
                code: "NETWORK_ERROR",
                error: fallbackError,
              }),
            );
          }
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [
    apiDevProxy(
      "/api/places",
      placesHandler,
      "Nearby search is unavailable. Check your connection and try again.",
    ),
    apiDevProxy(
      "/api/geocode",
      geocodeHandler,
      "Location search is unavailable. Check your connection and try again.",
    ),
    tailwindcss(),
    react(),
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  optimizeDeps: {
    exclude: ["maplibre-gl"],
  },
  // Unit tests cover the pure util layer only (distance, format, place
  // matching, anchors) and api handlers so they need no DOM — keep
  // `environment: "node"` and avoid a jsdom dependency until hook/component
  // tests are actually wanted.
  test: {
    environment: "node",
    include: ["src/**/*.test.js", "tests/api/**/*.test.js"],
    restoreMocks: true,
  },
});
