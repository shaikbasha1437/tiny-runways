import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { UNIT } from './geo.js'

const HALF = 900 // half-size of the diorama base, in scene units (9 km)

// A flat ribbon along a polyline, width in scene units, lying at height y.
function ribbon(pts, width, y) {
  const pos = [], idx = []
  const hw = width / 2
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)]
    let dx = b[0] - a[0], dz = b[1] - a[1]
    const len = Math.hypot(dx, dz) || 1
    dx /= len; dz /= len
    const nx = -dz * hw, nz = dx * hw
    pos.push(p[0] + nx, y, p[1] + nz, p[0] - nx, y, p[1] - nz)
    if (i > 0) {
      const k = (i - 1) * 2
      idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2)
    }
  }
  // keep every triangle facing up so lighting is right from above
  if (pos.length >= 9) {
    const ax = pos[3] - pos[0], az = pos[5] - pos[2], bx = pos[6] - pos[0], bz = pos[8] - pos[2]
    if (az * bx - ax * bz < 0) for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  fixUp(g)
  return g
}
// Make sure flat geometry faces up (ribbon winding depends on direction).
function fixUp(g) {
  const n = g.getAttribute('normal')
  for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0)
}

function toLocal(pts) { return pts.map(([e, n]) => [e / UNIT, -n / UNIT]) }

function flatPoly(pts, y) {
  const shape = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)))
  const g = new THREE.ShapeGeometry(shape)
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

function polyArea(p) {
  let a = 0
  for (let i = 0; i < p.length; i++) { const [x1, z1] = p[i], [x2, z2] = p[(i + 1) % p.length]; a += x1 * z2 - x2 * z1 }
  return Math.abs(a / 2)
}

function mergeOrNull(list) { return list.length ? mergeGeometries(list, false) : null }

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296) }

function runwayNumberTexture(text) {
  const c = document.createElement('canvas')
  c.width = 128; c.height = 192
  const x = c.getContext('2d')
  x.fillStyle = '#fff'
  x.textAlign = 'center'
  x.font = 'bold 84px system-ui, sans-serif'
  const m = text.match(/^(\d+)([LRC]?)$/)
  x.fillText(m ? m[1] : text, 64, 84)
  if (m && m[2]) x.fillText(m[2], 64, 176)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return t
}

