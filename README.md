# Tiny Runways

Tiny, live models of three airports with real aircraft on them:

- **HYD**: Rajiv Gandhi International, Hyderabad (Shamshabad)
- **LHR**: London Heathrow
- **DFW**: Dallas/Fort Worth International

**Live site: https://shaikbasha1437.github.io/tiny-runways/**

![Heathrow from above with labelled aircraft](docs/screenshot.png)

Inspired by [Tiny SFO](https://tinysfo.com) by Eliot Hertenstein, and styled after it: the same top-down miniature look, cloud ring and compact panel. This is an independent implementation for other airports; no code, images or map tiles from that site are used.

## What you see

- A top-down, illustrated model of each airport inside a ring of drifting cloud. Runways, taxiways, aprons, terminals, roads, water and woods come from OpenStreetMap at true scale and heading. Grass, concrete, asphalt and water use textures drawn in code, and the runways carry painted numbers, threshold bars, touchdown-zone and centre-line markings.
- Real aircraft drawn as small white models with airline-coloured tails, placed by their real latitude, longitude, altitude and track. They bank in turns, and labels appear as you zoom in.
- A small panel with the airport picker, a flight list, attribution and airport details: local time, weather, wind, runways, the runway arrivals are landing on (worked out from aircraft on final), the latest METAR and the feed status.
- Tap a plane, or search a callsign or tail number, to open its page: usual route, airline, model, tail number, altitude, speed, vertical rate, heading and squawk. You can follow it as it moves.
- Day and night follow the real sun at each airport. At night the runway and taxiway lights and the aircraft navigation lights come on.
- Drag to move, scroll or pinch to zoom, and double-click to zoom in. Link to an airport with `#HYD`, `#LHR` or `#DFW`.

## How the aircraft data works

Public ADS-B APIs ([adsb.fi](https://adsb.fi), [adsb.lol](https://adsb.lol), airplanes.live and OpenSky) send no CORS headers, so a page on GitHub Pages can't read them directly. This was checked from a real browser.

1. **Live relay.** When a relay is configured, the page polls it every 5 seconds and the planes move in real time. [`relay/worker.js`](relay/worker.js) is a Cloudflare Worker version, and [`relay/space/`](relay/space) is a FastAPI version for any Docker host. Both serve only these three airports, cache each answer for about 4 seconds and space out upstream calls. Set `RELAY_URL` in [`js/config.js`](js/config.js), or open the page with `?relay=https://your-relay.example`.
2. **Recent capture (fallback).** A scheduled GitHub Actions job ([`pages.yml`](.github/workflows/pages.yml)) runs [`scripts/capture.py`](scripts/capture.py) about every 10 minutes. It records about two minutes of positions around each airport from adsb.fi and adsb.lol (merged, since they see different aircraft), plus the latest METAR, and publishes them with the site. Without a relay, or if the relay is down, the page replays that real capture and the status card says how old it is.
3. **Unavailable.** If neither works, the status card says live data is unavailable. You can then choose simulated demo traffic, which stays labelled as simulated.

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

The airport geometry was fetched once from Overpass (`scripts/fetch_osm.py`, `scripts/convert_osm.py`, `scripts/merge_relations.py`) and stored in `data/*.osm.json` (local metres around each airport's reference point), so the page doesn't depend on Overpass being up.

## Limitations

- Without a relay the planes aren't truly live. The fallback replays a real capture that's usually 10 to 30 minutes old.
- ADS-B coverage depends on volunteer receivers. Coverage around Hyderabad is much thinner than around London or Dallas, so HYD often shows only a few aircraft, especially at night.
- Altitudes are barometric. Aircraft on short final can read slightly below field elevation, and they're drawn at ground level in that case.
- Aircraft are drawn about twice life size, and larger when zoomed out, so they stay visible.
- Buildings are OSM footprints with simple roofs, so they're less detailed than hand-drawn map tiles.
- GitHub turns off scheduled workflows in repositories with no activity for 60 days. Re-enable the workflow from the Actions tab if captures stop.

## Licence

MIT for the code. Data stays under its providers' terms (see above).
