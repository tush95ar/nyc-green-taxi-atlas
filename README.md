# Green Taxi Atlas: NYC Green Taxi dashboard (2017–2020)

A cross-functional, multi-page, interconnected dashboard over **27.4M cleaned NYC Green taxi trips** (28.3M raw). It uses real TLC taxi-zone polygons over live web map tiles. Every number is a live SQL query that runs in your browser with DuckDB-WASM.

## Live dashboard

**https://tush95ar.github.io/nyc-green-taxi-atlas/** (GitHub Pages)

[![Executive Overview: KPI tiles, auto-generated insights and a pickup choropleth over live map tiles](docs/overview.jpg)](https://tush95ar.github.io/nyc-green-taxi-atlas/)

| Geography & Mobility | Time & Demand | Zone profile |
|---|---|---|
| [![Zone map with East Harlem North selected](docs/geo.jpg)](https://tush95ar.github.io/nyc-green-taxi-atlas/dashboard/#/geo?zone=74&boro=1) | [![Daily trend with 7-day average and hour × weekday heatmap](docs/time.jpg)](https://tush95ar.github.io/nyc-green-taxi-atlas/dashboard/#/time) | [![Zone profile drawer for East Harlem North](docs/profile.jpg)](https://tush95ar.github.io/nyc-green-taxi-atlas/dashboard/#/overview?zone=74&boro=1&prof=74) |

## Run it locally

```bash
python3 serve.py
```

Open <http://localhost:8765>. You need an internet connection, because the map tiles, fonts and JS libraries load from public CDNs.

To rebuild the data from the raw CSVs (about 15 s on a laptop), first put the four Green taxi trip files (`2017_taxi_trips.csv` … `2020_taxi_trips.csv`, ~2.8 GB) in `taxi_trips/`. They're not in this repo because they exceed GitHub's file-size limit. The originals are published by the [NYC TLC](https://www.nyc.gov/site/tlc/about/tlc-trip-record-data.page).

```bash
python3 -m venv .venv && .venv/bin/pip install duckdb
.venv/bin/python pipeline/build_data.py
.venv/bin/python pipeline/build_weather.py   # NOAA Central Park daily weather (downloads ~18 MB)
```

## Tests and screenshots

```bash
node tools/smoke.mjs        # loads 24 page/filter/compare/profile combinations in headless Chrome
node tools/shoot.mjs        # refreshes docs/*.jpg
```

Both need Node 22+ and Google Chrome (set `CHROME_PATH` if it isn't in the usual place), plus `python3 serve.py` running. On every push to `main`, the GitHub Action in `.github/workflows/pages.yml` runs the smoke test and deploys to Pages only if it passes.

## What's where

| Path | Purpose |
|---|---|
| `taxi_trips/*.csv` (not committed), `taxi_zones.csv`, `taxi_zones_map/`, `454_calendar.csv`, `data_dictionary.csv` | Raw inputs (unchanged) |
| `pipeline/build_data.py` | DuckDB pipeline: load → apply 11 documented cleaning rules → 7 Parquet cubes + `meta.json` |
| `pipeline/build_weather.py` | Daily NOAA GHCN weather for Central Park → `weather.parquet` |
| `dashboard/` | Static site: `index.html`, `css/`, `js/` (one module per page, plus `profile.js` for the zone drawer), `data/` (cubes, weather, zones TopoJSON) |
| `tools/` | `smoke.mjs` (headless smoke test), `shoot.mjs` (screenshots), `cdp.mjs` (tiny Chrome driver, no npm install) |
| `serve.py` | Local server with caching disabled |
| `INSIGHTS.md` | The headline findings, each with a deep link |
| `DASHBOARD_PROMPT.md` | The brief this was built from |

## Pages

1. **Executive Overview**: KPI tiles with sparklines and a change you choose (year over year, previous period, or first vs last year; *Auto* picks the first one that's possible), hero map, auto-generated insights, monthly trend, borough bars.
2. **Geography & Mobility**: full map (9 metrics, hour-of-day animation, origin→destination flow lines, borough outlines, airports, congestion zone, zone search, 4 basemaps), borough OD matrix, intra-borough share, top corridors, top destinations, all-zones table (CSV).
3. **Time & Demand**: hour × weekday heatmap, weekday vs weekend profile, daily trend with a 7-day average and a brush-to-filter slider, calendar or 4-5-4 fiscal periods (year / quarter / month / week), YoY by week, **2020 expected vs actual** (2017–19 seasonality on the pre-COVID trend), 2020 COVID impact, daily calendar, and **rain / snow / temperature vs demand** (NOAA Central Park).
4. **Finance & Revenue**: fare-component waterfall, payment mix over time, revenue/mile and tip % by time of day, tip distribution, revenue by borough × year, zone economics table (CSV).
5. **Operations & Efficiency**: speed by hour × borough, zone × hour speed heatmap, net-flow (imbalance) map and bars, duration / distance / speed histograms, airport trips, store-and-forward rate.
6. **Service Mix & Policy**: street-hail pickups in restricted areas, street-hail map with the congestion zone, hail vs dispatch, vendor share, congestion surcharge, rate codes, passengers.
7. **Data Quality & Methodology**: raw vs clean by file, exclusion rules, live reconciliation checks, null rates, schema drift, cube grains, data dictionary.

## Interconnection

- **Global filters** (period, calendar/fiscal, borough, service zone, zone, hour band, weekday/weekend, payment, trip type) apply to every page and are stored in the URL. **Share view** copies a link to the exact view.
- **Filter chips**: every active filter shows as a removable chip; the full filter panel folds away (☰ Filters) and remembers its state.
- **Click to filter**: clicking a map zone, bar, heatmap cell, month or legend series sets the matching filter.
- **Compare** (⇆) a zone, a borough or another period with the current view. A KPI strip appears on every page, and the key charts (monthly trend, borough bars, daily trend, hourly profile, revenue/mile and tip by hour, histograms) draw both sides. Zone-vs-area lines are indexed so they share one axis. Shift-click a zone on any map as a shortcut.
- **Zone profile**: select a zone and open its profile for rank, key numbers vs its borough and NYC, monthly trend, hour × weekday pattern, top destinations and origins, and payment mix in one drawer.
- **Every chart exports**: ⇩ PNG, ⇩ CSV, and ▦ Table (the numbers behind the chart, also the keyboard and screen-reader route into maps).
- **Breadcrumb**: NYC › Borough › Zone › Hours, with one-click back-out.
- **Deep links**: KPI tiles, card titles and insights open the page that explains them, with filters kept.
- **Lens** (Executive / Operations / Finance / Policy) reorders panels, changes the default map metric and rewrites the overview narrative.

## Honest limits

Pre-aggregating 2.8 GB down to ~16 MB means each cube carries only some dimensions. When an active filter isn't a column in a panel's cube, that panel shows a **"not filtered by: …"** badge instead of silently ignoring it. The hour filter uses 3-hour bands. Drop-off, OD, weekday-hour and histogram panels are at year grain, and vendor/rate-code panels at quarter grain. In Fiscal mode the period filter picks fiscal months: daily panels use the exact 4-5-4 dates, monthly cubes use the matching calendar months (badged). Pages load only the cubes they use, so the first view fetches about 6 MB rather than all 16 MB.

Weather effects compare each day with the median day for the same weekday and month, and stop at February 2020 because COVID dwarfs everything after it. The 2020 expectation is a simple model (seasonal index × log-linear trend), not a forecast.

The Manhattan congestion-zone overlay is approximate: it includes Manhattan zones whose centroid lies south of 96th St.

## Sources

NYC TLC Green Taxi (LPEP) trip records · TLC taxi zones · 4-5-4 retail calendar · NOAA GHCN-Daily (station USW00094728, Central Park). Basemaps: Esri World Gray Canvas / World Imagery and © OpenStreetMap contributors. Libraries: DuckDB-WASM 1.29.0, Leaflet 1.9.4, ECharts 5.5.1, topojson-client 3.1.0.
