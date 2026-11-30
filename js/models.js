import * as THREE from 'three'
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'

// Low-poly aircraft built from the measurements in types.js. Everything is built in metres with
// the nose towards -z, then scaled to scene units (1 = 10 m). Each vertex carries a colour; two
// marker values stand for the airline's tail colour and engine colour, filled in per aircraft
// by the shader in fleet.js.

const PAL = { body: '#f8f8f6', wings: '#cfd4da', dark: '#27303b', gear: '#3b424b', skid: '#3b424b', spinner: '#e9ecef', tyre: '#22262b' }
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }

// Paint slots, read by the fleet shader: r >= 0 is a plain colour; r = -1 tail (g = height, b = chord
// fraction, for tail art), -2 engines, -3/-4 fuselage with/without cabin windows (g = height around
// the body, b = metres from the nose), -5/-6 the same without cockpit glass, -7 landing gear.
function paint(g, slot) {
  if (slot === 'tail' && !g.attributes.color) g = tailCoords(g)
  const keep = slot === 'keep' || slot === 'tail'
  g = g.index ? g.toNonIndexed() : g
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && !(keep && k === 'color')) g.deleteAttribute(k)
  if (!g.attributes.normal) g.computeVertexNormals()
  if (keep) return g
  const n = g.attributes.position.count, arr = new Float32Array(n * 3)
  let c
  if (slot === 'eng') c = [-2, 0, 0]
  else if (slot === 'gear') c = [-7, 0, 0]
  else { const col = new THREE.Color(PAL[slot]); c = [col.r, col.g, col.b] }
  for (let i = 0; i < n; i++) arr.set(c, i * 3)
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3))
  return g
}
// height and chord fractions over a tail surface, in its own (untranslated) frame
function tailCoords(g) {
  g.computeBoundingBox()
  const b = g.boundingBox, p = g.attributes.position, a = new Float32Array(p.count * 3)
  const hy = Math.max(1e-3, b.max.y - b.min.y), hz = Math.max(1e-3, b.max.z - b.min.z)
  for (let i = 0; i < p.count; i++) a.set([-1, (p.getY(i) - b.min.y) / hy, (p.getZ(i) - b.min.z) / hz], i * 3)
  g.setAttribute('color', new THREE.BufferAttribute(a, 3))
  return g
}
const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z)

function fuselage(s, cy) {
  const R = s.D / 2, dd = s.dd || 1
  const g = new THREE.CylinderGeometry(1, 1, 1, 22, 44)
  g.rotateX(Math.PI / 2) // axis along z, nose at -z
  // crowd the rings towards the nose and tail, where the shape changes
  const q = g.attributes.position
  for (let i = 0; i < q.count; i++) { const u = q.getZ(i) + 0.5; q.setZ(i, 0.45 * u + 0.55 * (0.5 - 0.5 * Math.cos(Math.PI * u)) - 0.5) }
  const tn = { blunt: 0.085, smooth: 0.1, pointed: 0.11, sharp: 0.15, round: 0.09, ga: 0.13 }[s.nose] ?? 0.1
  const tt = s.tailStart ?? (s.eng?.mount === 'rear' || s.eng?.mount === 'rear3' ? 0.7 : 0.74)
  const p = g.attributes.position
  const col = new Float32Array(p.count * 3)
  const mark = (s.windows === 'none' || s.nose === 'ga' ? -4 : -3) - (s.hump || s.nose === 'ga' ? 2 : 0)
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), t = p.getZ(i) + 0.5
    col.set([mark - s.L / 1000, (y + 1) / 2, t * s.L], i * 3)
    let r = 1, up = 0
    if (t < tn) {
      const u = t / tn
      r = s.nose === 'sharp' ? Math.pow(u, 0.7) : s.nose === 'pointed' ? Math.pow(Math.sin(u * Math.PI / 2), 0.8) : Math.sqrt(1 - (1 - u) * (1 - u))
      up = -(1 - r) * 0.18
    } else if (t > tt) {
      const u = (t - tt) / (1 - tt)
      r = 1 - u * (s.nose === 'ga' ? 0.85 : 0.8)
      up = u * 0.42
    }
    let yy = y * r * R * dd
    if (s.hump && y > 0) {
      // the 747's upper deck (or the Beluga's cargo hold): a bulge over the front of the fuselage
      const u = t / s.hump, bell = smooth(0.06, 0.3, u) * (1 - smooth(0.78, 1, u))
      yy += y * bell * R * (s.humpH ?? 0.55)
    }
    p.setXYZ(i, x * r * R, cy + yy + up * R * dd, (t - 0.5) * s.L)
  }
  g.computeVertexNormals()
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  return g
}

