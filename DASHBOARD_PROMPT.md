# Prompt — NYC Green Taxi Cross-Functional Dashboard

Copy everything below the line into Claude (or any coding agent) with this folder attached.

---

## ROLE
You are a senior analytics engineer and data-viz designer. Build a **detailed, cross-functional,
multi-layered, multi-page, interconnected analytics dashboard** from the NYC Green Taxi dataset in
`/Users/tushardas/Downloads/NYC_Taxi_Trips/`. Every number must come from these files — no mock,
sample-invented, or random values anywhere.

## THE DATA (already on disk — inspect before building)
| File | What it is |
|---|---|
| `taxi_trips/2017_taxi_trips.csv` (1.1 GB), `2018_…` (0.87 GB), `2019_…` (0.61 GB), `2020_…` (0.17 GB) | NYC **Green taxi (LPEP)** trip records, ~2.8 GB total. Columns: VendorID, lpep_pickup_datetime, lpep_dropoff_datetime, store_and_fwd_flag, RatecodeID, PULocationID, DOLocationID, passenger_count, trip_distance, fare_amount, extra, mta_tax, tip_amount, tolls_amount, improvement_surcharge, total_amount, payment_type, trip_type. **`congestion_surcharge` exists only in 2019–2020** — treat as 0/null for 2017–2018 and say so. |
| `taxi_zones.csv` | 265 rows: LocationID → Borough, Zone, service_zone (Boro Zone / Yellow Zone / Airports / EWR). |
| `taxi_zones_map/taxi_zones_map.json` | **TopoJSON**, WGS84 lon/lat, object name `geo_export_75c01026-e0c1-44fb-9ca0-4fe340029f45`, 263 zone polygons. Properties: `location_i` (= LocationID), `zone`, `borough`, `shape_area`, `shape_leng`. Shapefile copy in `taxi_zones_map_shapefiles/`. |
| `454_calendar.csv` | Retail **4-5-4 fiscal calendar** 2017-02-05 → 2021-01-30: Date, FiscalYear, FiscalQuarter, FiscalMonthNumber, FiscalMonthOfQuarter, FiscalWeekOfYear, DayOfWeek, FiscalMonthName, FiscalMonthYear, FiscalQuarterYear, DayOfMonthNumber, DayName. Fiscal year starts in February. |
| `data_dictionary.csv` | Field definitions and code meanings (RatecodeID, payment_type, trip_type, VendorID). Use it to label every code in the UI. |

