#!/usr/bin/env python3
"""Record a short window of real ADS-B traffic around each airport.

Two ways to run it:
  capture.py                 one short capture into data/live/ (published with the site)
  capture.py --rolling DIR   keep a rolling ten-minute window in DIR, rewriting the files every
                             PUBLISH seconds for DURATION seconds and calling PUBLISH_CMD after
                             each write (the live-data workflow commits them to a data branch)

The browser cannot call the public ADS-B APIs directly (they send no CORS
headers), so a scheduled GitHub Actions job runs this script, keeps a couple
of minutes of positions, and publishes them with the site. The page replays
that capture and labels how old it is. Standard library only.
"""
import json, os, sys, time, urllib.error, urllib.request

AIRPORTS = {
    "HYD": (17.2403, 78.4294),
    "LHR": (51.4700, -0.4543),
    "DFW": (32.8998, -97.0403),
}
RADIUS_NM = 25
FRAMES = int(os.environ.get("FRAMES", "12"))
INTERVAL = float(os.environ.get("INTERVAL", "10"))
UA = "tiny-runways/1.0 (+https://github.com/shaikbasha1437/tiny-runways)"
OUT = os.path.join(os.path.dirname(__file__), "..", "data", "live")

SOURCES = [
    ("adsb.fi", "https://opendata.adsb.fi/api/v2/lat/{lat}/lon/{lon}/dist/{nm}", "aircraft"),
    ("adsb.lol", "https://api.adsb.lol/v2/point/{lat}/{lon}/{nm}", "ac"),
]


DISABLED = set()


def fetch(lat, lon):
    """Ask every source and merge by ICAO hex; feeder networks differ, so the union sees more."""
    merged, used, errors = {}, [], []
    for name, tpl, key in SOURCES:
        if name in DISABLED:
            continue
        url = tpl.format(lat=lat, lon=lon, nm=RADIUS_NM)
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
            with urllib.request.urlopen(req, timeout=15) as r:
                data = json.load(r)
        except urllib.error.HTTPError as e:
            if e.code in (403, 429):
                DISABLED.add(name)  # rate limited or blocked: leave it alone for this run
            errors.append(f"{name}: {e}")
            continue
        except Exception as e:
            errors.append(f"{name}: {e}")
            continue
        used.append(name)
        for a in data.get(key) or []:
            h = a.get("hex")
            if not h:
                continue
            old = merged.get(h)
            if old is None or a.get("seen_pos", 99) < old.get("seen_pos", 99):
                merged[h] = a
    if not used:
        raise RuntimeError("; ".join(errors))
    return used, list(merged.values())


def compact(a):
    if a.get("lat") is None or a.get("lon") is None:
        return None
    if a.get("seen_pos", 0) > 30:
        return None
    alt = a.get("alt_baro")
    alt = -1 if alt == "ground" else (round(alt) if isinstance(alt, (int, float)) else None)
    rate = a.get("baro_rate", a.get("geom_rate"))
    return [
        a.get("hex", ""),
        (a.get("flight") or "").strip(),
        a.get("r", ""),
        a.get("t", ""),
        round(a["lat"], 5),
        round(a["lon"], 5),
        alt,
        round(a["gs"], 1) if isinstance(a.get("gs"), (int, float)) else None,
        round(a["track"], 1) if isinstance(a.get("track"), (int, float)) else (round(a["true_heading"], 1) if isinstance(a.get("true_heading"), (int, float)) else None),
        round(rate) if isinstance(rate, (int, float)) else None,
        a.get("squawk", ""),
        a.get("category", ""),
    ]


