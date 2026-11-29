---
title: Tiny Runways Relay
emoji: ✈️
colorFrom: blue
colorTo: green
sdk: docker
app_port: 7860
pinned: false
license: mit
short_description: CORS relay for live ADS-B traffic at HYD, LHR and DFW
---

# Tiny Runways relay

A small CORS relay that lets [Tiny Runways](https://shaikbasha1437.github.io/tiny-runways/) poll live aircraft positions from the browser.

- Serves only Hyderabad (HYD), London Heathrow (LHR) and Dallas/Fort Worth (DFW): `/airport/HYD` or `/point/{lat}/{lon}/{nm}`.
- Each airport's answer is cached for 4 seconds, so all visitors share one upstream request.
- Upstream requests are spaced at least 1.1 s apart and back off for a minute after a 403 or 429.
- Data: [adsb.fi open data](https://adsb.fi), falling back to [adsb.lol](https://adsb.lol) (ODbL). Non-commercial use.

Source: https://github.com/shaikbasha1437/tiny-runways (folder `relay/space`). Note: Hugging Face now needs a PRO plan to run Docker Spaces.