## STEP 1 — DATA PIPELINE (Python + DuckDB, reproducible)
- Read all four CSVs with DuckDB (`read_csv_auto`, `union_by_name=true`) — do **not** load 2.8 GB into pandas.
- Join the trips to `taxi_zones.csv` on PU/DO LocationID, and to `454_calendar.csv` on the pickup date (dates outside the calendar fall into an "Out of fiscal range" bucket; report how many).
- Derived fields: duration_min, speed_mph, tip_pct (credit-card trips only, since cash tips aren't recorded), fare_per_mile, hour, weekday, is_weekend, airport_trip (RatecodeID 2/3 or PU/DO in Airports/EWR), intra- vs inter-borough.
- Cleaning rules, each counted and shown on the Data Quality page: pickup year outside the file's year, dropoff ≤ pickup, duration < 1 min or > 3 h, distance ≤ 0 or > 100 mi, speed > 80 mph, negative fare/total, passenger_count 0 or > 6, unknown zones 264/265, payment_type 6 (voided).
- Output **pre-aggregated** compact files (JSON or Parquet, total < 15 MB) to `dashboard/data/`:
  zone × month, zone × hour × weekday, OD pairs (top 2,000 + "other"), daily series, fiscal week/month/quarter rollups,
  payment/rate-code/trip-type mixes, fare-component sums, distribution histograms, data-quality counts.
- Save the script as `pipeline/build_data.py`, and write a `README.md` with the run instructions.

## STEP 2 — REAL MAPS (non-negotiable)
- Use **Leaflet** (or MapLibre GL) with **live internet basemap tiles**: CARTO Positron (light) and CARTO Dark Matter (dark), with OpenStreetMap standard as a third option, switching with the theme. Include the proper © OpenStreetMap / © CARTO attribution.
- Convert the local TopoJSON to GeoJSON in the browser with `topojson-client` and draw the **real 263 zone polygons** over the tiles, joined on `location_i`. No schematic, hand-drawn, or placeholder maps.
- Map layers, each toggleable in a layer control:
  1. **Choropleth**: pickups, dropoffs, net flow (pickups − dropoffs), avg fare, tip %, avg speed, revenue/mile (metric picker, quantile legend)
  2. **OD flow lines**: zone centroid → centroid curves for the top-N pairs, width = volume, direction arrows
  3. **Hour animation**: a 0–23 h time slider with play/pause that recolors the choropleth
  4. **Borough outlines** dissolved from the zones, plus airport markers (JFK, LGA, EWR) and a Manhattan "south of 96th St" congestion-zone overlay
  5. **Zone search box** that flies to the zone and selects it

## STEP 3 — PAGES (shared top nav; filters persist across pages through URL state)
1. **Executive Overview**: KPI tiles (trips, gross revenue, avg fare, avg tip %, avg duration, avg distance) with YoY and fiscal-period deltas and sparklines; a hero map; 5–7 auto-generated plain-language insights.
2. **Geography & Mobility**: the full multi-layer map; Borough → Zone drilldown; OD matrix (borough heat matrix + zone chord diagram); top corridors table; intra- vs inter-borough share.
3. **Time & Demand**: hour × weekday heatmap; daily trend with 7-day moving average; calendar view; **4-5-4 fiscal views** (FY / quarter / month / week toggle vs calendar dates); year-over-year overlay on aligned fiscal weeks; a **2020 COVID impact** panel (Mar–Apr 2020 collapse and recovery).
4. **Finance & Revenue**: fare-component waterfall (fare, extra, MTA tax, tolls, improvement surcharge, congestion surcharge, tips → total); payment-type mix over time; revenue per mile and per minute by zone and hour; tip % by zone, hour, and distance band.
5. **Operations & Efficiency**: speed by zone × hour; duration and distance distributions; pickup/dropoff imbalance (where cars accumulate or run short); airport and rate-code trips; store-and-forward rate by vendor.
6. **Service Mix & Policy**: street-hail vs dispatch (trip_type); Boro Zone vs Yellow Zone pickups (Green taxi service-area compliance); vendor share; rate-code mix; congestion-surcharge impact in 2019–2020.
7. **Data Quality & Methodology**: raw vs clean row counts per year, every exclusion rule with counts and %, null rates per column, schema differences between years, the data dictionary rendered as a table, and the sources.

## STEP 4 — INTERCONNECTION (the core requirement)
- **Global filter bar**: date range (calendar *or* fiscal), year, borough, zone, service_zone, payment type, rate code, trip type, hour range, weekday/weekend.
- **Cross-filtering everywhere**: clicking a zone on any map filters every chart on every page, brushing a time chart filters the maps, and clicking a bar, slice, or legend item cross-highlights all views.
- **Breadcrumb drill path** (NYC → Borough → Zone → Hour), with one-click back-out and a "clear all" control.
- **Deep links**: each KPI tile and chart title links to the page that explains it, with the current filters applied. The full state is encoded in the URL so any view can be shared.
- A **compare mode**: pick two zones, boroughs, or periods and see them side by side on every page.

## STEP 5 — LAYERS OF DEPTH
Every view works at three levels:
**L1** headline KPI → **L2** breakdown chart by dimension → **L3** detail (sortable, searchable zone/OD table with CSV export, and rich tooltips on every mark).

## STEP 6 — CROSS-FUNCTIONAL LENSES
A **Lens** switcher (Executive · Operations · Finance · Policy/Planning) reorders panels, changes the default metric, and rewrites the narrative text for each audience. It does not change the underlying data.

## DESIGN
- Clean and modern, WCAG AA contrast, colorblind-safe palettes, full keyboard navigation.
- Light and dark mode, with the map tiles switching too. Responsive to phone width with no horizontal scroll.
- Consistent formatting ($1.2M, 12.3k, 18.4%), units on every axis, the source and the active filters in the footer of each page.
- Loading skeletons, empty states, and a clear message when filters return no data.

## TECH
- A static site in `dashboard/` (HTML + ES modules, no build step required), served locally with `python3 -m http.server`.
- Libraries from a CDN with **pinned exact versions**: Leaflet, topojson-client, ECharts (or D3), and optionally DuckDB-WASM for ad-hoc querying of the aggregates.
- Keep the shipped payload under 15 MB, and never ship raw trip rows to the browser.

## DELIVERABLES
1. `pipeline/build_data.py` + `README.md`
2. `dashboard/` with all 7 pages
3. `INSIGHTS.md`: the 5–7 most notable findings, each with its number and a deep link to the view that shows it

## ACCEPTANCE CHECKS
- Every total reconciles: the sum of the zone aggregates equals the clean trip count on the Data Quality page.
- The maps render live CARTO/OSM tiles and exactly 263 real zone polygons from `taxi_zones_map.json`.
- Clicking a zone on the Geography page visibly updates the charts on the Overview, Time, Finance, Operations, and Service Mix pages.
- The fiscal (4-5-4) and calendar views both work, and 2017 Jan 1–Feb 4 (before the fiscal calendar starts) is handled explicitly.
- Works in current Chrome, Safari, and Firefox, on desktop and mobile.
