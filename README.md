# Green Taxi Atlas: NYC Green Taxi dashboard (2017–2020)

A cross-functional, multi-page, interconnected dashboard over **27.4M cleaned NYC Green taxi trips** (28.3M raw). It uses real TLC taxi-zone polygons over live web map tiles. Every number is a live SQL query that runs in your browser with DuckDB-WASM.

## Live dashboard

**https://tush95ar.github.io/nyc-green-taxi-atlas/** (GitHub Pages)

[![Executive Overview: KPI tiles, auto-generated insights and a pickup choropleth over live map tiles](docs/overview.jpg)](https://tush95ar.github.io/nyc-green-taxi-atlas/)

| Geography & Mobility | Time & Demand |
|---|---|
| [![Zone map with East Harlem North selected](docs/geo.jpg)](https://tush95ar.github.io/nyc-green-taxi-atlas/dashboard/#/geo?zone=74&boro=1) | [![Daily trend with 7-day average and hour × weekday heatmap](docs/time.jpg)](https://tush95ar.github.io/nyc-green-taxi-atlas/dashboard/#/time) |

## Run it locally

```bash
python3 serve.py
```

Open <http://localhost:8765>. You need an internet connection, because the map tiles, fonts and JS libraries load from public CDNs.

To rebuild the data from the raw CSVs (about 15 s on a laptop), first put the four Green taxi trip files (`2017_taxi_trips.csv` … `2020_taxi_trips.csv`, ~2.8 GB) in `taxi_trips/`. They're not in this repo because they exceed GitHub's file-size limit. The originals are published by the [NYC TLC](https://www.nyc.gov/site/tlc/about/tlc-trip-record-data.page).

```bash
python3 -m venv .venv && .venv/bin/pip install duckdb
.venv/bin/python pipeline/build_data.py
```

## What's where

| Path | Purpose |
|---|---|
| `taxi_trips/*.csv` (not committed), `taxi_zones.csv`, `taxi_zones_map/`, `454_calendar.csv`, `data_dictionary.csv` | Raw inputs (unchanged) |
| `pipeline/build_data.py` | DuckDB pipeline: load → apply 11 documented cleaning rules → 7 Parquet cubes + `meta.json` |
| `dashboard/` | Static site: `index.html`, `css/`, `js/` (one module per page), `data/` (cubes, zones TopoJSON) |
| `serve.py` | Local server with caching disabled |
| `INSIGHTS.md` | The headline findings, each with a deep link |
| `DASHBOARD_PROMPT.md` | The brief this was built from |

## Pages

1. **Executive Overview**: KPI tiles with YoY deltas and sparklines, hero map, auto-generated insights, monthly trend, borough bars.
2. **Geography & Mobility**: full map (9 metrics, hour-of-day animation, origin→destination flow lines, borough outlines, airports, congestion zone, zone search, 4 basemaps), borough OD matrix, intra-borough share, top corridors, top destinations, all-zones table (CSV).
3. **Time & Demand**: hour × weekday heatmap, weekday vs weekend profile, daily trend with a 7-day average and a brush-to-filter slider, calendar or 4-5-4 fiscal periods (year / quarter / month / week), YoY by week, 2020 COVID impact, daily calendar.
4. **Finance & Revenue**: fare-component waterfall, payment mix over time, revenue/mile and tip % by time of day, tip distribution, revenue by borough × year, zone economics table (CSV).
5. **Operations & Efficiency**: speed by hour × borough, zone × hour speed heatmap, net-flow (imbalance) map and bars, duration / distance / speed histograms, airport trips, store-and-forward rate.
6. **Service Mix & Policy**: street-hail pickups in restricted areas, street-hail map with the congestion zone, hail vs dispatch, vendor share, congestion surcharge, rate codes, passengers.
7. **Data Quality & Methodology**: raw vs clean by file, exclusion rules, live reconciliation checks, null rates, schema drift, cube grains, data dictionary.

## Interconnection

- **Global filters** (period, calendar/fiscal, borough, service zone, zone, hour band, weekday/weekend, payment, trip type) apply to every page and are stored in the URL. **Share view** copies a link to the exact view.
- **Click to filter**: clicking a map zone, bar, heatmap cell, month or legend series sets the matching filter. **Shift-click** a zone to compare it side by side with the current selection on every page.
- **Breadcrumb**: NYC › Borough › Zone › Hours, with one-click back-out.
- **Deep links**: KPI tiles, card titles and insights open the page that explains them, with filters kept.
- **Lens** (Executive / Operations / Finance / Policy) reorders panels, changes the default map metric and rewrites the overview narrative.

## Honest limits

Pre-aggregating 2.8 GB down to ~16 MB means each cube carries only some dimensions. When an active filter isn't a column in a panel's cube, that panel shows a **"not filtered by: …"** badge instead of silently ignoring it. The hour filter uses 3-hour bands. Drop-off, OD, weekday-hour and histogram panels are at year grain, and vendor/rate-code panels at quarter grain. The global period filter uses calendar months, while the fiscal views use exact 4-5-4 dates.

The Manhattan congestion-zone overlay is approximate: it includes Manhattan zones whose centroid lies south of 96th St.

## Sources

NYC TLC Green Taxi (LPEP) trip records · TLC taxi zones · 4-5-4 retail calendar. Basemaps: Esri World Gray Canvas / World Imagery and © OpenStreetMap contributors. Libraries: DuckDB-WASM 1.29.0, Leaflet 1.9.4, ECharts 5.5.1, topojson-client 3.1.0.
