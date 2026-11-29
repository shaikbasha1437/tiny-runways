import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { UNIT } from './geo.js'
import { groundTextures } from './textures.js'

const HALF = 1100 // extent of drawn features, scene units (11 km)

// Flat ribbon along a polyline with world-space UVs (so textures tile seamlessly).
function ribbon(pts, width, y) {
  const pos = [], uv = [], idx = []
  const hw = width / 2
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)]
    let dx = b[0] - a[0], dz = b[1] - a[1]
    const len = Math.hypot(dx, dz) || 1
    dx /= len; dz /= len
    const nx = -dz * hw, nz = dx * hw
    pos.push(p[0] + nx, y, p[1] + nz, p[0] - nx, y, p[1] - nz)
    uv.push(p[0] + nx, -(p[1] + nz), p[0] - nx, -(p[1] - nz))
    if (i > 0) { const k = (i - 1) * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2) }
  }
  if (pos.length >= 9) {
    const ax = pos[3] - pos[0], az = pos[5] - pos[2], bx = pos[6] - pos[0], bz = pos[8] - pos[2]
    if (az * bx - ax * bz < 0) for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(pos.length).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3))
  g.setIndex(idx)
  return g
}
// A single straight quad (for markings), centred on c, along unit dir u.
function bar(c, u, length, width, y) {
  return ribbon([[c[0] - u[0] * length / 2, c[1] - u[1] * length / 2], [c[0] + u[0] * length / 2, c[1] + u[1] * length / 2]], width, y)
}
const toLocal = (pts) => pts.map(([e, n]) => [e / UNIT, -n / UNIT])
function flatPoly(pts, y, holes) {
  const shape = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)))
  for (const h of holes || []) shape.holes.push(new THREE.Path(h.map(([x, z]) => new THREE.Vector2(x, -z))))
  const g = new THREE.ShapeGeometry(shape) // UVs = shape coords = world x / -z
  g.rotateX(-Math.PI / 2)
  g.translate(0, y, 0)
  return g
}
function inside(x, z, poly) {
  let c = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j]
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c
  }
  return c
}
function polyArea(p) { let a = 0; for (let i = 0; i < p.length; i++) { const [x1, z1] = p[i], [x2, z2] = p[(i + 1) % p.length]; a += x1 * z2 - x2 * z1 } return Math.abs(a / 2) }
const merge = (l) => (l.length ? mergeGeometries(l, false) : null)
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296) }

function numberTexture(text) {
  const c = document.createElement('canvas'); c.width = 128; c.height = 200
  const x = c.getContext('2d')
  x.fillStyle = '#fbfbf7'; x.textAlign = 'center'
  x.font = '600 92px "Figtree", system-ui, sans-serif'
  const m = text.match(/^(\d+)([LRC]?)$/)
  x.fillText(m ? m[1] : text, 64, 86)
  if (m && m[2]) x.fillText(m[2], 64, 186)
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8
  return t
}

