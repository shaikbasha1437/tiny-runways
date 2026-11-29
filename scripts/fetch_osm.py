#!/usr/bin/env python3
"""Fetch airport features from Overpass into raw_<CODE>.json. Usage: python3 scripts/fetch_osm.py HYD LHR DFW"""
import json, urllib.request, urllib.parse, time, sys
AIRPORTS = {
 "HYD": (17.195, 78.375, 17.290, 78.485),
 "LHR": (51.452, -0.505, 51.488, -0.405),
 "DFW": (32.855, -97.085, 32.945, -96.995),
}
def q(bb):
    s,w,n,e = bb
    b=f"{s},{w},{n},{e}"
    return f"""[out:json][timeout:120];
(
 way["aeroway"~"^(runway|taxiway|apron|terminal|hangar|taxilane|parking_position|gate)$"]({b});
 way["building"]["building"!~"^(house|residential|detached|semidetached_house|terrace|apartments|garage|garages|shed|roof)$"]({b});
 way["natural"="water"]({b});
 way["highway"~"^(motorway|trunk|primary|secondary)$"]({b});
 way["landuse"~"^(forest|grass|meadow|farmland|industrial|commercial)$"]({b});
 way["leisure"~"^(park|golf_course)$"]({b});
 way["natural"~"^(wood|scrub)$"]({b});
 node["aeroway"~"^(gate|parking_position)$"]({b});
);
out geom;"""
for code, bb in [(c,AIRPORTS[c]) for c in sys.argv[1:]]:
    data = urllib.parse.urlencode({"data": q(bb)}).encode()
    for ep in ["https://overpass-api.de/api/interpreter","https://overpass.private.coffee/api/interpreter","https://maps.mail.ru/osm/tools/overpass/api/interpreter","https://overpass-api.de/api/interpreter"]:
        try:
            req = urllib.request.Request(ep, data=data, headers={"User-Agent":"tiny-airports-build/1.0 (github.com/shaikbasha1437)"})
            raw = urllib.request.urlopen(req, timeout=300).read()
            j = json.loads(raw); break
        except Exception as ex:
            print(code, ep, ex, file=sys.stderr); time.sleep(10)
    else:
        sys.exit("fail "+code)
    json.dump(j, open(f"raw_{code}.json","w")  # raw Overpass dump, kept out of git)
    from collections import Counter
    c = Counter()
    for el in j["elements"]:
        t = el.get("tags",{})
        k = t.get("aeroway") or ("building" if "building" in t else None) or t.get("natural") or t.get("landuse") or t.get("leisure") or ("hw" if "highway" in t else "?")
        c[k]+=1
    print(code, len(raw)//1024, "KB", dict(c))
    time.sleep(3)
