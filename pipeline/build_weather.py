#!/usr/bin/env python3
"""
Daily weather for the dashboard: NOAA GHCN-Daily, station USW00094728 (NY City Central Park).

Downloads the station's public CSV (no key needed), keeps 2017-2020 and writes
dashboard/data/weather.parquet with one row per day:
    d (DATE), prcp_mm, snow_mm, snwd_mm, tmax_c, tmin_c
GHCN-D stores precipitation and temperature in tenths (of mm / of °C); snow is in whole mm.

Usage:
    .venv/bin/python pipeline/build_weather.py
"""
import os
import urllib.request

import duckdb

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WORK = os.path.join(ROOT, "pipeline", "work")
OUT = os.path.join(ROOT, "dashboard", "data", "weather.parquet")
URL = "https://www.ncei.noaa.gov/data/global-historical-climatology-network-daily/access/USW00094728.csv"


def main():
    os.makedirs(WORK, exist_ok=True)
    src = os.path.join(WORK, "USW00094728.csv")
    if not os.path.exists(src):
        print("Downloading", URL)
        urllib.request.urlretrieve(URL, src)
    con = duckdb.connect()
    con.execute(f"""
        COPY (
            SELECT "DATE"::DATE AS d,
                   round(try_cast(trim(PRCP) AS DOUBLE) / 10, 1) AS prcp_mm,
                   try_cast(trim(SNOW) AS DOUBLE) AS snow_mm,
                   try_cast(trim(SNWD) AS DOUBLE) AS snwd_mm,
                   round(try_cast(trim(TMAX) AS DOUBLE) / 10, 1) AS tmax_c,
                   round(try_cast(trim(TMIN) AS DOUBLE) / 10, 1) AS tmin_c
            FROM read_csv('{src}', header=true, all_varchar=true)
            WHERE "DATE" BETWEEN '2017-01-01' AND '2020-12-31'
            ORDER BY d
        ) TO '{OUT}' (FORMAT parquet, COMPRESSION zstd)
    """)
    n, miss = con.execute(f"SELECT count(*), count(*) FILTER (WHERE prcp_mm IS NULL OR tmax_c IS NULL) FROM '{OUT}'").fetchone()
    print(f"weather.parquet: {n} days ({miss} with a missing value), {os.path.getsize(OUT)/1e3:.1f} kB")


if __name__ == "__main__":
    main()
