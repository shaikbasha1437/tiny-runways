import { CONFIG } from './config.js'
import { step, angleLerp } from './geo.js'

// Normalise a readsb-style aircraft record into the compact row used everywhere.
function rowFromReadsb(a) {
  if (a.lat == null || a.lon == null) return null
  const alt = a.alt_baro === 'ground' ? -1 : (typeof a.alt_baro === 'number' ? a.alt_baro : null)
  return [a.hex, (a.flight || '').trim(), a.r || '', a.t || '', a.lat, a.lon, alt, a.gs ?? null, a.track ?? a.true_heading ?? null, a.baro_rate ?? a.geom_rate ?? null, a.squawk || '', a.category || '']
}
const rec = (r, t) => ({ hex: r[0], flight: r[1], reg: r[2], type: r[3], lat: r[4], lon: r[5], alt: r[6], gs: r[7], track: r[8], rate: r[9], squawk: r[10], cat: r[11], t })

async function getJSON(url, ms = 8000) {
  const c = new AbortController()
  const timer = setTimeout(() => c.abort(), ms)
  try {
    const r = await fetch(url, { signal: c.signal, cache: 'no-store' })
    if (!r.ok) throw new Error(`HTTP ${r.status}`)
    return await r.json()
  } finally { clearTimeout(timer) }
}

const DIRECT = [
  { name: 'adsb.fi', url: (a, nm) => `https://opendata.adsb.fi/api/v2/lat/${a.lat}/lon/${a.lon}/dist/${nm}`, key: 'aircraft' },
  { name: 'adsb.lol', url: (a, nm) => `https://api.adsb.lol/v2/point/${a.lat}/${a.lon}/${nm}`, key: 'ac' },
]
// The public APIs don't send CORS headers today, so direct calls are opt-in (?direct=1)
// rather than a request that is certain to fail on every page load.
let directBlocked = !new URLSearchParams(location.search).has('direct')

/**
 * Feed modes:
 *  live   – polled every few seconds from a relay (or a direct API, if the browser is allowed to read it)
 *  replay – recorded positions: a recent rolling window played a few minutes behind real time
 *           ("near live"), or an older capture replayed in a loop
 *  demo   – clearly labelled simulated traffic, only when the user asks for it
 *  none   – nothing available
 */
export class Feed {
  constructor(airport, onStatus) {
    this.airport = airport
    this.onStatus = onStatus
    this.mode = 'loading'
    this.tracks = new Map() // hex -> {samples:[rec...]}
    this.stopped = false
    const relay = new URLSearchParams(location.search).get('relay')
    this.relay = (relay || CONFIG.RELAY_URL || '').replace(/\/$/, '')
  }

  async start() {
    if (this.relay && await this.tryLive('relay', () => getJSON(`${this.relay}/airport/${this.airport.code}`))) return
    if (!directBlocked) {
      for (const s of DIRECT) {
        if (await this.tryLive(s.name, async () => { const j = await getJSON(s.url(this.airport, CONFIG.RADIUS_NM), 5000); return { ac: j[s.key] } })) return
      }
      directBlocked = true
    }
    if (await this.loadReplay()) return
    this.setMode('none', { reason: 'No live feed or recent capture could be loaded.' })
  }

  stop() { this.stopped = true; clearTimeout(this.timer) }

  setMode(mode, extra = {}) { this.mode = mode; this.status = { mode, ...extra }; this.onStatus?.(this.status) }

  async tryLive(source, fn) {
    try {
      const j = await fn()
      this.ingest((j.ac || j.aircraft || []).map(rowFromReadsb).filter(Boolean), Date.now() / 1000)
      this.pollMs = CONFIG.POLL_MS
      this.setMode('live', { source, upstream: j.source, updated: Date.now() })
      const loop = async () => {
        if (this.stopped) return
        try {
          const j2 = await fn()
          this.ingest((j2.ac || j2.aircraft || []).map(rowFromReadsb).filter(Boolean), Date.now() / 1000)
          this.setMode('live', { source, upstream: j2.source, updated: Date.now() })
        } catch (e) {
          this.setMode('live', { ...this.status, error: String(e.message || e) })
        }
        this.timer = setTimeout(loop, CONFIG.POLL_MS)
      }
      this.timer = setTimeout(loop, CONFIG.POLL_MS)
      return true
    } catch { return false }
  }

