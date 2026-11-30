import * as THREE from 'three'
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'

// Low-poly aircraft built from the measurements in types.js. Everything is built in metres with
// the nose towards -z, then scaled to scene units (1 = 10 m). Each vertex carries a colour; two
// marker values stand for the airline's tail colour and engine colour, filled in per aircraft
// by the shader in fleet.js.

const PAL = { body: '#f8f8f6', wings: '#cfd4da', pylon: '#b8bec6', dark: '#27303b', gear: '#3b424b', skid: '#3b424b', spinner: '#e9ecef', tyre: '#22262b' }
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }

// Paint slots, read by the fleet shader: r >= 0 is a plain colour; r = -1 tail (g = height, b = chord
// fraction, for tail art), -2 engines (g = fraction along the nacelle), -3/-4 fuselage with/without
// cabin windows (g = height around the body, b = metres from the nose), -5/-6 the same without cockpit
// glass, -7 landing gear, -8/-9 wing top/underside and -10/-11 tailplane top/underside (g = fraction of
// the half-span, b = fraction of the chord), -12 wing-to-body fairing.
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
  else if (slot === 'fair') c = [-12, 0, 0]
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

/**
 * A lifting surface (wing or tailplane), both halves, as a lofted airfoil. Root leading edge at the
 * origin, chord along +z. Planform: straight or kinked trailing edge (the unswept inboard section of
 * a jet wing), optional raked tips, dihedral. Vertex colours carry the paint marker plus span and
 * chord fractions, which the fleet shader turns into flaps, ailerons, slats and panel lines.
 */
