#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const CACHE_DIR = path.join(ROOT_DIR, ".cache", "geonames");
const OUTPUT_FILE = path.join(ROOT_DIR, "src", "data", "southWestPlaces.json");

const GEONAMES_ADMIN1_URL =
    "https://download.geonames.org/export/dump/admin1CodesASCII.txt";
const GEONAMES_NG_ZIP_URL =
    "https://download.geonames.org/export/dump/NG.zip";

const TARGET_STATES = [
    { match: /lagos/i, state: "Lagos", stateCode: "NG-LA" },
    { match: /ogun/i, state: "Ogun", stateCode: "NG-OG" },
    { match: /oyo/i, state: "Oyo", stateCode: "NG-OY" },
    { match: /osun/i, state: "Osun", stateCode: "NG-OS" },
    { match: /ondo/i, state: "Ondo", stateCode: "NG-ON" },
    { match: /ekiti/i, state: "Ekiti", stateCode: "NG-EK" },
];

const CODE_TO_TYPE = {
    PPLC: "city",
    PPLA: "city",
    PPLA2: "town",
    PPLA3: "town",
    PPLA4: "town",
    PPL: "village",
    PPLX: "neighbourhood",
};

const TYPE_RANK = {
    city: 4,
    town: 3,
    neighbourhood: 2,
    village: 1,
};

// GeoNames sometimes carries the local spelling only in `alternatenames`
// (the Ogijo entry's primary name is "Ogigo" with "Ogigo,Ogijo" aliases).
// Keep a small audited correction list rather than guessing from the alias set.
const NAME_OVERRIDES = new Map([
    ["NG-OG|ogigo", "Ogijo"],
]);

async function downloadIfMissing(url, destPath) {
    if (fs.existsSync(destPath)) {
        return;
    }
    console.log(`Downloading ${url}...`);
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    const res = await fetch(url);
    if (!res.ok) {
        throw new Error(`Failed to download ${url}: ${res.status} ${res.statusText}`);
    }
    const buffer = Buffer.from(await res.arrayBuffer());
    fs.writeFileSync(destPath, buffer);
}

function extractZip(zipPath, extractTo) {
    fs.mkdirSync(extractTo, { recursive: true });
    const targetFile = path.join(extractTo, "NG.txt");
    if (fs.existsSync(targetFile)) return;

    console.log(`Extracting ${zipPath}...`);
    try {
        execSync(`unzip -o "${zipPath}" NG.txt -d "${extractTo}"`, { stdio: "inherit" });
        return;
    } catch {}

    try {
        execSync(`tar -xf "${zipPath}" -C "${extractTo}" NG.txt`, { stdio: "inherit" });
        return;
    } catch {}

    execSync(
        `powershell -Command "Expand-Archive -Force -Path '${zipPath}' -DestinationPath '${extractTo}'"`,
        { stdio: "inherit" },
    );
}

async function resolveAdminCodes(admin1File) {
    const adminMap = new Map();
    const content = fs.readFileSync(admin1File, "utf8");
    const lines = content.split("\n");

    for (const line of lines) {
        if (!line.startsWith("NG.")) continue;
        const [code, name] = line.split("\t");
        if (!code || !name) continue;

        for (const target of TARGET_STATES) {
            if (target.match.test(name)) {
                const admin1Code = code.replace(/^NG\./, "");
                adminMap.set(admin1Code, {
                    state: target.state,
                    stateCode: target.stateCode,
                });
            }
        }
    }

    const foundCodes = new Set([...adminMap.values()].map((v) => v.stateCode));
    for (const target of TARGET_STATES) {
        if (!foundCodes.has(target.stateCode)) {
            throw new Error(
                `Failed to resolve admin1 code for ${target.state} (${target.stateCode})`,
            );
        }
    }

    return adminMap;
}

