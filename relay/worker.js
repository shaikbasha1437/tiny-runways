// Live relay for Tiny Runways, written as a Cloudflare Worker.
//
// Public ADS-B APIs send no CORS headers, so the page on GitHub Pages cannot read them directly.
// This worker asks adsb.fi (falling back to adsb.lol) for the aircraft around one of the three
// airports, adds a CORS header for the site, and keeps each answer for a few seconds so that every
// visitor shares one upstream request. It answers nothing else.
//
//   GET /airport/HYD | /airport/LHR | /airport/DFW   -> { ac: [...], source, now, age }
//   GET /point/{lat}/{lon}/{nm}                      -> same, only for the three airports' points
//   GET /health                                      -> { ok: true }
//
// Settings come from [vars] in wrangler.toml: ALLOWED_ORIGINS (comma separated), CACHE_SECONDS.

const AIRPORTS = {
  HYD: { lat: 17.2403, lon: 78.4294 },
  LHR: { lat: 51.47, lon: -0.4543 },
  DFW: { lat: 32.8998, lon: -97.0403 },
}
const RADIUS_NM = 25
const UPSTREAMS = [
  { name: 'adsb.fi', url: (a) => `https://opendata.adsb.fi/api/v2/lat/${a.lat}/lon/${a.lon}/dist/${RADIUS_NM}`, key: 'aircraft' },
  { name: 'adsb.lol', url: (a) => `https://api.adsb.lol/v2/point/${a.lat}/${a.lon}/${RADIUS_NM}`, key: 'ac' },
]
const UA = 'tiny-runways-relay/1.0 (+https://github.com/shaikbasha1437/tiny-runways)'
const MIN_UPSTREAM_GAP_MS = 1100 // adsb.fi asks for about one request a second
const BACKOFF_MS = 60000 // after a 403/429, leave that upstream alone for a minute
const PER_IP_PER_MIN = 40 // a page polls about 12 times a minute; this leaves room for a few tabs

// Per-isolate state. Each Cloudflare location runs its own copy, which is fine for a cache this short.
const cache = new Map() // code -> { body, at, source }
const inflight = new Map() // code -> Promise
const blockedUntil = new Map() // upstream name -> ms
const hits = new Map() // ip -> { n, windowStart }
let lastUpstream = 0

function corsHeaders(request, env) {
  const allowed = String(env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean)
  const origin = request.headers.get('origin') || ''
  const h = { vary: 'Origin' }
  if (allowed.includes('*')) h['access-control-allow-origin'] = '*'
  else if (allowed.includes(origin)) h['access-control-allow-origin'] = origin
  h['access-control-allow-methods'] = 'GET, OPTIONS'
  h['access-control-max-age'] = '86400'
  return h
}

function json(obj, status, extra) {
  return new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json; charset=utf-8', ...extra } })
}

function rateLimited(ip) {
  const now = Date.now()
  let h = hits.get(ip)
  if (!h || now - h.windowStart > 60000) { h = { n: 0, windowStart: now }; hits.set(ip, h) }
  h.n++
  if (hits.size > 5000) hits.clear() // keep memory bounded
  return h.n > PER_IP_PER_MIN
}

async function fromUpstream(code) {
  const a = AIRPORTS[code]
  const wait = lastUpstream + MIN_UPSTREAM_GAP_MS - Date.now()
  if (wait > 0) await new Promise((r) => setTimeout(r, wait))
  lastUpstream = Date.now()
  const errors = []
  for (const up of UPSTREAMS) {
    if ((blockedUntil.get(up.name) || 0) > Date.now()) { errors.push(`${up.name}: backing off`); continue }
    try {
      const r = await fetch(up.url(a), { headers: { 'user-agent': UA, accept: 'application/json' } })
      if (r.status === 403 || r.status === 429) { blockedUntil.set(up.name, Date.now() + BACKOFF_MS); errors.push(`${up.name}: HTTP ${r.status}`); continue }
      if (!r.ok) { errors.push(`${up.name}: HTTP ${r.status}`); continue }
      const j = await r.json()
      return { ac: j[up.key] || [], source: up.name }
    } catch (e) {
      errors.push(`${up.name}: ${e.message || e}`)
    }
  }
  throw new Error(errors.join('; '))
}

async function aircraft(code, ttlMs) {
  const c = cache.get(code)
  if (c && Date.now() - c.at < ttlMs) return c
  if (!inflight.has(code)) {
    inflight.set(code, fromUpstream(code)
      .then((d) => { const v = { body: d.ac, source: d.source, at: Date.now() }; cache.set(code, v); return v })
      .finally(() => inflight.delete(code)))
  }
  try { return await inflight.get(code) } catch (e) {
    // a slightly old answer is better than none
    if (c && Date.now() - c.at < 60000) return { ...c, stale: true }
    throw e
  }
}

function codeFromPath(path) {
  let m = path.match(/^\/airport\/([A-Za-z]{3})\/?$/)
  if (m) return AIRPORTS[m[1].toUpperCase()] ? m[1].toUpperCase() : null
  m = path.match(/^\/point\/(-?[\d.]+)\/(-?[\d.]+)\/(\d+)\/?$/)
  if (m) {
    const lat = Number(m[1]), lon = Number(m[2])
    for (const [code, a] of Object.entries(AIRPORTS)) if (Math.abs(a.lat - lat) < 0.01 && Math.abs(a.lon - lon) < 0.01) return code
  }
  return null
}

export default {
  async fetch(request, env) {
    const cors = corsHeaders(request, env)
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
    if (request.method !== 'GET') return json({ error: 'GET only' }, 405, cors)
    const url = new URL(request.url)
    if (url.pathname === '/health' || url.pathname === '/') return json({ ok: true, airports: Object.keys(AIRPORTS) }, 200, cors)
    const code = codeFromPath(url.pathname)
    if (!code) return json({ error: 'Only /airport/HYD, /airport/LHR and /airport/DFW are served.' }, 404, cors)
    const ip = request.headers.get('cf-connecting-ip') || 'unknown'
    if (rateLimited(ip)) return json({ error: 'Too many requests; slow down.' }, 429, { ...cors, 'retry-after': '30' })
    const ttl = Math.max(1, Number(env.CACHE_SECONDS || 3)) * 1000
    try {
      const d = await aircraft(code, ttl)
      return json({ ac: d.body, source: d.source, now: d.at / 1000, age: (Date.now() - d.at) / 1000, stale: !!d.stale }, 200,
        { ...cors, 'cache-control': `public, max-age=${Math.round(ttl / 1000)}` })
    } catch (e) {
      return json({ error: 'Upstream unavailable', detail: String(e.message || e) }, 502, { ...cors, 'cache-control': 'no-store' })
    }
  },
}