function lift(half, root, tip, sw, o = {}) {
  const fk = o.kink ? 0.33 : -1, rk = o.raked ? 0.86 : 2
  const teBase = (f) => fk > 0
    ? (f < fk ? root + f * sw * 0.12 : THREE.MathUtils.lerp(root + fk * sw * 0.12, sw + tip, (f - fk) / (1 - fk)))
    : f * sw + root + f * (tip - root)
  const le = (f) => f * sw + (f > rk ? ((f - rk) / (1 - rk)) * tip * 0.35 : 0)
  const te = (f) => (f > rk ? THREE.MathUtils.lerp(teBase(rk), sw + tip * 0.6, (f - rk) / (1 - rk)) : teBase(f))
  const fs = new Set(); for (let i = 0; i <= 16; i++) fs.add(+(i / 16).toFixed(4))
  if (fk > 0) fs.add(fk); if (o.raked) fs.add(rk)
  const F = [...fs].sort((x, y) => x - y)
  const NC = 12, C = []; for (let j = 0; j <= NC; j++) C.push((1 - Math.cos(Math.PI * j / NC)) / 2)
  const yt = (c) => 5 * (0.2969 * Math.sqrt(c) - 0.126 * c - 0.3516 * c * c + 0.2843 * c ** 3 - 0.1036 * c ** 4)
  const dih = Math.tan(((o.dihedral ?? 0) * Math.PI) / 180)
  const pos = [], col = [], idx = []
  const mk = o.marker ?? 8
  const grid = (side, top) => {
    const base = pos.length / 3
    for (const f of F) {
      const z0 = le(f), ch = Math.max(0.05, te(f) - z0)
      const tc = THREE.MathUtils.lerp(o.tc0 ?? 0.12, o.tc1 ?? 0.09, f)
      for (const c of C) {
        const h = Math.max(o.minT ?? 0.03, ch * tc) * yt(c) * (top ? 1 : -0.7) + ch * 0.012 * Math.sin(Math.PI * c)
        pos.push(side * f * half, h + f * half * dih, z0 + c * ch)
        col.push(-(mk + (top ? 0 : 1)), f, c)
      }
    }
    const W = C.length
    // winding chosen so normals face up on the top surface and down underneath, on both halves
    const flip = (side > 0) === top
    for (let i = 0; i < F.length - 1; i++) for (let j = 0; j < W - 1; j++) {
      const a = base + i * W + j, b = a + 1, c = a + W, d = c + 1
      if (flip) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d)
    }
    return base
  }
  for (const side of [-1, 1]) {
    const t = grid(side, true), u = grid(side, false)
    // close the tip
    const W = C.length, last = (F.length - 1) * W
    for (let j = 0; j < W - 1; j++) {
      const a = t + last + j, b = a + 1, c = u + last + j, d = c + 1
      if (side < 0) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  // planform outline (right half, root to tip along the leading edge, back along the trailing edge)
  g.userData.outline = [...F.map((f) => [f * half, le(f)]), ...[...F].reverse().map((f) => [f * half, te(f)])]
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
// Turbofan nacelle turned from a profile: rounded intake lip, full cowl, tapering fan exhaust and a
// core nozzle. Colour g = fraction along the nacelle, so the shader can paint the lip and exhaust.
function nacelle(r, len, flat = 1) {
  const prof = [[0.8, 0], [0.9, 0.012], [0.97, 0.04], [1, 0.1], [1, 0.48], [0.95, 0.7], [0.84, 0.84], [0.66, 0.86], [0.62, 0.9], [0.48, 0.98], [0.3, 1.0]]
  const g = new THREE.LatheGeometry(prof.map(([pr, pz]) => new THREE.Vector2(pr * r, (pz - 0.5) * len)), 22)
  g.rotateX(Math.PI / 2) // lathe axis y -> z, intake forward (-z)
  g.scale(1, flat, 1)
  const p = g.attributes.position, col = new Float32Array(p.count * 3)
  for (let i = 0; i < p.count; i++) col.set([-2, p.getZ(i) / len + 0.5, 0], i * 3)
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  g.deleteAttribute('uv')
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
  const e0 = s.eng || {}
  parts.push(paint(fuselage(s, cy), 'keep'))

  // wing
  const high = s.wing === 'high'
  const wy = high ? cy + R * 0.78 : s.wing === 'low' && s.nose === 'ga' ? cy - R * 0.75 : cy - R * 0.45
  const thick = Math.max(0.12, s.root * 0.06)
  const sweepOff = (s.S / 2) * Math.tan((s.sweep || 0) * Math.PI / 180)
  const tip = s.root * (s.tipR ?? 0.3)
  const wingLE = z0 + s.wingZ * s.L
  const jet = (s.sweep || 0) >= 20 && s.nose !== 'ga'
  const dihedral = high ? 1.5 : s.nose === 'ga' ? 5 : 6
  const wingG = lift(s.S / 2, s.root, tip, sweepOff, { kink: jet && e0.mount === 'wing', raked: s.wl === 'raked', dihedral, minT: 0.1 }).translate(0, wy, wingLE)
  parts.push(paint(wingG, 'keep'))
  const dy = (f) => f * (s.S / 2) * Math.tan(dihedral * Math.PI / 180) // dihedral rise at a span fraction
  const leAt = (f) => wingLE + f * sweepOff // leading edge z at a fraction of the half-span
  const tipZ = wingLE + sweepOff + (s.wl === 'raked' ? tip * 0.47 : tip / 2)

  // winglets
  const wlH = s.S * 0.065
  const addWinglet = (h, down) => {
    for (const sgn of [-1, 1]) {
      const g = finGeom(h, tip * 0.9, tip * 0.35, tip * 0.55, 0.1)
      if (down) g.scale(1, -1, 1)
      g.rotateZ(-sgn * (s.wl === 'curved' ? 0.32 : 0.12) * (down ? -1 : 1))
      g.translate(sgn * s.S / 2, wy + dy(1) + thick * 0.5, tipZ)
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
  const stabG = lift(hsS / 2, hsRoot, hsRoot * 0.4, hsSweep, { marker: 10, dihedral: s.tail === 'T' ? -1 : 5, tc0: 0.1, tc1: 0.08, minT: 0.06 }).translate(0, hsY, hsZ - hsRoot / 2)
  parts.push(paint(stabG, 'keep'))

  // engines
  const e = s.eng || {}
  const podOnWing = (f, prop) => {
    for (const sgn of [-1, 1]) {
      const x = sgn * f * s.S / 2, le = leAt(f)
      if (prop) {
        // turboprop nacelle through the wing, propeller in front
        const ny = (high ? wy - e.r * 0.3 : wy + e.r * 0.2) + dy(f)
        const nz = le + e.len * 0.18
        parts.push(paint(nacelle(e.r, e.len, 1).translate(x, ny, nz), 'keep'))
        propeller(e.prop, e.blades || 4, x, ny, nz - e.len / 2 - 0.12, parts)
      } else {
        const ny = wy + dy(f) - e.r * 1.05, nz = le - e.len * 0.22
        parts.push(paint(nacelle(e.r, e.len, e.flat || 1).translate(x, ny, nz), 'keep'))
        parts.push(paint(intake(e.r * 1.05, e.flat || 1).translate(x, ny, nz - e.len / 2 + 0.04), 'dark'))
        // pylon: a slim fairing from the top of the cowl back under the wing
        parts.push(paint(box(0.22 * e.r, e.r * 0.8, e.len * 0.75, x, wy + dy(f) - e.r * 0.3, nz + e.len * 0.2), 'pylon'))
      }
    }
  }
  const podOnTail = (x, y, z) => {
    parts.push(paint(nacelle(e.r, e.len, 1).translate(x, y, z), 'keep'))
    parts.push(paint(intake(e.r * 1.05).translate(x, y, z - e.len / 2 + 0.04), 'dark'))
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
      parts.push(paint(box(e.r * 1.4, e.r * 0.35, e.len * 0.5, sgn * (R + e.r * 0.4), y, z + e.len * 0.1), 'pylon'))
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

  // flap-track fairings: the canoe-shaped pods under a jet wing that poke out behind the trailing edge
  if (jet && e0.mount !== 'rear' && e0.mount !== 'rear3') {
    const half = s.S / 2, te0 = (f) => wingLE + f * sweepOff + s.root + f * (tip - s.root)
    for (const f of [0.18, 0.45, 0.62, 0.76]) for (const sgn of [-1, 1]) {
      const chord = s.root + f * (tip - s.root), lenC = chord * 0.55
      const g = new THREE.SphereGeometry(1, 10, 6).scale(Math.max(0.12, chord * 0.035), Math.max(0.15, chord * 0.05), lenC / 2)
      parts.push(paint(g.translate(sgn * f * half, wy + dy(f) - chord * 0.02, Math.max(te0(f), wingLE + f * sweepOff + chord) - lenC * 0.28), 'pylon'))
    }
  }
  // wing-to-body fairing: the belly bulge where the wing passes under the fuselage
  if (!high && s.nose !== 'ga') {
    const fl = s.root * 1.5
    parts.push(paint(new THREE.SphereGeometry(1, 20, 12).scale(R * 1.06, R * 0.62, fl / 2).translate(0, cy - R * 0.42, wingLE + s.root * 0.5), 'fair'))
  }
  // planform for the soft contact shadow: fuselage, wing and tailplane seen from above
  const plan = {
    body: [z0, -z0, R],
    wing: wingG.userData.outline.map(([x, z]) => [x, z + wingLE]),
    stab: stabG.userData.outline.map(([x, z]) => [x, z + hsZ - hsRoot / 2]),
  }
  const nav = [[-s.S / 2, wy + dy(1) + thick, tipZ, 0], [s.S / 2, wy + dy(1) + thick, tipZ, 1], [0, cy + R * 0.3, s.L / 2, 2], [0, cy + R * dd + (s.hump ? R * 0.5 : 0) + 0.2, 0, 3]]
  return { parts, nav, len: s.L, span: s.S, plan }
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
  const out = { geo, shell, len: m.len / 10, span: m.span / 10, nav: m.nav.map(([x, y, z, k]) => [x / 10, y / 10, z / 10, k]), plan: m.plan || null }
  cache.set(t.key, out)
  return out
}
