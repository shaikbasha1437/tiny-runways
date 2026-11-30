# Tiny Runways

Tiny models of three airports with real aircraft on them, a few minutes behind real time (or live with a relay):

- **HYD**: Rajiv Gandhi International, Hyderabad (Shamshabad)
- **LHR**: London Heathrow
- **DFW**: Dallas/Fort Worth International

**Live site: https://shaikbasha1437.github.io/tiny-runways/**

![Heathrow from above with labelled aircraft](docs/screenshot.png)

Inspired by [Tiny SFO](https://tinysfo.com) by Eliot Hertenstein, and styled after it: the same tilted miniature-model look, cloud ring, aircraft style and compact panel. This is an independent implementation for other airports; no code, images or map tiles from that site are used.

## What you see

- A tilted miniature of each airport (seen from the south at 56°) inside a ring of drifting cloud. The ground is real aerial photography (Esri World Imagery, streamed live and sharpened as you zoom), so car parks, roads, hangars, fields and parked vehicles are where they really are. Aprons are repainted as clean concrete so the photo's parked aircraft don't get mixed up with the live ones. On top sit OpenStreetMap buildings at their tagged or estimated height, with the real roof photographed on top and floors of windows on the walls, plus taxi lines, stand lead-in lines, stop bars, service-road markings, jet bridges and ground vehicles at the stands. Runway markings, edge lights and taxiway lights come from OSM at true scale and heading. Soft shadows, colour grading, a tilt-shift blur and a vignette give the model-railway look on desktop (`?post=0` turns that off; phones skip it). `?imagery=0` shows the older fully drawn map, which is also used automatically if the imagery can't load.
- Real aircraft drawn as small outlined models of their actual type, picked from the ICAO type code in the ADS-B data (about 180 types mapped). An A380, a 747 with its hump and four engines, a 777 on six-wheel bogies, a 737 MAX with split winglets, a CRJ with rear engines and a T-tail, an ATR with propellers, business jets, light aircraft and helicopters each have their own shape, built to their real length, wingspan, sweep, engine layout, tail, nose and winglets, and drawn at true size against each other. Unknown types fall back to a generic model for their wake category, and freighter operators get windowless fuselages. Each aircraft has a smooth fuselage with cabin windows, door outlines, a wrap-around cockpit window and belly shading. Wings and tailplanes are lofted airfoils with dihedral; jets have a kinked trailing edge and, where fitted, raked tips. The paint shows flaps, ailerons, spoilers, slats, elevators, a bare-metal leading edge, a darker wing root and flap-track fairings. Turbofan nacelles have a polished intake lip and a metal exhaust. There's a wing-to-body fairing, landing gear that's down on the ground and on short final, and a soft contact shadow drawn from each type's planform. Paint is lit so white aircraft match the brightness of the aerial photo even under a low winter sun. About 70 airlines serving HYD, LHR and DFW have original simplified liveries (body, belly and cheatline colours, a tail design, engine colour), drawn in code without any real logos. When there's no callsign, US tail numbers ending in an operator's letters (N786AN, N123UA) get that airline's colours. [`gallery.html`](gallery.html) shows every model side by side (`?scale=true` for true relative size). All aircraft of one type are drawn together as instanced meshes, so a busy airport with 100+ aircraft stays smooth. They're placed by their real latitude, longitude, altitude and track. Each casts a shadow on the ground or the clouds, so the gap between plane and shadow shows its height. They bank in turns and pitch when climbing or descending. Aircraft in the air are always labelled, taxiing ones when you zoom in a little, and parked ones up close. The plane page shows a small portrait of the aircraft type in its airline's colours, and hovering a plane adds its type to the label.
- A small panel with the airport picker, a flight list, attribution and airport details: local time, weather, wind, runways, the runway arrivals are landing on (worked out from aircraft on final), the latest METAR and the feed status.
- Tap a plane, or search a callsign or tail number, to open its page: usual route, airline, aircraft type, tail number, altitude, speed, vertical rate, heading and squawk. You can follow it as it moves.
- Day and night follow the real sun at each airport. At night the runway and taxiway lights and the aircraft navigation lights come on.
- Drag to move, scroll or pinch to zoom, and double-click to zoom in. Link to an airport with `#HYD`, `#LHR` or `#DFW`.

## How the aircraft data works

Public ADS-B APIs ([adsb.fi](https://adsb.fi), [adsb.lol](https://adsb.lol), airplanes.live and OpenSky) send no CORS headers, so a page on GitHub Pages can't read them directly. This was checked from a real browser.

1. **Live relay.** When a relay is configured, the page polls it every 5 seconds and the planes move in real time. [`relay/worker.js`](relay/worker.js) is a Cloudflare Worker version, and [`relay/space/`](relay/space) is a FastAPI version for any Docker host. Both serve only these three airports, cache each answer for a few seconds and space out upstream calls. [`relay/README.md`](relay/README.md) has the deploy steps for the worker on Cloudflare's free plan, and a local test server. Set `RELAY_URL` in [`js/config.js`](js/config.js), or open the page with `?relay=https://your-relay.example`.
2. **Near live (default without a relay).** [`live.yml`](.github/workflows/live.yml) runs every half hour and polls adsb.fi and adsb.lol for about 29 minutes, keeping a rolling ten-minute window of positions. Every minute it force-pushes that window as a single commit to the `live-data` branch, so the branch never grows. The page looks up that branch's latest commit through the GitHub API and reads the files at that commit from raw.githubusercontent.com (both allow cross-origin reads), then plays the positions back about three to five minutes behind real time. If the API's hourly limit is reached it falls back to the branch URL, which is cached for up to five minutes, and plays further behind. The status card says "Near live" and how far behind it is.
3. **Recent capture (fallback).** Each deploy of the site ([`pages.yml`](.github/workflows/pages.yml)) also records about three minutes with [`scripts/capture.py`](scripts/capture.py). If the live window is missing or more than 15 minutes old, the page loops the newest capture it has and labels it "Not live" with its age.
4. **Unavailable.** If neither works, the status card says live data is unavailable. You can then choose simulated demo traffic, which stays labelled as simulated.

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
| Aerial imagery | [Esri World Imagery](https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9): Esri, Maxar, Earthstar Geographics, USDA FSA, USGS, Aerogrid, IGN, Getmapping and the GIS User Community | Esri terms of use; shown live from Esri's tile service for non-commercial display with attribution on the map, never downloaded or stored in this repository |
| Airport layout, stands, jet bridges, car parks, service roads | © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, via Overpass | ODbL |
| Weather | [Open-Meteo](https://open-meteo.com) | CC BY 4.0 |
| METAR | [aviationweather.gov](https://aviationweather.gov) | US government data |
| 3D engine | [three.js](https://threejs.org) | MIT |

The airport geometry was fetched once from Overpass (`scripts/fetch_osm.py`, `scripts/convert_osm.py`, `scripts/merge_relations.py`) and stored in `data/*.osm.json` (local metres around each airport's reference point), so the page doesn't depend on Overpass being up. `scripts/fetch_extra.py` adds stand positions, jet bridges, car parks, service roads and holding points into `data/*.extra.json`.

## Limitations

- Without a relay the planes run a few minutes behind real time, and only while the `live.yml` schedule is running. GitHub starts scheduled workflows late, or skips them, when it's busy: the old five-minute schedule fired only twice in a day. That's why each run now lasts nearly the full half hour. When runs are skipped, the window goes stale and the page falls back to a labelled recording. To stop the polling, disable the "Live traffic window" workflow in the Actions tab.
- ADS-B coverage depends on volunteer receivers. Coverage around Hyderabad is much thinner than around London or Dallas, so HYD often shows only a few aircraft, especially at night.
- Altitudes are barometric. Aircraft on short final can read slightly below field elevation, and they're drawn at ground level in that case.
- Aircraft are drawn about 1.5 times life size (up to 1.8 times more when zoomed far out). Heights and high-altitude shadows are compressed so climbing aircraft stay on screen.
- Buildings are OSM footprints extruded to tagged or estimated heights; their roofs use the aerial photo, which can be a few metres off the footprint, and most terminals are flat boxes rather than their real shapes.
- The aerial photos are flat: trees, lamp posts and vehicles outside the aprons have no height, and aircraft photographed on taxiways (outside the repainted aprons) still show faintly. Imagery dates differ by area and can include source defects; at DFW Terminal D the source tiles show a red and orange smear over the roof.
- Repainting the aprons hides the real stand markings in the photo; the drawn lead-in lines come from OSM and don't cover every stand (HYD has none tagged).
- The imagery needs Esri's tile service. Offline or if it's blocked, the page falls back to the drawn map.
- GitHub turns off scheduled workflows in repositories with no activity for 60 days. Re-enable the workflow from the Actions tab if captures stop.

## Licence

MIT for the code. Data stays under its providers' terms (see above).