  ingest(rows, t) {
    const seen = new Set()
    for (const r of rows) {
      const k = r[0]; seen.add(k)
      let tr = this.tracks.get(k)
      if (!tr) { tr = { samples: [] }; this.tracks.set(k, tr) }
      tr.samples.push(rec(r, t))
      if (tr.samples.length > 3) tr.samples.shift()
    }
    for (const [k, tr] of this.tracks) if (!seen.has(k) && t - tr.samples.at(-1).t > 60) this.tracks.delete(k)
  }

  // Newest of the rolling window on the live-data branch and the capture published with the site.
  // The branch URL sits behind a five-minute CDN cache, so look up the branch's current commit first
  // (60 unauthenticated API calls an hour per visitor; polled every 75 s) and read the files at that
  // commit, which are never stale. If the API says no (rate limit), fall back to the cached branch URL.
  async fetchCapture() {
    const code = this.airport.code, v = Math.floor(Date.now() / 60000)
    const urls = [`data/live/${code}.json?v=${v}`]
    let fresh = false
    if (CONFIG.LIVE_DATA_URL) {
      const sha = await liveSha()
      fresh = !!sha
      urls.unshift(sha ? CONFIG.LIVE_DATA_URL.replace(/\/live-data\/$/, `/${sha}/`) + `${code}.json` : `${CONFIG.LIVE_DATA_URL}${code}.json`)
    }
    const docs = (await Promise.allSettled(urls.map((u) => getJSON(u, 25000)))).map((r) => r.value).filter((d) => d?.frames?.length)
    const doc = docs.sort((a, b) => b.captured_at - a.captured_at)[0] || null
    if (doc) doc._buffer = fresh ? 180 : 330
    return doc
  }

  async loadReplay() {
    const doc = await this.fetchCapture().catch(() => null)
    if (!doc) return false
    this.useReplay(doc)
    // the window is rewritten every minute; the CDN in front of it refreshes within five
    const poll = async () => {
      if (this.stopped) return
      try {
        const d2 = await this.fetchCapture()
        if (d2 && d2.captured_at > this.replay.capturedAt) this.useReplay(d2)
      } catch { /* keep the old one */ }
      this.timer = setTimeout(poll, 75000)
    }
    this.timer = setTimeout(poll, 75000)
    return true
  }

  useReplay(doc) {
    const byHex = new Map()
    for (const f of doc.frames) for (const r of f.ac) {
      if (!byHex.has(r[0])) byHex.set(r[0], [])
      byHex.get(r[0]).push(rec(r, f.t))
    }
    const t0 = doc.frames[0].t, t1 = doc.frames.at(-1).t, now = Date.now() / 1000
    // A recent window plays back continuously at a fixed delay behind real time ("near live").
    // An old capture, or one that has run out, loops instead and is labelled as a recording.
    let delay = null, target = null
    if (now - t1 < 900 && t1 - t0 > 90) {
      // play far enough behind the newest frame that the next window arrives before this one runs out
      target = now - t1 + Math.min(t1 - t0 - 15, doc._buffer || 330)
      const old = this.replay?.delay
      delay = old != null && now - old >= t0 && now - old <= t1 ? old : target
    }
    this.replay = { byHex, t0, t1, span: Math.max(10, t1 - t0 + 10), wallStart: performance.now() / 1000, capturedAt: doc.captured_at, sources: doc.sources, delay, target: target != null ? target - now : null, last: now }
    this.setMode('replay', { capturedAt: doc.captured_at, sources: doc.sources, frames: doc.frames.length, span: t1 - t0, delay })
  }

  startDemo() {
    this.stop(); this.stopped = false
    this.tracks.clear()
    this.demo = makeDemo(this.airport)
    this.setMode('demo', {})
  }