async function processPlaces(ngFile, adminMap) {
    const placesMap = new Map();
    const rl = readline.createInterface({
        input: fs.createReadStream(ngFile, { encoding: "utf8" }),
        crlfDelay: Infinity,
    });

    for await (const line of rl) {
        if (!line) continue;
        const parts = line.split("\t");
        const id = parts[0];
        const name = parts[1];
        const latStr = parts[4];
        const lngStr = parts[5];
        const fclass = parts[6];
        const fcode = parts[7];
        const admin1 = parts[10];
        const popStr = parts[14];

        if (fclass !== "P") continue;
        const placeType = CODE_TO_TYPE[fcode];
        if (!placeType) continue;

        const stateInfo = adminMap.get(admin1);
        if (!stateInfo) continue;

        const rawLat = Number(latStr);
        const rawLng = Number(lngStr);
        if (!Number.isFinite(rawLat) || !Number.isFinite(rawLng)) continue;

        const lat = Number(rawLat.toFixed(4));
        const lng = Number(rawLng.toFixed(4));
        const population = parseInt(popStr, 10) || 0;
        const trimmedName = name.trim();
        const preferredName =
            NAME_OVERRIDES.get(
                `${stateInfo.stateCode}|${trimmedName.toLowerCase()}`,
            ) ?? trimmedName;
        const normName = preferredName.toLowerCase();

        const dedupeKey = `${normName}|${lat.toFixed(3)}|${lng.toFixed(3)}`;
        const existing = placesMap.get(dedupeKey);
        if (existing) {
            if (existing.population > population) continue;
            if (
                existing.population === population &&
                (TYPE_RANK[existing.placeType] || 0) >= (TYPE_RANK[placeType] || 0)
            ) {
                continue;
            }
        }

        placesMap.set(dedupeKey, {
            id: String(id),
            name: preferredName,
            lat,
            lng,
            placeType,
            state: stateInfo.state,
            stateCode: stateInfo.stateCode,
            population,
        });
    }

    // The app merges places by normalized name. Keep one row per name in each
    // state so the static fallback cannot silently lose the nearest of two
    // same-named villages.
    const byStateName = new Map();
    for (const place of placesMap.values()) {
        const key = `${place.stateCode}|${place.name.toLowerCase()}`;
        const existing = byStateName.get(key);
        if (!existing) {
            byStateName.set(key, place);
            continue;
        }
        const existingRank = TYPE_RANK[existing.placeType] || 0;
        const placeRank = TYPE_RANK[place.placeType] || 0;
        if (
            place.population > existing.population ||
            (place.population === existing.population && placeRank > existingRank)
        ) {
            byStateName.set(key, place);
        }
    }
    const places = Array.from(byStateName.values());
    places.sort((a, b) => {
        if (a.state !== b.state) return a.state.localeCompare(b.state);
        if (b.population !== a.population) return b.population - a.population;
        return a.name.localeCompare(b.name);
    });

    return places;
}

async function main() {
    const admin1Path = path.join(CACHE_DIR, "admin1CodesASCII.txt");
    const zipPath = path.join(CACHE_DIR, "NG.zip");
    const ngTxtPath = path.join(CACHE_DIR, "NG.txt");

    await downloadIfMissing(GEONAMES_ADMIN1_URL, admin1Path);
    if (!fs.existsSync(ngTxtPath)) {
        await downloadIfMissing(GEONAMES_NG_ZIP_URL, zipPath);
        extractZip(zipPath, CACHE_DIR);
    }

    console.log("Resolving South-West admin1 codes by name...");
    const adminMap = await resolveAdminCodes(admin1Path);
    for (const [code, info] of adminMap.entries()) {
        console.log(`  ${code} => ${info.state} (${info.stateCode})`);
    }

    console.log("Processing populated places from NG.txt...");
    const places = await processPlaces(ngTxtPath, adminMap);

    const counts = {};
    for (const p of places) {
        counts[p.state] = (counts[p.state] || 0) + 1;
    }

    console.log("\nPlaces count per state:");
    for (const [state, count] of Object.entries(counts)) {
        console.log(`  ${state}: ${count}`);
    }
    console.log(`  Total: ${places.length}`);

    fs.mkdirSync(path.dirname(OUTPUT_FILE), { recursive: true });
    const jsonContent = JSON.stringify(places);
    fs.writeFileSync(OUTPUT_FILE, jsonContent, "utf8");

    const bytes = Buffer.byteLength(jsonContent, "utf8");
    const mb = (bytes / (1024 * 1024)).toFixed(2);
    console.log(`\nWritten to ${OUTPUT_FILE} (${mb} MB / ${bytes} bytes)`);
}

main().catch((err) => {
    console.error("Error building South-West places dataset:", err);
    process.exit(1);
});
