// Local flat projection around the airport reference point.
// Scene units: 1 unit = 10 m. +x = east, -z = north, +y = up.
export const UNIT = 10
const R = 6378137
export function makeProjector(ref) {
  const k = Math.cos((ref.lat * Math.PI) / 180)
  return {
    toXZ(lat, lon) {
      const e = ((lon - ref.lon) * Math.PI / 180) * R * k
      const n = ((lat - ref.lat) * Math.PI / 180) * R
      return [e / UNIT, -n / UNIT]
    },
  }
}
export function distNm(lat1, lon1, lat2, lon2) {
  const toR = Math.PI / 180
  const dLat = (lat2 - lat1) * toR, dLon = (lon2 - lon1) * toR
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * toR) * Math.cos(lat2 * toR) * Math.sin(dLon / 2) ** 2
  return (2 * 6371 * Math.asin(Math.sqrt(a))) / 1.852
}
export function bearing(lat1, lon1, lat2, lon2) {
  const toR = Math.PI / 180
  const y = Math.sin((lon2 - lon1) * toR) * Math.cos(lat2 * toR)
  const x = Math.cos(lat1 * toR) * Math.sin(lat2 * toR) - Math.sin(lat1 * toR) * Math.cos(lat2 * toR) * Math.cos((lon2 - lon1) * toR)
  return ((Math.atan2(y, x) / toR) + 360) % 360
}
// Move a lat/lon by a distance (m) along a true track (deg).
export function step(lat, lon, trackDeg, meters) {
  const t = (trackDeg * Math.PI) / 180
  const dn = Math.cos(t) * meters, de = Math.sin(t) * meters
  return [lat + (dn / R) * 180 / Math.PI, lon + (de / (R * Math.cos(lat * Math.PI / 180))) * 180 / Math.PI]
}
export function angleLerp(a, b, f) {
  const d = ((((b - a) % 360) + 540) % 360) - 180
  return (a + d * f + 360) % 360
}
export function makeUnprojector(ref) {
  const k = Math.cos((ref.lat * Math.PI) / 180)
  return (x, z) => [ref.lat - (z * UNIT / R) * 180 / Math.PI, ref.lon + (x * UNIT / (R * k)) * 180 / Math.PI]
}