  // Current interpolated state of every aircraft.
  snapshot() {
    const now = Date.now() / 1000
    const out = []
    if (this.mode === 'live') {
      for (const tr of this.tracks.values()) {
        const s = tr.samples.at(-1)
        const dt = Math.min(Math.max(0, now - s.t), 20)
        out.push(extrapolate(s, dt))
      }
    } else if (this.mode === 'replay' && this.replay) {
      const R = this.replay
      if (R.delay != null && now - R.delay > R.t1 + 5) {
        // no newer window arrived in time: fall back to looping what we have
        R.delay = null; R.wallStart = performance.now() / 1000
        this.setMode('replay', { ...this.status, delay: null })
      }
      // further behind than needed (stale data at first load): play 10% fast until caught up
      if (R.delay != null && R.target != null) {
        const want = R.target + now, dt = Math.min(1, now - R.last)
        if (R.delay > want + 2) R.delay = Math.max(want, R.delay - dt * 0.1)
        R.last = now
        if (Math.abs(R.delay - (this.status.delay ?? 0)) > 30) this.setMode('replay', { ...this.status, delay: R.delay })
      }
      const tau = R.delay != null ? now - R.delay : R.t0 + ((performance.now() / 1000 - R.wallStart) % R.span)
      for (const list of R.byHex.values()) {
        if (tau < list[0].t - 1 || tau > list.at(-1).t + 10) continue
        let i = 0
        while (i < list.length - 1 && list[i + 1].t <= tau) i++
        const a = list[i], b = list[i + 1]
        if (!b || tau < a.t) { out.push(extrapolate(a, Math.max(-5, Math.min(10, tau - a.t)))); continue }
        const f = (tau - a.t) / (b.t - a.t)
        const p = { ...b }
        p.lat = a.lat + (b.lat - a.lat) * f
        p.lon = a.lon + (b.lon - a.lon) * f
        p.alt = a.alt === -1 || b.alt === -1 ? (f < 0.5 ? a.alt : b.alt) : (a.alt != null && b.alt != null ? a.alt + (b.alt - a.alt) * f : b.alt)
        if (a.track != null && b.track != null) p.track = angleLerp(a.track, b.track, f)
        if (a.gs != null && b.gs != null) p.gs = a.gs + (b.gs - a.gs) * f
        out.push(p)
      }
    } else if (this.mode === 'demo' && this.demo) {
      return this.demo(now)
    }
    return out
  }
}

let shaCache = { t: 0, sha: null }
async function liveSha() {
  if (Date.now() - shaCache.t < 60000) return shaCache.sha
  shaCache.t = Date.now()
  try {
    const repo = CONFIG.LIVE_DATA_URL.match(/githubusercontent\.com\/([^/]+\/[^/]+)\//)?.[1]
    const r = await fetch(`https://api.github.com/repos/${repo}/commits/live-data`, { headers: { Accept: 'application/vnd.github.sha' }, cache: 'no-store' })
    shaCache.sha = r.ok ? (await r.text()).trim().slice(0, 40) : null
  } catch { shaCache.sha = null }
  return shaCache.sha
}

function extrapolate(s, dt) {
  if (!s.gs || s.track == null || dt === 0) return { ...s }
  const [lat, lon] = step(s.lat, s.lon, s.track, s.gs * 0.514444 * dt)
  const p = { ...s, lat, lon }
  if (s.alt > 0 && s.rate) p.alt = Math.max(0, s.alt + (s.rate / 60) * dt)
  return p
}

// Simulated traffic for demo mode only: circuits around the field. Always labelled on screen.
function makeDemo(ap) {
  const planes = []
  const names = { HYD: ['IGO', 'AIC', 'AKJ', 'SEJ', 'QTR', 'UAE'], LHR: ['BAW', 'VIR', 'AAL', 'DLH', 'EIN', 'QTR'], DFW: ['AAL', 'ENY', 'SKW', 'DAL', 'UAL', 'SWA'] }[ap.code]
  for (let i = 0; i < 10; i++) planes.push({ hex: 'demo' + i, flight: `${names[i % names.length]}${100 + i * 37}`, type: i % 4 === 0 ? 'B77W' : 'A320', phase: i / 10, cat: i % 4 === 0 ? 'A5' : 'A3' })
  return (now) => planes.map((p) => {
    const ph = (now / 240 + p.phase) % 1
    const ang = ph * 360
    const rKm = 6 + 2 * Math.sin(ph * Math.PI * 2)
    const [lat, lon] = step(ap.lat, ap.lon, ang, rKm * 1000)
    return { ...p, reg: 'DEMO', lat, lon, alt: ap.elevFt + 1500 + 3000 * (0.5 + 0.5 * Math.sin(ph * 12)), gs: 180, track: (ang + 90) % 360, rate: 0, squawk: '', t: now }
  })
}
