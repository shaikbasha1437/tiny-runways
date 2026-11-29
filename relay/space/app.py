"""Tiny Runways relay: a small CORS proxy for ADS-B point queries around three airports.

Only HYD, LHR and DFW are allowed. Each airport's answer is cached for a few seconds so
every visitor shares one upstream call, and upstream calls are spaced out to stay polite.
"""
import asyncio
import math
import time

import httpx
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

AIRPORTS = {
    "HYD": (17.2403, 78.4294),
    "LHR": (51.4700, -0.4543),
    "DFW": (32.8998, -97.0403),
}
RADIUS_NM = 25
CACHE_S = 4.0          # one upstream call per airport per 4 s at most
MIN_GAP_S = 1.1        # adsb.fi asks for no more than one request per second
UA = "tiny-runways-relay/1.0 (+https://github.com/shaikbasha1437/tiny-runways)"

app = FastAPI(title="Tiny Runways relay", docs_url=None, redoc_url=None)
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["GET"], allow_headers=["*"])

cache: dict[str, tuple[float, dict]] = {}
locks = {k: asyncio.Lock() for k in AIRPORTS}
gap_lock = asyncio.Lock()
last_call = 0.0
backoff_until: dict[str, float] = {}
client: httpx.AsyncClient | None = None


@app.on_event("startup")
async def startup():
    global client
    client = httpx.AsyncClient(timeout=10, headers={"User-Agent": UA, "Accept": "application/json"})


async def polite_get(name: str, url: str):
    global last_call
    if time.time() < backoff_until.get(name, 0):
        raise RuntimeError(f"{name} backing off")
    async with gap_lock:
        wait = MIN_GAP_S - (time.time() - last_call)
        if wait > 0:
            await asyncio.sleep(wait)
        last_call = time.time()
    r = await client.get(url)
    if r.status_code in (403, 429):
        backoff_until[name] = time.time() + 60
    r.raise_for_status()
    return r.json()


async def upstream(lat: float, lon: float):
    try:
        j = await polite_get("adsb.fi", f"https://opendata.adsb.fi/api/v2/lat/{lat}/lon/{lon}/dist/{RADIUS_NM}")
        return "adsb.fi", j.get("aircraft") or []
    except Exception:
        j = await polite_get("adsb.lol", f"https://api.adsb.lol/v2/point/{lat}/{lon}/{RADIUS_NM}")
        return "adsb.lol", j.get("ac") or []


async def airport_data(code: str):
    hit = cache.get(code)
    if hit and time.time() - hit[0] < CACHE_S:
        return hit[1]
    async with locks[code]:
        hit = cache.get(code)
        if hit and time.time() - hit[0] < CACHE_S:
            return hit[1]
        lat, lon = AIRPORTS[code]
        try:
            source, ac = await upstream(lat, lon)
        except Exception as e:
            if hit and time.time() - hit[0] < 60:
                return hit[1]  # serve slightly stale data rather than nothing
            raise HTTPException(502, f"upstream unavailable: {type(e).__name__}")
        doc = {"now": time.time(), "source": source, "airport": code, "ac": ac}
        cache[code] = (time.time(), doc)
        return doc


def match_airport(lat: float, lon: float):
    for code, (a, b) in AIRPORTS.items():
        if abs(a - lat) < 0.05 and abs(b - lon) < 0.05:
            return code
    return None


def reply(doc):
    return JSONResponse(doc, headers={"Cache-Control": "public, max-age=3"})


@app.get("/")
async def root():
    return {"service": "Tiny Runways relay", "airports": list(AIRPORTS), "use": "/airport/{HYD|LHR|DFW} or /point/{lat}/{lon}/{nm}"}


@app.get("/airport/{code}")
async def by_code(code: str):
    code = code.upper()
    if code not in AIRPORTS:
        raise HTTPException(404, "only HYD, LHR and DFW are served")
    return reply(await airport_data(code))


@app.get("/point/{lat}/{lon}/{nm}")
async def by_point(lat: float, lon: float, nm: float):
    code = match_airport(lat, lon)
    if not code or not (0 < nm <= 40) or math.isnan(nm):
        raise HTTPException(404, "only the HYD, LHR and DFW points are served")
    return reply(await airport_data(code))
