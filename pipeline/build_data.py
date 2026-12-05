#!/usr/bin/env python3
"""
NYC Green Taxi dashboard data pipeline.

Reads the four raw trip CSVs (~2.8 GB, ~28M rows) with DuckDB, joins taxi zones and the
4-5-4 fiscal calendar, applies documented cleaning rules, and writes compact pre-aggregated
Parquet cubes + JSON metadata into dashboard/data/ for the browser (DuckDB-WASM).

Usage:
    python3 -m venv .venv && .venv/bin/pip install duckdb
    .venv/bin/python pipeline/build_data.py
"""
import json
import os
import time

import duckdb

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WORK = os.path.join(ROOT, "pipeline", "work")
OUT = os.path.join(ROOT, "dashboard", "data")
os.makedirs(WORK, exist_ok=True)
os.makedirs(OUT, exist_ok=True)

TYPES = {
    "VendorID": "INT", "lpep_pickup_datetime": "TIMESTAMP", "lpep_dropoff_datetime": "TIMESTAMP",
    "store_and_fwd_flag": "VARCHAR", "RatecodeID": "INT", "PULocationID": "INT", "DOLocationID": "INT",
    "passenger_count": "INT", "trip_distance": "DOUBLE", "fare_amount": "DOUBLE", "extra": "DOUBLE",
    "mta_tax": "DOUBLE", "tip_amount": "DOUBLE", "tolls_amount": "DOUBLE",
    "improvement_surcharge": "DOUBLE", "total_amount": "DOUBLE", "payment_type": "INT",
    "trip_type": "INT", "congestion_surcharge": "DOUBLE",
}

# Ordered cleaning rules: a row is attributed to the FIRST rule it fails.
RULES = [
    ("year_mismatch", "Pickup year differs from the file's year", "year(pu_ts) <> file_year"),
    ("bad_timestamps", "Drop-off at or before pickup", "do_ts <= pu_ts"),
    ("too_short", "Duration under 1 minute", "dur_s < 60"),
    ("too_long", "Duration over 3 hours", "dur_s > 10800"),
    ("bad_distance", "Distance <= 0 or > 100 miles", "trip_distance <= 0 OR trip_distance > 100"),
    ("too_fast", "Average speed over 80 mph", "trip_distance / (dur_s/3600.0) > 80"),
    ("negative_money", "Negative fare or total (refund/void adjustments)", "fare_amount < 0 OR total_amount < 0"),
    ("voided", "Voided trip (payment_type 6)", "payment_type = 6"),
    ("unknown_zone", "Unknown pickup/drop-off zone (264/265)", "PULocationID IN (264,265) OR DOLocationID IN (264,265) OR PULocationID IS NULL OR DOLocationID IS NULL"),
    ("bad_passengers", "Passenger count > 6", "passenger_count > 6"),
    ("extreme_fare", "Fare over $500", "fare_amount > 500"),
]

_UNUSED = """
    count(*)::INT AS n,
    round(sum(total_amount),2) AS rev,
    round(sum(fare_amount),2) AS fare,
    round(sum(extra),2) AS extra,
    round(sum(mta_tax),2) AS mta,
    round(sum(tip_amount),2) AS tip,
    round(sum(tolls_amount),2) AS tolls,
    round(sum(improvement_surcharge),2) AS imp,
    round(sum(coalesce(congestion_surcharge,0)),2) AS cong,
    round(sum(trip_distance),2) AS dist,
    round(sum(dur_s)/60.0,1) AS dur,
    sum(coalesce(passenger_count,0))::INT AS pax,
    count(*) FILTER (WHERE pay=1)::INT AS card_n,
    round(sum(tip_amount) FILTER (WHERE pay=1),2) AS card_tip,
    round(sum(fare_amount) FILTER (WHERE pay=1),2) AS card_fare
"""


def log(msg, t0=[time.time()]):
    print(f"[{time.time()-t0[0]:6.1f}s] {msg}", flush=True)


