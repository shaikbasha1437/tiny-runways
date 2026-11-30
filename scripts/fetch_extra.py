#!/usr/bin/env python3
"""Fetch apron detail (stand lead-in lines, jet bridges, service roads, car parks) into data/<CODE>.extra.json.
Usage: python3 scripts/fetch_extra.py HYD LHR DFW   (data © OpenStreetMap contributors, ODbL)"""
import json, math, sys, time, urllib.request, urllib.parse, os
AIRPORTS = {"HYD": (17.195, 78.375, 17.290, 78.485, 17.2403, 78.4294), "LHR": (51.452, -0.505, 51.488, -0.405, 51.47, -0.4543), "DFW": (32.855, -97.085, 32.945, -96.995, 32.8998, -97.0403)}
R = 6378137.0
def proj(lat0, lon0, lat, lon):
    return [round(math.radians(lon - lon0) * R * math.cos(math.radians(lat0)), 1), round(math.radians(lat - lat0) * R, 1)]
for code in sys.argv[1:]:
    s, w, n, e, lat0, lon0 = AIRPORTS[code]
    b = f"{s},{w},{n},{e}"
    q = f"""[out:json][timeout:120];
( way["aeroway"="parking_position"]({b}); way["aeroway"="jet_bridge"]({b}); way["man_made"="bridge"]["aeroway"]({b});
  way["amenity"="parking"]({b}); way["highway"="service"]["service"!="driveway"]({b}); way["aeroway"="holding_position"]({b}); );
out geom;"""
    data = urllib.parse.urlencode({"data": q}).encode()
    for ep in ["https://overpass.kumi.systems/api/interpreter", "https://overpass-api.de/api/interpreter", "https://maps.mail.ru/osm/tools/overpass/api/interpreter", "https://overpass.private.coffee/api/interpreter"]:
        try:
            raw = urllib.request.urlopen(urllib.request.Request(ep, data=data, headers={"User-Agent": "tiny-runways-build/1.0"}), timeout=200).read(); j = json.loads(raw); break
        except Exception as ex:
            print(code, ep, ex, file=sys.stderr); time.sleep(8)
    else:
        sys.exit("fail " + code)
    out = {"stand": [], "bridge": [], "parking": [], "service": [], "hold": []}
    for el in j["elements"]:
        t = el.get("tags", {}); g = el.get("geometry")
        if not g: continue
        pts = [proj(lat0, lon0, p["lat"], p["lon"]) for p in g if p]
        aw = t.get("aeroway")
        if aw == "parking_position": out["stand"].append(pts)
        elif aw == "jet_bridge" or t.get("man_made") == "bridge": out["bridge"].append(pts)
        elif aw == "holding_position": out["hold"].append(pts)
        elif t.get("amenity") == "parking":
            if t.get("parking") in ("multi-storey", "underground"): continue
            out["parking"].append(pts)
        elif t.get("highway") == "service": out["service"].append(pts)
    path = os.path.join(os.path.dirname(__file__), "..", "data", f"{code}.extra.json")
    json.dump(out, open(path, "w"), separators=(",", ":"))
    print(code, {k: len(v) for k, v in out.items()}, os.path.getsize(path) // 1024, "KB")
    time.sleep(3)