export function buildWorld(osm, airport) {
  const root = new THREE.Group()
  const mats = []
  const M = (o) => { const m = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0, side: THREE.DoubleSide, ...o }); mats.push(m); return m }

  // Diorama base: a thick slab with soil-coloured sides.
  const slab = new THREE.Mesh(new THREE.BoxGeometry(HALF * 2, 40, HALF * 2), [
    M({ color: airport.soil }), M({ color: airport.soil }), M({ color: airport.ground }), M({ color: airport.soil }), M({ color: airport.soil }), M({ color: airport.soil }),
  ])
  slab.position.y = -20
  slab.receiveShadow = true
  root.add(slab)

  const clip = (pts) => pts.some(([x, z]) => Math.abs(x) < HALF && Math.abs(z) < HALF)
  const P = (f) => toLocal(f.pts)

  const layers = [
    ['urban', 0.05, '#c9c3b2'], ['green', 0.08, airport.grass], ['water', 0.1, '#7fb2c9'], ['apron', 0.16, '#b9b8b1'],
  ]
  for (const [key, y, color] of layers) {
    const geos = []
    for (const f of osm[key] || []) {
      const p = P(f)
      if (p.length < 3 || !clip(p)) continue
      const cp = p.map(([x, z]) => [Math.max(-HALF, Math.min(HALF, x)), Math.max(-HALF, Math.min(HALF, z))])
      try { geos.push(flatPoly(cp, y)) } catch { /* bad ring */ }
    }
    const g = mergeOrNull(geos)
    if (g) { const m = new THREE.Mesh(g, M({ color })); m.receiveShadow = true; root.add(m) }
  }

  // Roads
  const roadGeos = []
  for (const f of osm.road || []) {
    const p = P(f); if (!clip(p)) continue
    roadGeos.push(ribbon(p, f.k === 'mo' || f.k === 'tr' ? 2.4 : 1.4, 0.12))
  }
  const rg = mergeOrNull(roadGeos)
  if (rg) { const m = new THREE.Mesh(rg, M({ color: '#8d8f93' })); m.receiveShadow = true; root.add(m) }

  // Taxiways with a yellow centre line
  const twGeos = [], twLine = [], twLights = []
  for (const f of osm.taxiway || []) {
    const p = P(f); if (!clip(p)) continue
    twGeos.push(ribbon(p, Math.max(1.6, f.w / UNIT), 0.2))
    twLine.push(ribbon(p, 0.3, 0.24))
    sampleLine(p, 6, (x, z) => twLights.push(x, 0.6, z))
  }
  const tg = mergeOrNull(twGeos)
  if (tg) { const m = new THREE.Mesh(tg, M({ color: '#6c7076' })); m.receiveShadow = true; root.add(m) }
  const tl = mergeOrNull(twLine)
  if (tl) root.add(new THREE.Mesh(tl, M({ color: '#e8c33a', roughness: 0.7 })))

  // Runways: asphalt, centre-line dashes, threshold bars, painted numbers, edge lights
  const rwGeos = [], markGeos = [], edgeLights = [], endLights = [], runwayInfo = []
  for (const f of osm.runway || []) {
    const p = P(f); if (p.length < 2) continue
    const w = Math.max(4.5, f.w / UNIT)
    rwGeos.push(ribbon(p, w, 0.28))
    const a = p[0], b = p[p.length - 1]
    const len = Math.hypot(b[0] - a[0], b[1] - a[1])
    const ux = (b[0] - a[0]) / len, uz = (b[1] - a[1]) / len
    const nx = -uz, nz = ux
    const brg = ((Math.atan2(ux, -uz) * 180) / Math.PI + 360) % 360
    // centre-line dashes (30 m on, 20 m off), drawn wider than life so they read when tiny
    for (let s = 40; s < len - 40; s += 5) {
      const s2 = Math.min(s + 3, len - 40)
      markGeos.push(ribbon([[a[0] + ux * s, a[1] + uz * s], [a[0] + ux * s2, a[1] + uz * s2]], 0.35, 0.32))
    }
    // threshold "piano keys" at both ends
    for (const [o, dir] of [[a, 1], [b, -1]]) {
      for (let k = -3; k <= 3; k++) {
        if (k === 0) continue
        const off = (k / 3.6) * (w / 2)
        const sx = o[0] + nx * off + ux * dir * 1, sz = o[1] + nz * off + uz * dir * 1
        markGeos.push(ribbon([[sx, sz], [sx + ux * dir * 4.5, sz + uz * dir * 4.5]], w / 12, 0.32))
      }
    }
    // edge lights every 60 m, threshold lights at the ends
    for (let s = 0; s <= len; s += 6) {
      for (const sgn of [1, -1]) edgeLights.push(a[0] + ux * s + nx * sgn * (w / 2 + 0.3), 0.6, a[1] + uz * s + nz * sgn * (w / 2 + 0.3))
    }
    for (const o of [a, b]) for (let k = -4; k <= 4; k++) endLights.push(o[0] + nx * k * (w / 9), 0.6, o[1] + nz * k * (w / 9))
    // painted numbers
    const ends = (f.ref || '').split('/')
    if (ends.length === 2) {
      let [ea, eb] = ends
      const ha = parseInt(ea, 10) * 10
      const diff = Math.abs(((ha - brg + 540) % 360) - 180)
      if (diff > 90) [ea, eb] = [eb, ea]
      for (const [txt, o, dir] of [[ea, a, 1], [eb, b, -1]]) {
        const tex = runwayNumberTexture(txt)
        const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false })
        mats.push(mat)
        const plane = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.45, w * 0.68), mat)
        const heading = Math.atan2(ux * dir, -uz * dir)
        plane.rotation.x = -Math.PI / 2
        const holder = new THREE.Group()
        holder.add(plane)
        holder.rotation.y = -heading
        holder.position.set(o[0] + ux * dir * 9.5, 0.34, o[1] + uz * dir * 9.5)
        root.add(holder)
      }
    }
    runwayInfo.push({ ref: f.ref, a, b, bearing: brg })
  }
  const rwg = mergeOrNull(rwGeos)
  if (rwg) { const m = new THREE.Mesh(rwg, M({ color: '#4a4f57' })); m.receiveShadow = true; root.add(m) }
  const mk = mergeOrNull(markGeos)
  if (mk) root.add(new THREE.Mesh(mk, M({ color: '#f4f4f0', roughness: 0.6 })))

  // Buildings: extruded footprints, softly varied colours
  const bGeos = []
  const rand = rng(airport.code.charCodeAt(0) * 977)
  const palette = { t: ['#eef0f2', '#e4e8ec', '#dfe6ee'], h: ['#a8b8c8', '#b3c0cc', '#9fb1c2'], b: ['#e3d9c6', '#d8cdb8', '#cfd3d6', '#e6ddd0', '#c9bfae'] }
  for (const f of osm.building || []) {
    const p = P(f)
    if (p.length < 3 || !p.every(([x, z]) => Math.abs(x) < HALF && Math.abs(z) < HALF)) continue
    const shape = new THREE.Shape(p.map(([x, z]) => new THREE.Vector2(x, -z)))
    let g
    try { g = new THREE.ExtrudeGeometry(shape, { depth: Math.max(0.6, f.h / UNIT), bevelEnabled: false }) } catch { continue }
    g.rotateX(-Math.PI / 2)
    g = g.index ? g.toNonIndexed() : g
    const pal = palette[f.k] || palette.b
    const col = new THREE.Color(pal[Math.floor(rand() * pal.length)])
    const cols = new Float32Array(g.getAttribute('position').count * 3)
    for (let i = 0; i < cols.length; i += 3) { cols[i] = col.r; cols[i + 1] = col.g; cols[i + 2] = col.b }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3))
    g.deleteAttribute('uv')
    bGeos.push(g)
  }
  const bg = mergeOrNull(bGeos)
  if (bg) {
    const m = new THREE.Mesh(bg, M({ vertexColors: true, roughness: 0.85, flatShading: true }))
    m.castShadow = true; m.receiveShadow = true; root.add(m)
  }

  // Trees scattered through woods, parks and around the field edges
  const treeSpots = []
  for (const f of osm.green || []) {
    if (!['fore', 'wood', 'scru', 'park', 'golf'].includes(f.k)) continue
    const p = P(f)
    if (p.length < 3) continue
    const area = polyArea(p)
    const n = Math.min(120, Math.floor(area / 25))
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity
    for (const [x, z] of p) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z) }
    for (let i = 0, tries = 0; i < n && tries < n * 4; tries++) {
      const x = minX + rand() * (maxX - minX), z = minZ + rand() * (maxZ - minZ)
      if (Math.abs(x) < HALF - 5 && Math.abs(z) < HALF - 5 && inside(x, z, p)) { treeSpots.push([x, z]); i++ }
    }
    if (treeSpots.length > 3500) break
  }
  if (treeSpots.length) {
    const crown = new THREE.IcosahedronGeometry(1.4, 0); crown.translate(0, 2.4, 0)
    const trunk = new THREE.CylinderGeometry(0.18, 0.22, 1.2, 5); trunk.translate(0, 0.6, 0)
    const color = (g, c) => { g = g.index ? g.toNonIndexed() : g; const col = new THREE.Color(c); const a = new Float32Array(g.getAttribute('position').count * 3); for (let i = 0; i < a.length; i += 3) { a[i] = col.r; a[i + 1] = col.g; a[i + 2] = col.b } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.deleteAttribute('uv'); return g }
    const treeGeo = mergeGeometries([color(crown, '#5f8a4a'), color(trunk, '#7a5a3c')])
    const inst = new THREE.InstancedMesh(treeGeo, M({ vertexColors: true, flatShading: true }), treeSpots.length)
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), v = new THREE.Vector3()
    const tint = new THREE.Color()
    treeSpots.forEach(([x, z], i) => {
      const k = 0.7 + rand() * 0.7
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * 6.28)
      m4.compose(v.set(x, 0, z), q, s.set(k, k * (0.9 + rand() * 0.4), k))
      inst.setMatrixAt(i, m4)
      inst.setColorAt(i, tint.setHSL(0.22 + rand() * 0.08, 0.35 + rand() * 0.2, 0.75 + rand() * 0.25))
    })
    inst.castShadow = true; inst.receiveShadow = true
    root.add(inst)
  }

  // Night lighting: glowing points for runway edges/ends, taxiway centre lines
  const lights = new THREE.Group()
  const glow = glowTexture()
  const addPoints = (arr, color, size) => {
    if (!arr.length) return
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3))
    const m = new THREE.PointsMaterial({ color, size, map: glow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, opacity: 0 })
    mats.push(m)
    lights.add(new THREE.Points(g, m))
  }
  addPoints(edgeLights, '#fff6dd', 3.2)
  addPoints(endLights, '#62ff8a', 3.6)
  addPoints(twLights, '#4dff7a', 2.2)
  root.add(lights)

  // Gate labels are handy reference points; keep them for later
  return {
    root, half: HALF, runways: runwayInfo,
    setNight(f) { lights.children.forEach((p) => { p.material.opacity = f }) },
    dispose() {
      root.traverse((o) => { if (o.geometry) o.geometry.dispose() })
      mats.forEach((m) => { if (m.map) m.map.dispose(); m.dispose() })
    },
  }
}

function sampleLine(p, spacing, cb) {
  let carry = 0
  for (let i = 1; i < p.length; i++) {
    const [x1, z1] = p[i - 1], [x2, z2] = p[i]
    const len = Math.hypot(x2 - x1, z2 - z1)
    let s = carry
    while (s < len) { const f = s / len; cb(x1 + (x2 - x1) * f, z1 + (z2 - z1) * f); s += spacing }
    carry = s - len
  }
}

let _glow
export function glowTexture() {
  if (_glow) return _glow
  const c = document.createElement('canvas'); c.width = c.height = 64
  const x = c.getContext('2d')
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32)
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.2, 'rgba(255,255,255,0.85)'); g.addColorStop(0.5, 'rgba(255,255,255,0.18)'); g.addColorStop(1, 'rgba(255,255,255,0)')
  x.fillStyle = g; x.fillRect(0, 0, 64, 64)
  _glow = new THREE.CanvasTexture(c)
  return _glow
}