def rolling(out):
    """Poll every INTERVAL seconds, keep WINDOW seconds of frames, write every PUBLISH seconds."""
    import subprocess
    duration = float(os.environ.get("DURATION", "540"))
    window = float(os.environ.get("WINDOW", "600"))
    publish = float(os.environ.get("PUBLISH", "60"))
    cmd = os.environ.get("PUBLISH_CMD", "")
    os.makedirs(out, exist_ok=True)
    caps = {}
    for code in AIRPORTS:
        # carry on from the window the previous run left, so the feed has no gap between runs
        try:
            with open(os.path.join(out, f"{code}.json")) as f:
                old = json.load(f)
            caps[code] = {"frames": [fr for fr in old.get("frames", []) if fr["t"] > time.time() - window], "sources": set(old.get("sources", []))}
        except Exception:
            caps[code] = {"frames": [], "sources": set()}
    end, last_pub, n = time.time() + duration, 0.0, 0
    while time.time() < end:
        start = time.time()
        for code, (lat, lon) in AIRPORTS.items():
            try:
                src, ac = fetch(lat, lon)
                caps[code]["frames"].append({"t": round(time.time(), 1), "ac": [r for r in (compact(a) for a in ac) if r]})
                caps[code]["sources"].update(src)
            except Exception as e:
                print(f"{code}: {str(e)[:160]}", file=sys.stderr)
            caps[code]["frames"] = [fr for fr in caps[code]["frames"] if fr["t"] > time.time() - window]
            time.sleep(1.2)
        n += 1
        if time.time() - last_pub >= publish:
            for code, cap in caps.items():
                if cap["frames"]:
                    write_capture(out, code, cap)
            if n % 5 == 1:
                write_metar(out)
            if cmd:
                subprocess.run(cmd, shell=True, check=False)
            last_pub = time.time()
            print("published " + ", ".join(f"{c}={len(v['frames'])} frames" for c, v in caps.items()), flush=True)
        time.sleep(max(0, INTERVAL - (time.time() - start)))


def write_capture(out, code, cap):
    doc = {
        "airport": code,
        "captured_at": cap["frames"][-1]["t"],
        "radius_nm": RADIUS_NM,
        "sources": sorted(cap["sources"]),
        "fields": ["hex", "flight", "reg", "type", "lat", "lon", "alt_ft", "gs_kt", "track", "rate_fpm", "squawk", "cat"],
        "frames": cap["frames"],
    }
    with open(os.path.join(out, f"{code}.json"), "w") as f:
        json.dump(doc, f, separators=(",", ":"))


def main():
    if len(sys.argv) > 2 and sys.argv[1] == "--rolling":
        return rolling(sys.argv[2])
    os.makedirs(OUT, exist_ok=True)
    caps = {code: {"frames": [], "sources": set(), "errors": []} for code in AIRPORTS}
    for i in range(FRAMES):
        start = time.time()
        for code, (lat, lon) in AIRPORTS.items():
            try:
                src, ac = fetch(lat, lon)
                rows = [r for r in (compact(a) for a in ac) if r]
                caps[code]["frames"].append({"t": round(time.time(), 1), "ac": rows})
                caps[code]["sources"].update(src)
            except Exception as e:
                caps[code]["errors"].append(str(e)[:200])
            time.sleep(1.2)  # stay well under one request per second
        print(f"frame {i + 1}/{FRAMES}: " + ", ".join(f"{c}={len(v['frames'][-1]['ac']) if v['frames'] else 0}" for c, v in caps.items()), flush=True)
        if i < FRAMES - 1:
            time.sleep(max(0, INTERVAL - (time.time() - start)))
    ok = 0
    for code, cap in caps.items():
        if not cap["frames"]:
            print(f"{code}: no data ({cap['errors'][:1]})", file=sys.stderr)
            continue
        ok += 1
        write_capture(OUT, code, cap)
    write_metar()
    if ok == 0:
        sys.exit("no airport returned data")


def write_metar(out=OUT):
    """Latest METAR for each field from aviationweather.gov (also not callable from a browser)."""
    ids = {"HYD": "VOHS", "LHR": "EGLL", "DFW": "KDFW"}
    url = "https://aviationweather.gov/api/data/metar?format=json&ids=" + ",".join(ids.values())
    try:
        req = urllib.request.Request(url, headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=20) as r:
            rows = json.load(r)
    except Exception as e:
        print(f"metar: {e}", file=sys.stderr)
        return
    by_icao = {m.get("icaoId"): m for m in rows}
    doc = {}
    for code, icao in ids.items():
        m = by_icao.get(icao)
        if m:
            doc[code] = {k: m.get(k) for k in ("rawOb", "obsTime", "temp", "dewp", "wdir", "wspd", "wgst", "visib", "altim", "fltCat")}
    with open(os.path.join(out, "metar.json"), "w") as f:
        json.dump({"fetched_at": round(time.time()), "metar": doc}, f, separators=(",", ":"))


if __name__ == "__main__":
    main()
