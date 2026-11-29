// Optional live relay, written as a Cloudflare Worker (any small server works the same way).
// It forwards /point/{lat}/{lon}/{nm} to a public readsb-style API and adds the CORS header
// the browser needs. Responses are cached for a few seconds so many visitors share one upstream call.
// Check that the upstream allows requests from your host and respect its rate limits.
// Then set RELAY_URL in js/config.js (or open the page with ?relay=https://your-worker.example).
const UPSTREAMS = [
  (lat, lon, nm) => [`https://opendata.adsb.fi/api/v2/lat/${lat}/lon/${lon}/dist/${nm}`, 'aircraft'],
  (lat, lon, nm) => [`https://api.adsb.lol/v2/point/${lat}/${lon}/${nm}`, 'ac'],
]

export default {
  async fetch(request) {
    const m = new URL(request.url).pathname.match(/^\/point\/(-?\d{1,2}(?:\.\d+)?)\/(-?\d{1,3}(?:\.\d+)?)\/(\d{1,2})$/)
    const headers = { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=4' }
    if (!m) return new Response('{"error":"use /point/{lat}/{lon}/{nm}"}', { status: 404, headers })
    const nm = Math.min(Number(m[3]), 40)
    for (const up of UPSTREAMS) {
      const [url, key] = up(m[1], m[2], nm)
      try {
        const r = await fetch(url, { headers: { 'user-agent': 'tiny-runways-relay' }, cf: { cacheTtl: 4, cacheEverything: true } })
        if (!r.ok) continue
        const j = await r.json()
        return new Response(JSON.stringify({ ac: j[key] || [] }), { headers })
      } catch { /* try the next upstream */ }
    }
    return new Response('{"error":"upstream unavailable"}', { status: 502, headers })
  },
}