export function buildWorld(osm, airport) {
  const T = groundTextures()
  const root = new THREE.Group()
  const mats = []
  const L = (o) => { const m = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, ...o }); mats.push(m); return m }
  const add = (geo, mat, receive = true) => { if (!geo) return null; const m = new THREE.Mesh(geo, mat); m.receiveShadow = receive; root.add(m); return m }
  const clip = (p) => p.some(([x, z]) => Math.abs(x) < HALF && Math.abs(z) < HALF)

  // Bare land under everything
  const base = new THREE.PlaneGeometry(6000, 6000); base.rotateX(-Math.PI / 2)
  const uvb = base.getAttribute('uv'); const pb = base.getAttribute('position')
  for (let i = 0; i < uvb.count; i++) uvb.setXY(i, pb.getX(i), -pb.getZ(i))
  add(base, L({ map: T.sand }))

  const polys = (list, y) => {
    const out = []
    for (const f of list || []) {
      const p = toLocal(f.pts)
      if (p.length < 3 || !clip(p)) continue
      try { out.push(flatPoly(p, y, (f.holes || []).map(toLocal))) } catch { /* skip bad ring */ }
    }
    return merge(out)
  }
  add(polys(osm.urban, 0.02), L({ map: T.urban }))
  add(polys(osm.aerodrome, 0.04), L({ map: T.grass }))
  const woodsK = ['fore', 'wood', 'scru']
  add(polys((osm.green || []).filter((f) => !woodsK.includes(f.k)), 0.06), L({ map: T.grass }))
  add(polys((osm.green || []).filter((f) => woodsK.includes(f.k)), 0.07), L({ map: T.woods }))
  add(polys(osm.water, 0.08), L({ map: T.water }))
  add(polys(osm.apron, 0.12), L({ map: T.concrete }))

  // Roads: grey asphalt with a pale edge
  const roadEdge = [], road = []
  for (const f of osm.road || []) {
    const p = toLocal(f.pts); if (!clip(p)) continue
    const w = f.k === 'mo' || f.k === 'tr' ? 2.2 : 1.3
    roadEdge.push(ribbon(p, w + 0.5, 0.09)); road.push(ribbon(p, w, 0.1))
  }
  add(merge(roadEdge), L({ color: '#d9cbb3' }))
  add(merge(road), L({ map: T.asphalt, color: '#c8c8c8' }))

  // Taxiways: tan shoulders, asphalt, yellow centre line with a dark outline
  const twShoulder = [], tw = [], twOutline = [], twLine = [], twLights = []
  for (const f of osm.taxiway || []) {
    const p = toLocal(f.pts); if (!clip(p)) continue
    const w = Math.max(1.5, f.w / UNIT)
    twShoulder.push(ribbon(p, w + 1.6, 0.14))
    tw.push(ribbon(p, w, 0.16))
    twOutline.push(ribbon(p, 0.42, 0.17))
    twLine.push(ribbon(p, 0.24, 0.18))
    sampleLine(p, 5, (x, z) => twLights.push(x, 0.5, z))
  }
  add(merge(twShoulder), L({ map: T.concrete }))
  add(merge(tw), L({ map: T.asphalt }))
  add(merge(twOutline), L({ color: '#3c3c3c' }))
  add(merge(twLine), L({ color: '#f2b51c' }))

  // Runways with full markings
  const rwShoulder = [], rw = [], marks = [], edgeLights = [], endLights = [], runwayInfo = []
  for (const f of osm.runway || []) {
    const p = toLocal(f.pts); if (p.length < 2) continue
    const w = Math.max(4.5, f.w / UNIT)
    rwShoulder.push(ribbon(p, w + 1.6, 0.19))
    rw.push(ribbon(p, w, 0.2))
    const a = p[0], b = p[p.length - 1]
    const len = Math.hypot(b[0] - a[0], b[1] - a[1])
    const u = [(b[0] - a[0]) / len, (b[1] - a[1]) / len], n = [-u[1], u[0]]
    const at = (s, o = 0) => [a[0] + u[0] * s + n[0] * o, a[1] + u[1] * s + n[1] * o]
    const brg = ((Math.atan2(u[0], -u[1]) * 180) / Math.PI + 360) % 360
    // side stripes
    for (const sgn of [1, -1]) marks.push(bar(at(len / 2, sgn * (w / 2 - 0.35)), u, len - 2, 0.3, 0.24))
    // centre line: 30 m dashes, 20 m gaps
    for (let s = 24; s < len - 27; s += 5) marks.push(bar(at(s + 1.5), u, 3, 0.36, 0.24))
    for (const [s0, dir] of [[0, 1], [len, -1]]) {
      const S = (d) => s0 + dir * d
      // threshold piano keys
      const keys = Math.max(4, Math.round(w / 1.1)) & ~1
      for (let k = 0; k < keys; k++) {
        const off = (k - (keys - 1) / 2) * (w / (keys + 1)) + (k < keys / 2 ? -0.2 : 0.2)
        marks.push(bar(at(S(3.5), off), u, 3, w / (keys + 3), 0.24))
      }
      // aiming point
      for (const sgn of [1, -1]) marks.push(bar(at(S(32), sgn * w * 0.28), u, 4.5, w * 0.13, 0.24))
      // touchdown zone pairs
      for (const d of [15, 45, 60, 75]) for (const sgn of [1, -1]) for (const k of [0, 1]) marks.push(bar(at(S(d), sgn * (w * 0.2 + k * 0.45)), u, 2.2, 0.28, 0.24))
      // edge and end lights
    }
    for (let s = 0; s <= len; s += 6) for (const sgn of [1, -1]) edgeLights.push(...at(s, sgn * (w / 2 + 0.5)).flatMap((v, i) => (i === 0 ? [v, 0.5] : [v])))
    for (const s of [0, len]) for (let k = -4; k <= 4; k++) { const q = at(s, k * w / 9); endLights.push(q[0], 0.5, q[1]) }
    // painted numbers
    const ends = (f.ref || '').split('/')
    if (ends.length === 2) {
      let [ea, eb] = ends
      if (Math.abs(((parseInt(ea, 10) * 10 - brg + 540) % 360) - 180) > 90) [ea, eb] = [eb, ea]
      for (const [txt, s0, dir] of [[ea, 0, 1], [eb, len, -1]]) {
        const mat = new THREE.MeshBasicMaterial({ map: numberTexture(txt), transparent: true, depthWrite: false })
        mats.push(mat)
        const plane = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.42, w * 0.66), mat)
        plane.rotation.x = -Math.PI / 2
        const holder = new THREE.Group(); holder.add(plane)
        holder.rotation.y = -Math.atan2(u[0] * dir, -u[1] * dir)
        const q = at(s0 + dir * 13)
        holder.position.set(q[0], 0.25, q[1])
        root.add(holder)
      }
    }
    runwayInfo.push({ ref: f.ref, a, b, bearing: brg, width: w })
  }
  add(merge(rwShoulder), L({ map: T.concrete }))
  add(merge(rw), L({ map: T.asphalt, color: '#d8d8d8' }))
  add(merge(marks), L({ color: '#fbfbf7' }))

  // Buildings: pale roofs that throw soft shadows
  const bGeos = []
  const r = rng(airport.code.charCodeAt(0) * 977)
  const roofs = { t: ['#eef0f1', '#e4e8eb', '#dfe5ea'], h: ['#c4ccd2', '#b9c3ca', '#ccd3d8'], b: ['#e6e1d8', '#d9d4cb', '#cfd2d4', '#ece6dc', '#c9c2b6', '#b8beC4'] }
  for (const f of osm.building || []) {
    const p = toLocal(f.pts)
    if (p.length < 3 || !p.every(([x, z]) => Math.abs(x) < HALF && Math.abs(z) < HALF)) continue
    const shape = new THREE.Shape(p.map(([x, z]) => new THREE.Vector2(x, -z)))
    for (const h of f.holes || []) shape.holes.push(new THREE.Path(toLocal(h).map(([x, z]) => new THREE.Vector2(x, -z))))
    let g
    try { g = new THREE.ExtrudeGeometry(shape, { depth: Math.max(0.5, Math.min(f.h, 40) / UNIT), bevelEnabled: false }) } catch { continue }
    g.rotateX(-Math.PI / 2)
    g = g.index ? g.toNonIndexed() : g
    g.computeVertexNormals()
    const pal = roofs[f.k] || roofs.b
    const roof = new THREE.Color(pal[Math.floor(r() * pal.length)])
    const wall = roof.clone().multiplyScalar(0.72)
    const nrm = g.getAttribute('normal')
    const cols = new Float32Array(nrm.count * 3)
    for (let i = 0; i < nrm.count; i++) { const c = nrm.getY(i) > 0.5 ? roof : wall; cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3))
    g.deleteAttribute('uv')
    bGeos.push(g)
  }
  const bm = add(merge(bGeos), L({ vertexColors: true, side: THREE.FrontSide }))
  if (bm) bm.castShadow = true

  // Trees: round canopies seen from above
  const spots = []
  for (const f of osm.green || []) {
    if (!['fore', 'wood', 'scru', 'park', 'golf'].includes(f.k)) continue
    const p = toLocal(f.pts); if (p.length < 3) continue
    const n = Math.min(90, Math.floor(polyArea(p) / 40))
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
    for (const [x, z] of p) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z) }
    for (let i = 0, t = 0; i < n && t < n * 4; t++) { const x = x0 + r() * (x1 - x0), z = z0 + r() * (z1 - z0); if (Math.abs(x) < HALF && Math.abs(z) < HALF && inside(x, z, p)) { spots.push([x, z]); i++ } }
    if (spots.length > 4000) break
  }
  if (spots.length) {
    const g = new THREE.IcosahedronGeometry(1, 1); g.scale(1, 0.7, 1); g.translate(0, 0.9, 0)
    const inst = new THREE.InstancedMesh(g, L({ color: '#ffffff', side: THREE.FrontSide }), spots.length)
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), v = new THREE.Vector3(), c = new THREE.Color()
    spots.forEach(([x, z], i) => {
      const k = 0.9 + r() * 1.1
      m4.compose(v.set(x, 0, z), q, s.set(k, k, k)); inst.setMatrixAt(i, m4)
      inst.setColorAt(i, c.setHSL(0.24 + r() * 0.05, 0.38, 0.32 + r() * 0.1))
    })
    inst.castShadow = true
    root.add(inst)
  }

  // Night lights
  const lights = new THREE.Group()
  const glow = glowTexture()
  const pts = (arr, color, size) => {
    if (!arr.length) return
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3))
    const m = new THREE.PointsMaterial({ color, size, map: glow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 })
    mats.push(m); lights.add(new THREE.Points(g, m))
  }
  pts(edgeLights, '#fff4d6', 2.6); pts(endLights, '#5dff86', 3); pts(twLights, '#3dff74', 1.8)
  root.add(lights)

  return {
    root, half: HALF, runways: runwayInfo,
    setNight(f) { lights.children.forEach((p) => { p.material.opacity = f }) },
    dispose() { root.traverse((o) => o.geometry?.dispose()); mats.forEach((m) => { if (m.map && !Object.values(T).includes(m.map)) m.map.dispose(); m.dispose() }) },
  }
}

function sampleLine(p, spacing, cb) {
  let carry = 0
  for (let i = 1; i < p.length; i++) {
    const [x1, z1] = p[i - 1], [x2, z2] = p[i]; const len = Math.hypot(x2 - x1, z2 - z1)
    let s = carry
    while (s < len) { const f = s / len; cb(x1 + (x2 - x1) * f, z1 + (z2 - z1) * f); s += spacing }
    carry = s - len
  }
}

let _glow
export function glowTexture() {
  if (_glow) return _glow
  const c = document.createElement('canvas'); c.width = c.height = 64
  const x = c.getContext('2d'); const g = x.createRadialGradient(32, 32, 0, 32, 32, 32)
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.2, 'rgba(255,255,255,.85)'); g.addColorStop(0.5, 'rgba(255,255,255,.18)'); g.addColorStop(1, 'rgba(255,255,255,0)')
  x.fillStyle = g; x.fillRect(0, 0, 64, 64)
  return (_glow = new THREE.CanvasTexture(c))
}