def main():
    con = duckdb.connect(os.path.join(WORK, "taxi.duckdb"))
    con.execute("SET threads TO 8")
    con.execute("SET preserve_insertion_order=false")

    # ---------------- 1. Raw load ----------------
    log("Loading raw CSVs")
    con.execute(f"""
        CREATE OR REPLACE TABLE raw AS
        SELECT *, regexp_extract(filename, '(\\d{{4}})_taxi', 1)::INT AS file_year
        FROM read_csv('{ROOT}/taxi_trips/*.csv', union_by_name=true, filename=true,
                      header=true, types={TYPES})
    """)
    con.execute(f"CREATE OR REPLACE TABLE zones AS SELECT * FROM read_csv('{ROOT}/taxi_zones.csv', header=true)")
    con.execute(f"CREATE OR REPLACE TABLE cal AS SELECT * FROM read_csv('{ROOT}/454_calendar.csv', header=true)")

    # ---------------- 2. Flag + derive ----------------
    log("Deriving fields and applying rules")
    case = "CASE " + " ".join(f"WHEN {cond} THEN '{key}'" for key, _, cond in RULES) + " ELSE NULL END"
    con.execute(f"""
        CREATE OR REPLACE TABLE flagged AS
        WITH b AS (
            SELECT *, lpep_pickup_datetime AS pu_ts, lpep_dropoff_datetime AS do_ts,
                   date_diff('second', lpep_pickup_datetime, lpep_dropoff_datetime) AS dur_s
            FROM raw
        )
        SELECT *, {case} AS excl_rule FROM b
    """)

    # Data-quality summary
    dq_rows = con.execute("""
        SELECT file_year, coalesce(excl_rule,'kept') r, count(*) FROM flagged GROUP BY ALL ORDER BY 1,2
    """).fetchall()
    nulls = con.execute("""
        SELECT file_year, count(*) n,
          count(*) FILTER (WHERE VendorID IS NULL) vendor,
          count(*) FILTER (WHERE RatecodeID IS NULL) ratecode,
          count(*) FILTER (WHERE passenger_count IS NULL) passenger_count,
          count(*) FILTER (WHERE payment_type IS NULL) payment_type,
          count(*) FILTER (WHERE trip_type IS NULL) trip_type,
          count(*) FILTER (WHERE store_and_fwd_flag IS NULL) store_and_fwd_flag,
          count(*) FILTER (WHERE congestion_surcharge IS NULL) congestion_surcharge
        FROM raw GROUP BY 1 ORDER BY 1
    """).fetchall()

    log("Building clean table")
    con.execute("""
        CREATE OR REPLACE TABLE clean AS
        SELECT
            pu_ts::DATE AS d,
            (year(pu_ts)*100 + month(pu_ts))::INT AS ym,
            year(pu_ts)::SMALLINT AS yr,
            hour(pu_ts)::TINYINT AS hr,
            isodow(pu_ts)::TINYINT AS dow,                -- 1=Mon … 7=Sun
            PULocationID::SMALLINT AS pu,
            DOLocationID::SMALLINT AS dz,
            coalesce(VendorID,0)::TINYINT AS vendor,      -- 0 = unknown
            CASE WHEN payment_type IN (1,2) THEN payment_type ELSE (CASE WHEN payment_type IS NULL THEN 0 ELSE 3 END) END::TINYINT AS pay,
                                                           -- 1 card, 2 cash, 3 no-charge/dispute/unknown code, 0 missing
            coalesce(trip_type,0)::TINYINT AS tt,         -- 1 street-hail, 2 dispatch, 0 unknown
            CASE WHEN RatecodeID=1 THEN 1 WHEN RatecodeID IN (2,3) THEN 2 WHEN RatecodeID=4 THEN 3
                 WHEN RatecodeID=5 THEN 4 WHEN RatecodeID IS NULL THEN 0 ELSE 5 END::TINYINT AS rate,
                                                           -- 1 std, 2 JFK/Newark, 3 Nassau/Westch., 4 negotiated, 5 other, 0 unknown
            (store_and_fwd_flag='Y') AS saf,
            trip_distance, fare_amount, extra, mta_tax, tip_amount, tolls_amount,
            improvement_surcharge, total_amount, congestion_surcharge, passenger_count, dur_s
        FROM flagged WHERE excl_rule IS NULL
    """)
    total_clean = con.execute("SELECT count(*) FROM clean").fetchone()[0]
    log(f"Clean rows: {total_clean:,}")

    # Fast lookups for zone attributes
    con.execute("""
        CREATE OR REPLACE TABLE zb AS SELECT LocationID::SMALLINT id,
          CASE Borough WHEN 'Manhattan' THEN 1 WHEN 'Brooklyn' THEN 2 WHEN 'Queens' THEN 3
               WHEN 'Bronx' THEN 4 WHEN 'Staten Island' THEN 5 WHEN 'EWR' THEN 6 ELSE 0 END::TINYINT boro
        FROM zones
    """)

    def write(name, sql, order):
        path = os.path.join(OUT, f"{name}.parquet")
        con.execute(f"COPY ({sql} ORDER BY {order}) TO '{path}' (FORMAT parquet, COMPRESSION zstd, ROW_GROUP_SIZE 200000)")
        rows = con.execute(f"SELECT count(*) FROM '{path}'").fetchone()[0]
        log(f"  {name}: {rows:,} rows, {os.path.getsize(path)/1e6:.2f} MB")

    log("Writing cubes")
    # Money in cents and distance in 1/100 mile as integers: compresses far better than doubles.
    M_FULL = """
        count(*)::INT AS n,
        round(sum(total_amount)*100)::BIGINT AS rev,
        round(sum(fare_amount)*100)::BIGINT AS fare,
        round(sum(extra)*100)::BIGINT AS extra,
        round(sum(mta_tax)*100)::BIGINT AS mta,
        round(sum(tip_amount)*100)::BIGINT AS tip,
        round(sum(tolls_amount)*100)::BIGINT AS tolls,
        round(sum(improvement_surcharge)*100)::BIGINT AS imp,
        round(sum(coalesce(congestion_surcharge,0))*100)::BIGINT AS cong,
        round(sum(trip_distance)*100)::BIGINT AS dist,
        round(sum(dur_s)/60.0)::BIGINT AS dur,
        sum(coalesce(passenger_count,0))::INT AS pax,
        count(*) FILTER (WHERE pay=1)::INT AS card_n,
        coalesce(round(sum(tip_amount) FILTER (WHERE pay=1)*100),0)::BIGINT AS card_tip,
        coalesce(round(sum(fare_amount) FILTER (WHERE pay=1)*100),0)::BIGINT AS card_fare
    """
    M_LITE = """
        count(*)::INT AS n,
        round(sum(total_amount)*100)::BIGINT AS rev,
        round(sum(trip_distance)*100)::BIGINT AS dist,
        round(sum(dur_s)/60.0)::BIGINT AS dur
    """
    M_MAIN = """
        count(*)::INT AS n,
        round(sum(total_amount)*100)::BIGINT AS rev,
        round(sum(tip_amount)*100)::BIGINT AS tip,
        round(sum(trip_distance)*100)::BIGINT AS dist,
        round(sum(dur_s)/60.0)::BIGINT AS dur,
        count(*) FILTER (WHERE pay=1)::INT AS card_n,
        coalesce(round(sum(tip_amount) FILTER (WHERE pay=1)*100),0)::BIGINT AS card_tip,
        coalesce(round(sum(fare_amount) FILTER (WHERE pay=1)*100),0)::BIGINT AS card_fare
    """
    # Main cube — month × pickup zone × 3-hour band (hb 0..7) × weekend flag × payment × trip type.
    write("cube_main", f"SELECT ym, pu, (hr//3)::TINYINT hb, (dow>5)::TINYINT wk, pay, tt, {M_MAIN} FROM clean GROUP BY ALL",
          "pu, ym, hb")
    # Finance cube — month × pickup zone × payment × trip type, with every fare component.
    write("cube_fin", f"SELECT ym, pu, pay, tt, {M_FULL} FROM clean GROUP BY ALL", "pu, ym")
    # Weekday cube — year × pickup zone × hour × day-of-week × payment × trip type (heatmaps, speed).
    write("cube_dow", """SELECT yr, pu, hr, dow, pay, tt, count(*)::INT n, round(sum(trip_distance)*100)::BIGINT dist,
               round(sum(dur_s)/60.0)::BIGINT dur FROM clean GROUP BY ALL""", "pu, yr, hr")
    # Daily cube — date × pickup zone (trend, calendar, fiscal views).
    write("cube_daily", f"""SELECT d, pu, count(*)::INT n, round(sum(total_amount)*100)::BIGINT rev,
               coalesce(round(sum(tip_amount) FILTER (WHERE pay=1)*100),0)::BIGINT card_tip,
               coalesce(round(sum(fare_amount) FILTER (WHERE pay=1)*100),0)::BIGINT card_fare
        FROM clean GROUP BY ALL""", "d, pu")
    # OD cube — year × pickup zone × dropoff zone × payment × trip type.
    write("cube_od", f"SELECT yr, pu, dz, pay, tt, {M_LITE} FROM clean GROUP BY ALL", "pu, yr, dz")
    # Service mix cube (quarterly) — vendor, rate code, store-and-forward, passenger count.
    write("cube_mix", """
        SELECT (yr*10 + quarter(d))::SMALLINT yq, pu, pay, tt, vendor, rate, saf::TINYINT saf, least(coalesce(passenger_count,-1),6)::TINYINT pc,
               count(*)::INT n, round(sum(total_amount)*100)::BIGINT rev, round(sum(tolls_amount)*100)::BIGINT tolls,
               round(sum(coalesce(congestion_surcharge,0))*100)::BIGINT cong, round(sum(trip_distance)*100)::BIGINT dist
        FROM clean GROUP BY ALL""", "pu, yq")
    # Distribution cube — histograms of distance, duration, fare, speed, tip %.
    write("cube_dist", """
        WITH b AS (
            SELECT yr, zb.boro, pay, tt,
              least(floor(trip_distance*2)/2, 30)::FLOAT AS b_dist,
              least(floor(dur_s/60/2)*2, 90)::FLOAT AS b_dur,
              least(floor(fare_amount/2.5)*2.5, 100)::FLOAT AS b_fare,
              least(floor(trip_distance/(dur_s/3600.0)), 60)::FLOAT AS b_speed,
              CASE WHEN pay=1 AND fare_amount>0 THEN least(floor(tip_amount/fare_amount*100/2.5)*2.5, 50) END::FLOAT AS b_tip
            FROM clean JOIN zb ON zb.id = clean.pu
        )
        SELECT 'dist' k, yr, boro, pay, tt, b_dist v, count(*)::INT n FROM b GROUP BY ALL
        UNION ALL SELECT 'dur', yr, boro, pay, tt, b_dur, count(*) FROM b GROUP BY ALL
        UNION ALL SELECT 'fare', yr, boro, pay, tt, b_fare, count(*) FROM b GROUP BY ALL
        UNION ALL SELECT 'speed', yr, boro, pay, tt, b_speed, count(*) FROM b GROUP BY ALL
        UNION ALL SELECT 'tip', yr, boro, pay, tt, b_tip, count(*) FROM b WHERE b_tip IS NOT NULL GROUP BY ALL
    """, "k, yr")

    # Calendar (fiscal) — copy as parquet so the browser can join.
    write("calendar", """
        SELECT Date::DATE d, FiscalYear fy, FiscalQuarter fq, FiscalMonthNumber fm, FiscalWeekOfYear fw,
               FiscalMonthName fmn, DayName dn FROM cal""", "d")

    # ---------------- 3. Metadata JSON ----------------
    log("Writing metadata")
    zones = con.execute("SELECT LocationID, Borough, Zone, service_zone FROM zones ORDER BY 1").fetchall()
    import csv
    with open(os.path.join(ROOT, "data_dictionary.csv"), encoding="utf-8", errors="replace") as fh:
        dd = [(r[0].lstrip("\ufeff"), r[1]) for r in list(csv.reader(fh))[1:]]
    raw_by_year = {}
    for fy, r, c in dq_rows:
        raw_by_year.setdefault(fy, {})[r] = c
    schema = {}
    for f in sorted(os.listdir(os.path.join(ROOT, "taxi_trips"))):
        with open(os.path.join(ROOT, "taxi_trips", f), encoding="utf-8") as fh:
            schema[f[:4]] = fh.readline().strip().split(",")
    meta = {
        "generated": time.strftime("%Y-%m-%d %H:%M"),
        "total_raw": sum(sum(v.values()) for v in raw_by_year.values()),
        "total_clean": total_clean,
        "rules": [{"key": k, "label": l, "sql": c} for k, l, c in RULES],
        "dq_by_year": raw_by_year,
        "nulls": [dict(zip(["year", "n", "VendorID", "RatecodeID", "passenger_count", "payment_type",
                            "trip_type", "store_and_fwd_flag", "congestion_surcharge"], r)) for r in nulls],
        "schema": schema,
        "zones": [{"id": z[0], "borough": z[1], "zone": z[2], "service_zone": z[3]} for z in zones],
        "dictionary": [{"field": a, "description": (b or "").replace("�", '"')} for a, b in dd],
        "month_range": con.execute("SELECT min(ym), max(ym) FROM clean").fetchone(),
    }
    with open(os.path.join(OUT, "meta.json"), "w") as fh:
        json.dump(meta, fh, default=str)
    log("Done")


if __name__ == "__main__":
    main()
