# Tiny Runways

A miniature, tilt-shift model of three airports with real aircraft on it:

- **HYD**: Rajiv Gandhi International, Hyderabad (Shamshabad)
- **LHR**: London Heathrow
- **DFW**: Dallas/Fort Worth International

**Live site: https://shaikbasha1437.github.io/tiny-runways/**

![Heathrow as a tilt-shift diorama with labelled aircraft](docs/screenshot.png)

Inspired by [Tiny SFO](https://tinysfo.com) by Eliot Hertenstein. This is an independent implementation of the same idea for other airports. No code or artwork from that site is used.

## What you see

- The runways, taxiways, aprons, terminals, roads, water and woods from OpenStreetMap, laid out at true scale and headings, with painted runway numbers, centre-line dashes and threshold bars.
- Aircraft from open ADS-B feeds, placed by their real latitude, longitude, altitude and track. Models are sized by aircraft type (wide-body, narrow-body, regional, light, helicopter, ground vehicle). Tails use airline colours, and the models pitch and bank with the real climb rate and turns.
- A side panel with the airport's local time, current weather, the latest METAR, counts of aircraft arriving, departing and on the ground, the runway direction arrivals are using (worked out from the aircraft on final), and a searchable flight list.
- Click a plane or a row in the list for details: callsign, airline, type, registration, altitude, speed, vertical rate, squawk and the usual route for that callsign. You can also follow it with the camera.
- The sun follows the real time at the airport. At night the runway and taxiway lights and the aircraft navigation lights switch on. Clouds, rain and haze follow the current weather.
- Pick an airport with the buttons, or link to one directly: `#HYD`, `#LHR`, `#DFW`.

## How the aircraft data works

Public ADS-B APIs ([adsb.fi](https://adsb.fi), [adsb.lol](https://adsb.lol), airplanes.live and OpenSky) don't send CORS headers, so a page on GitHub Pages can't read them directly. This was checked from a real browser. The site handles that honestly:

1. **Recent capture (default).** A scheduled GitHub Actions job ([`pages.yml`](.github/workflows/pages.yml)) runs [`scripts/capture.py`](scripts/capture.py) about every 10 minutes. It records about two minutes of positions around each airport from adsb.fi and adsb.lol (merged, because the two feeder networks see different aircraft), plus the latest METAR. Then it publishes everything with the site. The page replays that real capture in a loop and always shows when it was recorded. GitHub can delay scheduled runs, so captures may be older than 10 minutes, and the page marks a capture older than three hours as stale.
2. **Live relay (optional).** If you run a small relay that adds the CORS header, the page polls it every 5 seconds instead. [`relay/worker.js`](relay/worker.js) is an example Cloudflare Worker. Set `RELAY_URL` in [`js/config.js`](js/config.js), or open the page with `?relay=https://your-relay.example`.
3. **Unavailable.** If neither works, the page says live data is unavailable. You can then choose simulated demo traffic, which stays labelled **SIMULATED** for as long as it's on screen.

`?direct=1` makes the page try the public APIs straight from the browser first, in case they enable CORS later. `?time=2026-06-01T12:00Z` previews the lighting at another time; the aircraft stay real.

## Run it locally

```bash
python3 scripts/capture.py      # optional: record a fresh capture into data/live/
python3 -m http.server 8000     # then open http://localhost:8000/#DFW
node --test test/hygiene.test.mjs
```

There's no build step. three.js loads from jsDelivr through an import map.

## Data sources and credits

| What | Source | Licence / terms |
| --- | --- | --- |
| Aircraft positions | [adsb.fi open data](https://adsb.fi) and [adsb.lol](https://adsb.lol) | adsb.lol data is ODbL; adsb.fi open data is for non-commercial use |
| Routes and aircraft details | [adsbdb](https://www.adsbdb.com) | Free API; routes are the usual route for a callsign and can be wrong |
| Airport layout | © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, via Overpass | ODbL |
| Weather | [Open-Meteo](https://open-meteo.com) | CC BY 4.0 |
| METAR | [aviationweather.gov](https://aviationweather.gov) | US government data |
| 3D engine | [three.js](https://threejs.org) | MIT |

The airport geometry was fetched once from Overpass and stored in `data/*.osm.json` (local metres around each airport's reference point), so the page doesn't depend on Overpass being up.

## Limitations

- The data isn't truly live without a relay. The default view replays a real capture that's usually 10 to 30 minutes old.
- ADS-B coverage depends on volunteer receivers. Coverage around Hyderabad is much thinner than around London or Dallas, so HYD often shows only a few aircraft, especially at night.
- Altitudes are barometric. Aircraft on short final can read slightly below field elevation, and they're drawn at ground level in that case.
- Aircraft are drawn several times larger than life so they read at diorama scale.
- GitHub turns off scheduled workflows in repositories with no activity for 60 days. Re-enable the workflow from the Actions tab if captures stop.

## Licence

MIT for the code. Data stays under its providers' terms (see above).
