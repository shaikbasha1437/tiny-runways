// Sun position (elevation, azimuth in degrees) for a time and place,
// using the usual low-precision solar coordinate formulas.
export function sunPosition(date, lat, lon) {
  const rad = Math.PI / 180
  const d = date.getTime() / 86400000 - 10957.5 // days since J2000.0
  const g = (357.529 + 0.98560028 * d) * rad
  const q = 280.459 + 0.98564736 * d
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * rad
  const e = (23.439 - 0.00000036 * d) * rad
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L))
  const dec = Math.asin(Math.sin(e) * Math.sin(L))
  const gmst = (18.697374558 + 24.06570982441908 * d) % 24
  const lst = (gmst * 15 + lon) * rad
  const ha = lst - ra
  const phi = lat * rad
  const el = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(ha))
  const az = Math.atan2(-Math.sin(ha), Math.tan(dec) * Math.cos(phi) - Math.sin(phi) * Math.cos(ha))
  return { elevation: el / rad, azimuth: ((az / rad) + 360) % 360 }
}