function wingGeom(S, root, tip, sweepOff, thick, raked) {
  const h = S / 2, s = new THREE.Shape()
  const right = raked
    ? [[h * 0.86, root / 2 - sweepOff * 0.86], [h, root / 2 - sweepOff - tip * 0.35], [h, root / 2 - sweepOff - tip * 0.6], [h * 0.86, root / 2 - sweepOff * 0.86 - (tip + (root - tip) * 0.14)]]
    : [[h, root / 2 - sweepOff], [h, root / 2 - sweepOff - tip]]
  s.moveTo(0, root / 2)
  for (const [x, y] of right) s.lineTo(x, y)
  s.lineTo(0, -root / 2)
  for (const [x, y] of [...right].reverse()) s.lineTo(-x, y)
  s.closePath()
  const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: false })
  g.rotateX(-Math.PI / 2) // shape y -> -z, extrusion -> +y
  return g
}
function finGeom(height, root, tip, sweepOff, thick) {
  const s = new THREE.Shape()
  s.moveTo(root / 2, 0); s.lineTo(root / 2 - sweepOff, height); s.lineTo(root / 2 - sweepOff - tip, height); s.lineTo(-root / 2, 0); s.closePath()
  const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: false })
  g.translate(0, 0, -thick / 2)
  g.rotateY(Math.PI / 2) // chord along z, leading edge forward (-z)
  return g
}
function nacelle(r, len, flat = 1) {
  const g = new THREE.CylinderGeometry(r * 0.78, r, len, 10)
  g.rotateX(-Math.PI / 2) // wide end forward
  g.scale(1, flat, 1)
  return g
}
function intake(r, flat = 1) {
  return new THREE.CylinderGeometry(r * 0.8, r * 0.8, 0.06, 10).rotateX(Math.PI / 2).scale(1, flat, 1)
}
function propeller(dia, blades, x, y, z, parts) {
  for (let k = 0; k < blades; k++) {
    const b = new THREE.BoxGeometry(Math.max(0.12, dia * 0.06), dia / 2, 0.05)
    b.translate(0, dia / 4, 0); b.rotateZ((k / blades) * Math.PI * 2 + 0.3); b.translate(x, y, z)
    parts.push(paint(b, 'dark'))
  }
  const sp = new THREE.ConeGeometry(Math.max(0.12, dia * 0.07), Math.max(0.3, dia * 0.16), 10).rotateX(-Math.PI / 2).translate(x, y, z - 0.08)
  parts.push(paint(sp, 'spinner'))
}

