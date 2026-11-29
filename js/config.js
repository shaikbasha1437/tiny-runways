// Optional live relay. Public ADS-B APIs send no CORS headers, so a page on
// GitHub Pages cannot read them directly. If you run a small relay that
// answers `${RELAY_URL}/airport/{HYD|LHR|DFW}` from a readsb-style API
// (relay/worker.js, deployed with relay/wrangler.toml), put its URL here or pass ?relay=https://... in the
// page URL, and the planes update every few seconds instead of replaying the
// latest recorded capture.
export const CONFIG = {
  RELAY_URL: '',
  POLL_MS: 5000,
  RADIUS_NM: 25,
}
