# Tiny Runways

Tiny, live models of three airports with real aircraft on them:

- **HYD**: Rajiv Gandhi International, Hyderabad (Shamshabad)
- **LHR**: London Heathrow
- **DFW**: Dallas/Fort Worth International

**Live site: https://shaikbasha1437.github.io/tiny-runways/**

![Heathrow from above with labelled aircraft](docs/screenshot.png)

Inspired by [Tiny SFO](https://tinysfo.com) by Eliot Hertenstein, and styled after it: the same tilted miniature-model look, cloud ring, aircraft style and compact panel. This is an independent implementation for other airports; no code, images or map tiles from that site are used.

## What you see

- A tilted, illustrated model of each airport (seen from the south at 56°) inside a ring of drifting cloud. Runways, taxiways, aprons, terminals, roads, water and woods come from OpenStreetMap at true scale and heading. Grass, concrete, asphalt and water use textures drawn in code, and the runways carry painted numbers, threshold bars, touchdown-zone and centre-line markings.
- Real aircraft drawn as small outlined models of their actual type, picked from the ICAO type code in the ADS-B data (about 180 types mapped). An A380, a 747 with its hump and four engines, a 777 on six-wheel bogies, a 737 MAX with split winglets, a CRJ with rear engines and a T-tail, an ATR with propellers, business jets, light aircraft and helicopters each have their own shape, built to their real length, wingspan, sweep, engine layout, tail, nose and winglets, and drawn at true size against each other. Unknown types fall back to a generic model for their wake category, and freighter operators get windowless fuselages. Airline colours go on the tail, winglets and engines. [`gallery.html`](gallery.html) shows every model side by side (`?scale=true` for true relative size). All aircraft of one type are drawn together as instanced meshes, so a busy airport with 100+ aircraft stays smooth. They're placed by their real latitude, longitude, altitude and track. Each casts a shadow on the ground or the clouds, so the gap between plane and shadow shows its height. They bank in turns and pitch when climbing or descending. Aircraft in the air are always labelled, taxiing ones when you zoom in a little, and parked ones up close. The plane page shows a small portrait of the aircraft type in its airline's colours, and hovering a plane adds its type to the label.
- A small panel with the airport picker, a flight list, attribution and airport details: local time, weather, wind, runways, the runway arrivals are landing on (worked out from aircraft on final), the latest METAR and the feed status.
- Tap a plane, or search a callsign or tail number, to open its page: usual route, airline, aircraft type, tail number, altitude, speed, vertical rate, heading and squawk. You can follow it as it moves.
- Day and night follow the real sun at each airport. At night the runway and taxiway lights and the aircraft navigation lights come on.
- Drag to move, scroll or pinch to zoom, and double-click to zoom in. Link to an airport with `#HYD`, `#LHR` or `#DFW`.

## How the aircraft data works

Public ADS-B APIs ([adsb.fi](https://adsb.fi), [adsb.lol](https://adsb.lol), airplanes.live and OpenSky) send no CORS headers, so a page on GitHub Pages can't read them directly. This was checked from a real browser.

1. **Live relay.** When a relay is configured, the page polls it every 5 seconds and the planes move in real time. [`relay/worker.js`](relay/worker.js) is a Cloudflare Worker version, and [`relay/space/`](relay/space) is a FastAPI version for any Docker host. Both serve only these three airports, cache each answer for a few seconds and space out upstream calls. [`relay/README.md`](relay/README.md) has the deploy steps for the worker on Cloudflare's free plan, and a local test server. Set `RELAY_URL` in [`js/config.js`](js/config.js), or open the page with `?relay=https://your-relay.example`.
2. **Recent capture (fallback).** A scheduled GitHub Actions job ([`pages.yml`](.github/workflows/pages.yml)) runs [`scripts/capture.py`](scripts/capture.py) on a 5-minute schedule (GitHub often runs scheduled jobs late or skips them). It records about three minutes of positions around each airport from adsb.fi and adsb.lol (merged, since they see different aircraft), plus the latest METAR, and publishes them with the site. Without a relay, or if the relay is down, the page replays that real capture and the status card says plainly that it isn't live, and how old the recording is.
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

- Without a relay the planes aren't truly live. The fallback replays a real capture that can be anywhere from a few minutes to over an hour old, depending on when GitHub last ran the job.
- ADS-B coverage depends on volunteer receivers. Coverage around Hyderabad is much thinner than around London or Dallas, so HYD often shows only a few aircraft, especially at night.
- Altitudes are barometric. Aircraft on short final can read slightly below field elevation, and they're drawn at ground level in that case.
- Aircraft are drawn about 1.5 times life size (up to 1.8 times more when zoomed far out). Heights and high-altitude shadows are compressed so climbing aircraft stay on screen.
- Buildings are OSM footprints with simple roofs, so they're less detailed than hand-drawn map tiles.
- GitHub turns off scheduled workflows in repositories with no activity for 60 days. Re-enable the workflow from the Actions tab if captures stop.

## Licence

MIT for the code. Data stays under its providers' terms (see above).