function airplane(s) {
  const parts = []
  const R = s.D / 2, dd = s.dd || 1
  const cy = R * dd + Math.max(0.6, s.D * 0.38) // fuselage centre above the ground
  const z0 = -s.L / 2
  parts.push(paint(fuselage(s, cy), 'keep'))

  // wing
  const high = s.wing === 'high'
  const wy = high ? cy + R * 0.78 : s.wing === 'low' && s.nose === 'ga' ? cy - R * 0.75 : cy - R * 0.45
  const thick = Math.max(0.12, s.root * 0.06)
  const sweepOff = (s.S / 2) * Math.tan((s.sweep || 0) * Math.PI / 180)
  const tip = s.root * (s.tipR ?? 0.3)
  const wingLE = z0 + s.wingZ * s.L
  parts.push(paint(wingGeom(s.S, s.root, tip, sweepOff, thick, s.wl === 'raked').translate(0, wy, wingLE + s.root / 2), 'wings'))
  const leAt = (f) => wingLE + f * sweepOff // leading edge z at a fraction of the half-span
  const tipZ = wingLE + sweepOff + tip / 2

  // winglets
  const wlH = s.S * 0.065
  const addWinglet = (h, down) => {
    for (const sgn of [-1, 1]) {
      const g = finGeom(h, tip * 0.9, tip * 0.35, tip * 0.55, 0.1)
      if (down) g.scale(1, -1, 1)
      g.rotateZ(-sgn * (s.wl === 'curved' ? 0.32 : 0.12) * (down ? -1 : 1))
      g.translate(sgn * s.S / 2, wy + thick, tipZ)
      parts.push(paint(g, 'tail'))
    }
  }
  if (s.wl === 'blended' || s.wl === 'curved') addWinglet(wlH * (s.wl === 'curved' ? 1.05 : 1))
  if (s.wl === 'split') { addWinglet(wlH); addWinglet(wlH * 0.45, true) }
  if (s.wl === 'fence') { addWinglet(wlH * 0.4); addWinglet(wlH * 0.3, true) }

  // tail
  const finH = s.fin, finRoot = finH * 1.05, finTip = finRoot * 0.38
  const finSweep = finH * Math.tan(((s.sweep || 0) + 10) * Math.PI / 180)
  const finZ = s.L / 2 - finRoot / 2 - s.L * 0.03
  const finY = cy + R * dd * 0.35
  parts.push(paint(finGeom(finH, finRoot, finTip, finSweep, Math.max(0.12, s.D * 0.05)).translate(0, finY, finZ), 'tail'))
  const hsS = s.S * s.hs, hsRoot = finRoot * 0.75
  const hsSweep = (hsS / 2) * Math.tan(((s.sweep || 0) + 3) * Math.PI / 180)
  let hsY = cy + R * 0.15, hsZ = s.L / 2 - hsRoot * 0.75 - s.L * 0.02
  if (s.tail === 'T') { hsY = finY + finH - 0.05; hsZ = finZ - finRoot / 2 + finSweep + (finTip - hsRoot * 0.85) / 2 }
  if (s.tail === 'cross') { hsY = finY + finH * 0.4; hsZ = finZ - finRoot / 2 + finSweep * 0.4 + finRoot * 0.08 }
  parts.push(paint(wingGeom(hsS, hsRoot, hsRoot * 0.4, hsSweep, Math.max(0.08, thick * 0.7), false).translate(0, hsY, hsZ + hsRoot / 2), 'wings'))

  // engines
  const e = s.eng || {}
  const podOnWing = (f, prop) => {
    for (const sgn of [-1, 1]) {
      const x = sgn * f * s.S / 2, le = leAt(f)
      if (prop) {
        // turboprop nacelle through the wing, propeller in front
        const ny = high ? wy - e.r * 0.3 : wy + e.r * 0.2
        const nz = le + e.len * 0.18
        parts.push(paint(nacelle(e.r, e.len, 1).translate(x, ny, nz), 'eng'))
        propeller(e.prop, e.blades || 4, x, ny, nz - e.len / 2 - 0.12, parts)
      } else {
        const ny = wy - e.r * 1.05, nz = le - e.len * 0.18
        parts.push(paint(nacelle(e.r, e.len, e.flat || 1).translate(x, ny, nz), 'eng'))
        parts.push(paint(intake(e.r, e.flat || 1).translate(x, ny, nz - e.len / 2 - 0.02), 'dark'))
        parts.push(paint(box(0.25 * e.r, e.r * 0.9, e.len * 0.55, x, wy - e.r * 0.35, nz + e.len * 0.15), 'wings'))
      }
    }
  }
  const podOnTail = (x, y, z) => {
    parts.push(paint(nacelle(e.r, e.len, 1).translate(x, y, z), 'eng'))
    parts.push(paint(intake(e.r).translate(x, y, z - e.len / 2 - 0.02), 'dark'))
  }
  if (e.mount === 'wing') for (const f of e.at) podOnWing(f, false)
  if (e.mount === 'prop') for (const f of e.at) podOnWing(f, true)
  if (e.mount === 'tri') {
    podOnWing(e.at[0], false)
    podOnTail(0, finY + e.r * 0.7, finZ - finRoot * 0.42)
  }
  if (e.mount === 'rear' || e.mount === 'rear3') {
    const z = s.L / 2 - s.L * 0.2 - e.len / 2, x = R + e.r * 1.3, y = cy + R * 0.25
    for (const sgn of [-1, 1]) {
      podOnTail(sgn * x, y, z)
      parts.push(paint(box(e.r * 1.4, e.r * 0.35, e.len * 0.5, sgn * (R + e.r * 0.4), y, z + e.len * 0.1), 'wings'))
    }
    if (e.mount === 'rear3') podOnTail(0, cy + R * 0.95, z + e.len * 0.15)
  }
  if (e.mount === 'nose') propeller(e.prop, e.blades || 2, 0, cy, z0 - 0.15, parts)

  // cockpit glass, cabin windows, a touch of livery forward of the wing
  const noseLen = ({ blunt: 0.085, smooth: 0.1, pointed: 0.11, sharp: 0.15, round: 0.09, ga: 0.13 }[s.nose] ?? 0.1) * s.L
  if (s.nose === 'ga') {
    parts.push(paint(box(s.D * 0.85, s.D * 0.32, s.L * 0.16, 0, cy + R * 0.72, z0 + s.L * 0.28), 'dark'))
  } else if (s.hump) {
    // the 747 flies from the upper deck
    parts.push(paint(box(R * 0.9, R * 0.16, noseLen * 0.4, 0, cy + R * (s.humpH ? 1.2 : 1.32), z0 + noseLen * 1.15).rotateX(0), 'dark'))
  }
  if (s.hump && !s.humpH && s.windows !== 'none') for (const sgn of [-1, 1]) parts.push(paint(box(0.05, Math.max(0.1, R * 0.1), s.L * s.hump * 0.45, sgn * R * 0.66, cy + R * 1.3, z0 + s.L * s.hump * 0.55), 'dark'))
  // main landing gear: two, four or six wheels a side
  if (s.gear) {
    // legs from the wing (or fuselage pods on high-wing aircraft) down to bogies of 2, 4 or 6 wheels
    const axles = { two: 1, four: 2, six: 3 }[s.gear], wr = Math.max(0.3, Math.min(0.68, s.D * 0.11))
    const gy = high ? cy - R * 0.4 : wy, gx = high ? R * 0.95 : Math.max(R * 0.75, s.S * 0.085)
    const gz = wingLE + s.root * 0.72
    const wheel = () => new THREE.CylinderGeometry(wr, wr, wr * 0.7, 12).rotateZ(Math.PI / 2)
    for (const sgn of [-1, 1]) {
      parts.push(paint(box(0.18, gy, 0.18, sgn * gx, gy / 2, gz), 'gear'))
      for (let a = 0; a < axles; a++) for (const side of [-1, 1]) {
        const az = gz + (a - (axles - 1) / 2) * wr * 2.3
        parts.push(paint(wheel().translate(sgn * gx + side * wr * 0.6, wr, az), 'gear'))
      }
      if (axles > 1) parts.push(paint(box(0.12, 0.12, wr * 2.3 * (axles - 1) + 0.2, sgn * gx, wr, gz), 'gear'))
    }
    const ny = cy - R * 0.8, nz = z0 + s.L * 0.1
    parts.push(paint(box(0.14, ny, 0.14, 0, ny / 2, nz), 'gear'))
    for (const side of [-1, 1]) parts.push(paint(new THREE.CylinderGeometry(wr * 0.75, wr * 0.75, wr * 0.5, 10).rotateZ(Math.PI / 2).translate(side * wr * 0.4, wr * 0.75, nz), 'gear'))
  }

  const nav = [[-s.S / 2, wy + thick, tipZ, 0], [s.S / 2, wy + thick, tipZ, 1], [0, cy + R * 0.3, s.L / 2, 2], [0, cy + R * dd + (s.hump ? R * 0.5 : 0) + 0.2, 0, 3]]
  return { parts, nav, len: s.L, span: s.S }
}

