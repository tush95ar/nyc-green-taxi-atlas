# Green Taxi Atlas: headline findings

Computed from 27,372,489 cleaned NYC Green taxi trips (Jan 2017 – Dec 2020). Each link opens the dashboard view that shows the finding, with filters applied. Links open the live dashboard (or swap the host for `http://localhost:8765/` when running locally).

1. **Green taxi demand was falling before COVID.** Trips fell from 11.40M in 2017 to 8.56M in 2018 and 5.78M in 2019, about 29% a year. Over the same years, app-based ride-hail services were growing.
   → [Time & Demand](https://tush95ar.github.io/nyc-green-taxi-atlas/dashboard/#/time) · [Monthly trend](https://tush95ar.github.io/nyc-green-taxi-atlas/dashboard/#/overview)

2. **COVID-19 erased 93% of trips.** April 2020 had 32,982 trips, against 496,324 in April 2019. Weekly volume stayed 70–80% below 2019 for the rest of the year.
   → [2020 COVID impact](https://tush95ar.github.io/nyc-green-taxi-atlas/dashboard/#/time?y0=202001&y1=202012)

3. **Upper Manhattan is the system's centre of gravity.** East Harlem North (6.8% of pickups), East Harlem South (5.8%) and Central Harlem (5.7%) lead all 263 zones. By borough, Manhattan, Brooklyn and Queens each take about a third of pickups (33% / 32% / 29%), while the Bronx has 5%.
   → [East Harlem North](https://tush95ar.github.io/nyc-green-taxi-atlas/dashboard/#/geo?boro=1&zone=74)

4. **Riders leave Harlem and don't come back by Green taxi.** East Harlem South (−944k), East Harlem North (−889k) and Central Harlem (−720k) send far more trips than they receive. Upper West Side North (+385k), Upper East Side North (+335k) and LaGuardia (+308k) absorb them, and drivers dropping off there have no return fare.
   → [Imbalance map](https://tush95ar.github.io/nyc-green-taxi-atlas/dashboard/#/ops) · [Net-flow choropleth](https://tush95ar.github.io/nyc-green-taxi-atlas/dashboard/#/geo?metric=net)

5. **The Friday evening rush is the busiest hour of the week.** Fridays 18:00–19:00 are the peak slot (320k trips). Weekday traffic is slowest at 17:00 (10.2 mph) and fastest at 05:00 (21.2 mph), so the same trip takes about twice as long at rush hour.
   → [Hour × weekday heatmap](https://tush95ar.github.io/nyc-green-taxi-atlas/dashboard/#/time) · [Speed by hour](https://tush95ar.github.io/nyc-green-taxi-atlas/dashboard/#/ops)

6. **Tipping varies sharply by borough, and a quarter of card riders tip nothing.** Card tips average 17.1% of fare in Manhattan and 14.0% in Brooklyn and Queens, but only 3.8% in the Bronx. 26% of card trips record a $0 tip.
   → [Tip analysis](https://tush95ar.github.io/nyc-green-taxi-atlas/dashboard/#/finance)

7. **Card share collapsed in 2020 as "unknown payment" records appeared.** Card payments rose from 50.7% of trips (2017) to 57.3% (2018), then fell to 37.1% in 2020. Most of that drop comes from late-2019/2020 records with no payment, vendor or trip-type codes. That is a data-feed change, not necessarily rider behaviour.
   → [Payment mix](https://tush95ar.github.io/nyc-green-taxi-atlas/dashboard/#/finance) · [Data Quality](https://tush95ar.github.io/nyc-green-taxi-atlas/dashboard/#/quality)

8. **Average fares climbed while trips shrank.** The average total per trip rose from $14.20 (2017) to $20.14 (2020). The drivers were the congestion surcharge (avg $0.44/trip and $2.59M collected since Feb 2019), longer trips, and faster 2020 roads (14.9 mph vs 12.6 mph in 2017).
   → [Fare waterfall](https://tush95ar.github.io/nyc-green-taxi-atlas/dashboard/#/finance) · [Congestion surcharge](https://tush95ar.github.io/nyc-green-taxi-atlas/dashboard/#/mix)

9. **Street-hail pickups inside the Yellow Zone and airports are rare but rising.** As a share of street-hail pickups, they went from 1.6% (2017) to 2.8% (2020).
   → [Service Mix & Policy](https://tush95ar.github.io/nyc-green-taxi-atlas/dashboard/#/mix?lens=policy)

10. **COVID cost about 2.5M Green taxi trips in 2020 even after allowing for the decline.** If 2020 had followed the 2017–2019 weekly pattern on its pre-COVID trend (−28.7% a year), it would have had about 4.2M trips, but it had 1.7M. From the week of 16 March onward, 79% of the expected trips never happened.
   → [2020: expected vs actual](https://tush95ar.github.io/nyc-green-taxi-atlas/dashboard/#/time)

11. **Rain barely moves Green taxi demand, but snow and freezing days do.** Against a typical day (same weekday, same month), rainy days of any intensity sit within about 1% of normal. Days with 1 cm+ of snowfall average 13% fewer trips, and days that stay below 0°C average 8% fewer (2017 – Feb 2020, NOAA Central Park).
   → [Rain, snow and demand](https://tush95ar.github.io/nyc-green-taxi-atlas/dashboard/#/time?lens=ops)
