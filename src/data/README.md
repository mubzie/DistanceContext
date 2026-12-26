# Data Sources & Attribution

## South-West Places Dataset (`southWestPlaces.json`)

- **Source**: [GeoNames](https://www.geonames.org/) populated places extract for Nigeria (`NG.zip` + `admin1CodesASCII.txt`).
- **License**: [Creative Commons Attribution 4.0 License (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/).
- **Export Date**: November 2026.
- **Coverage**: Filtered to populated places (cities, towns, villages, and neighbourhoods) across the six South-West Nigerian states, with one display name per normalized state/name pair:
  - Lagos (`NG-LA`)
  - Ogun (`NG-OG`)
  - Oyo (`NG-OY`)
  - Osun (`NG-OS`)
  - Ondo (`NG-ON`)
  - Ekiti (`NG-EK`)
- **Generation Script**: `scripts/build-southwest-places.mjs` (run via `npm run build:places`).
- **Name corrections**: GeoNames uses the primary name `Ogigo` for the Ogun entry (id 2327678) with `Ogijo` only in its alternate names. The build applies a small audited correction map so the app displays `Ogijo`.

## OpenStreetMap & Overpass API

- Map vector tiles, place details, and live routing data are sourced from [OpenStreetMap](https://www.openstreetmap.org/) contributors under the [Open Database License (ODbL)](https://opendatacommons.org/licenses/odbl/).
- Landmarks and routing geometry are derived from OpenStreetMap data.