function helicopter(s) {
  const parts = [], R = s.D / 2, cy = R + 0.5
  const body = new THREE.SphereGeometry(1, 14, 10)
  body.scale(R, R * 1.05, s.L * 0.24).translate(0, cy, -s.L * 0.14)
  parts.push(paint(body, 'tail'))
  const boom = new THREE.CylinderGeometry(R * 0.18, R * 0.4, s.L * 0.52, 8).rotateX(Math.PI / 2).translate(0, cy + R * 0.3, s.L * 0.22)
  parts.push(paint(boom, 'tail'))
  parts.push(paint(finGeom(R * 1.5, s.L * 0.09, s.L * 0.05, R * 0.8, 0.1).translate(0, cy + R * 0.2, s.L * 0.45), 'tail'))
  parts.push(paint(box(s.L * 0.18, 0.06, s.L * 0.05, 0, cy + R * 0.35, s.L * 0.4), 'tail'))
  parts.push(paint(new THREE.SphereGeometry(R * 0.85, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(-Math.PI / 2).scale(1, 0.8, 1).translate(0, cy + R * 0.15, -s.L * 0.3), 'dark'))
  // main rotor blades and hub, tail rotor
  const hubY = cy + R * 1.25
  parts.push(paint(new THREE.CylinderGeometry(R * 0.25, R * 0.3, R * 0.5, 8).translate(0, hubY - R * 0.2, -s.L * 0.12), 'skid'))
  for (let k = 0; k < s.blades; k++) {
    const b = box(s.rotor / 2, 0.06, Math.max(0.25, s.rotor * 0.028), s.rotor / 4, 0, 0)
    b.rotateY((k / s.blades) * Math.PI * 2 + 0.4); b.translate(0, hubY, -s.L * 0.12)
    parts.push(paint(b, 'dark'))
  }
  const tr = s.rotor * 0.18
  for (let k = 0; k < 2; k++) parts.push(paint(box(0.05, tr, 0.12, 0, 0, 0).rotateX(k * Math.PI / 2).translate(R * 0.3, cy + R * 0.8, s.L * 0.47), 'dark'))
  for (const sgn of [-1, 1]) parts.push(paint(box(0.08, 0.08, s.L * 0.32, sgn * R * 0.85, 0.08, -s.L * 0.12), 'skid'))
  const nav = [[-R, cy, -s.L * 0.1, 0], [R, cy, -s.L * 0.1, 1], [0, cy + R * 0.4, s.L * 0.5, 2], [0, cy + R * 1.05, 0, 3]]
  return { parts, nav, len: s.L, span: s.rotor }
}

function vehicle(s) {
  const parts = [paint(box(s.D, s.D * 0.8, s.L, 0, s.D * 0.45, 0), 'tail'), paint(box(s.D * 0.92, s.D * 0.35, s.L * 0.22, 0, s.D * 0.95, -s.L * 0.34), 'dark')]
  return { parts, nav: [], len: s.L, span: s.D }
}

const cache = new Map()
/** Geometry for one resolved type: { geo, shell, len, span, nav } in scene units at true size. */
export function buildModel(t) {
  if (cache.has(t.key)) return cache.get(t.key)
  const s = t.spec
  const m = s.vehicle ? vehicle(s) : s.heli ? helicopter(s) : airplane(s)
  const geo = mergeGeometries(m.parts)
  geo.scale(0.1, 0.1, 0.1)
  geo.computeBoundingSphere()
  // a closed, smooth-normal copy for the outline shell
  const solid = m.parts.filter((g) => g.attributes.color.getX(0) !== -7)
  const shellSrc = mergeGeometries(solid.map((g) => { const c = new THREE.BufferGeometry(); c.setAttribute('position', g.attributes.position); return c }))
  shellSrc.scale(0.1, 0.1, 0.1)
  const shell = mergeVertices(shellSrc, 1e-3); shell.computeVertexNormals()
  const out = { geo, shell, len: m.len / 10, span: m.span / 10, nav: m.nav.map(([x, y, z, k]) => [x / 10, y / 10, z / 10, k]) }
  cache.set(t.key, out)
  return out
}
