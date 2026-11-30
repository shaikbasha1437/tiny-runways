import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { UNIT } from './geo.js'
import { groundTextures } from './textures.js'
import { roof } from './imagery.js'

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

export function buildWorld(osm, airport, opt = {}) {
  const img = !!opt.imagery // real imagery underneath: draw only what the photo can't show
  const layers = opt.layers || (img ? ['bld', 'marks'] : null)
  const has = (k) => !layers || layers.includes(k)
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
  if (!img) add(base, L({ map: T.sand }))

  const polys = (list, y) => {
    const out = []
    for (const f of list || []) {
      const p = toLocal(f.pts)
      if (p.length < 3 || !clip(p)) continue
      try { out.push(flatPoly(p, y, (f.holes || []).map(toLocal))) } catch { /* skip bad ring */ }
    }
    return merge(out)
  }
  if (!img) add(polys(osm.urban, 0.02), L({ map: T.urban }))
  if (!img) add(polys(osm.aerodrome, 0.04), L({ map: T.grass }))
  const woodsK = ['fore', 'wood', 'scru']
  if (!img) add(polys((osm.green || []).filter((f) => !woodsK.includes(f.k)), 0.06), L({ map: T.grass }))
  if (!img) add(polys((osm.green || []).filter((f) => woodsK.includes(f.k)), 0.07), L({ map: T.woods }))
  if (!img) add(polys(osm.water, 0.08), L({ map: T.water }))
  if (has('apron')) add(polys(osm.apron, 0.12), L({ map: T.concrete }))

  // Roads: grey asphalt with a pale edge
  const roadEdge = [], road = []
  for (const f of img ? [] : osm.road || []) {
    const p = toLocal(f.pts); if (!clip(p)) continue
    const w = f.k === 'mo' || f.k === 'tr' ? 2.2 : 1.3
    roadEdge.push(ribbon(p, w + 0.5, 0.09)); road.push(ribbon(p, w, 0.1))
  }
  add(merge(roadEdge), L({ color: '#d9cbb3' }))
  add(merge(road), L({ map: T.asphalt, color: '#c8c8c8' }))

  // Taxiways: tan shoulders, asphalt, yellow centre line with a dark outline
  const twShoulder = [], tw = [], twOutline = [], twLine = [], twLights = []
  if (!has('tw')) for (const f of osm.taxiway || []) { const p = toLocal(f.pts); if (clip(p)) sampleLine(p, 5, (x, z) => twLights.push(x, 0.5, z)) }
  for (const f of has('tw') ? osm.taxiway || [] : []) {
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
    if (!has('rw')) {
      const a = p[0], b = p[p.length - 1], len = Math.hypot(b[0] - a[0], b[1] - a[1]), w = Math.max(4.5, f.w / UNIT)
      const u = [(b[0] - a[0]) / len, (b[1] - a[1]) / len], n = [-u[1], u[0]]
      for (let s2 = 0; s2 <= len; s2 += 6) for (const sg of [1, -1]) edgeLights.push(a[0] + u[0] * s2 + n[0] * sg * (w / 2 + 0.5), 0.5, a[1] + u[1] * s2 + n[1] * sg * (w / 2 + 0.5))
      runwayInfo.push({ ref: f.ref, a, b, bearing: ((Math.atan2(u[0], -u[1]) * 180) / Math.PI + 360) % 360, width: w }); continue
    }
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
  for (const f of has('bld') ? osm.building || [] : []) {
    const p = toLocal(f.pts)
    if (p.length < 3 || !p.every(([x, z]) => Math.abs(x) < HALF && Math.abs(z) < HALF)) continue
    const shape = new THREE.Shape(p.map(([x, z]) => new THREE.Vector2(x, -z)))
    for (const h of f.holes || []) shape.holes.push(new THREE.Path(toLocal(h).map(([x, z]) => new THREE.Vector2(x, -z))))
    let g
    // OSM rarely tags heights; size untagged buildings by footprint
    const m2 = polyArea(p) * UNIT * UNIT
    let hgt = f.h
    if (f.k === 'b' && (hgt === 7 || hgt === 12)) hgt = m2 > 25000 ? 15 : m2 > 8000 ? 11 : m2 > 2500 ? 8 : 6
    try { g = new THREE.ExtrudeGeometry(shape, { depth: Math.max(0.5, Math.min(hgt, 40) / UNIT), bevelEnabled: false }) } catch { continue }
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
  const bm = add(merge(bGeos), img ? buildingMaterial(mats) : L({ vertexColors: true, side: THREE.FrontSide }))
  if (bm) bm.castShadow = true

  if (img && has('marks') && opt.extra) apronDetail(opt.extra, osm, root, mats, clip)

  // Trees: round canopies seen from above
  const spots = []
  for (const f of img ? [] : osm.green || []) {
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

// Buildings over imagery: the roof is the photo of the real roof; walls get floors of glass.
function buildingMaterial(mats) {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.FrontSide })
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uRoof = roof.map; sh.uniforms.uRoofBox = roof.box; sh.uniforms.uRoofOn = roof.on
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vW; varying vec3 vWN;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n  vW = (modelMatrix * vec4(transformed, 1.0)).xyz; vWN = normalize(mat3(modelMatrix) * objectNormal);')
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uRoof; uniform vec4 uRoofBox; uniform float uRoofOn; varying vec3 vW; varying vec3 vWN;')
      .replace('#include <shadowmap_pars_fragment>', '#include <shadowmap_pars_fragment>\n#include <shadowmask_pars_fragment>')
      .replace('#include <color_fragment>', `#include <color_fragment>
  bool isRoof = vWN.y > 0.5;
  if (!isRoof) {
    float ym = vW.y * 10.0;
    float fl = fract(ym / 4.2);
    float glass = step(0.38, fl) * step(fl, 0.82) * step(1.2, ym);
    float along = (abs(vWN.x) > abs(vWN.z) ? vW.z : vW.x) * 10.0;
    float mull = step(0.9, fract(along / 1.6));
    vec3 wall = mix(vec3(0.86, 0.85, 0.82), diffuseColor.rgb, 0.35);
    vec3 gl = mix(vec3(0.33, 0.42, 0.5), vec3(0.55, 0.66, 0.74), clamp(vWN.z * 0.5 + 0.5, 0.0, 1.0));
    diffuseColor.rgb = mix(wall, gl, glass * (1.0 - mull * 0.7));
    diffuseColor.rgb *= 0.82 + 0.18 * smoothstep(0.0, 1.5, ym);
  }`)
      .replace('#include <opaque_fragment>', `
  if (isRoof && uRoofOn > 0.5) {
    vec2 ru = (vW.xz - uRoofBox.xy) / uRoofBox.zw;
    if (ru.x > 0.0 && ru.x < 1.0 && ru.y > 0.0 && ru.y < 1.0) {
      vec3 rc = texture2D(uRoof, vec2(ru.x, 1.0 - ru.y)).rgb;
      outgoingLight = rc * mix(0.7, 1.04, getShadowMask());
    }
  }
  #include <opaque_fragment>`)
  }
  m.customProgramCacheKey = () => 'building-imagery'
  mats.push(m)
  return m
}

// Apron detail over the repainted aprons: stand lead-in lines and stop bars, taxi lines, service-road
// edge lines and jet bridges, all from OpenStreetMap.
function apronDetail(extra, osm, root, mats, clip) {
  const aprons = (osm.apron || []).map((f) => toLocal(f.pts)).map((p) => {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
    for (const [x, z] of p) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z) }
    return { p, x0, x1, z0, z1 }
  })
  const onApron = (x, z) => aprons.some((a) => x >= a.x0 && x <= a.x1 && z >= a.z0 && z <= a.z1 && inside(x, z, a.p))
  const runs = (pts, test) => {
    const out = []; let cur = []
    for (let i = 1; i < pts.length; i++) {
      const [x1, z1] = pts[i - 1], [x2, z2] = pts[i]
      if (test((x1 + x2) / 2, (z1 + z2) / 2)) { if (!cur.length) cur.push(pts[i - 1]); cur.push(pts[i]) } else if (cur.length) { out.push(cur); cur = [] }
    }
    if (cur.length) out.push(cur)
    return out
  }
  const yellow = [], dark = [], white = [], gse = []
  const line = (p, w, y = 0.13) => { dark.push(ribbon(p, w + 0.1, y)); yellow.push(ribbon(p, w, y + 0.005)) }
  // taxi lines that cross aprons (the photo's own lines were painted over with the apron)
  for (const f of osm.taxiway || []) { const p = toLocal(f.pts); if (!clip(p)) continue; for (const r of runs(p, onApron)) line(r, 0.1) }
  // stands: lead-in line with a stop bar at the nose end
  const gates = (osm.gate || []).map((g) => [g.p[0] / UNIT, -g.p[1] / UNIT])
  for (const raw of extra.stand || []) {
    const p = toLocal(raw); if (p.length < 2 || !clip(p)) continue
    line(p, 0.08)
    const a = p[0], b = p[p.length - 1]
    const near = (q) => Math.min(...gates.map((g) => Math.hypot(g[0] - q[0], g[1] - q[1])), 1e9)
    const [end, prev] = near(a) < near(b) ? [a, p[1]] : [b, p[p.length - 2]]
    const len = Math.hypot(end[0] - prev[0], end[1] - prev[1]) || 1
    const u = [(end[0] - prev[0]) / len, (end[1] - prev[1]) / len]
    white.push(bar(end, [-u[1], u[0]], 0.9, 0.1, 0.14))
    gse.push([end, u])
  }
  // apron service roads: a pair of white edge lines
  for (const raw of extra.service || []) {
    const p = toLocal(raw); if (p.length < 2 || !clip(p)) continue
    for (const r of runs(p, onApron)) for (const off of [-0.42, 0.42]) white.push(ribbon(offsetLine(r, off), 0.06, 0.135))
  }
  const L = (color, o = {}) => { const m = new THREE.MeshBasicMaterial({ color, ...o }); mats.push(m); return m }
  const put = (list, mat) => { if (!list.length) return; const m = new THREE.Mesh(mergeGeometries(list, false), mat); m.renderOrder = 1; root.add(m) }
  put(dark, L('#2a2620', { transparent: true, opacity: 0.45, depthWrite: false }))
  put(yellow, L('#f1bd1c'))
  put(white, L('#f4f4ef'))
  // ground vehicles parked beside the stands: tugs, belt loaders, baggage carts, catering trucks
  const r = rng(gse.length * 7919 + 17)
  const kinds = [[0.28, 0.16, 0.5, '#f2f2ee'], [0.22, 0.14, 0.42, '#f2c230'], [0.2, 0.12, 0.7, '#d7dadf'], [0.3, 0.3, 0.75, '#f4f4f0'], [0.24, 0.15, 0.36, '#3c4a5c']]
  const vehicles = []
  for (const [end, u] of gse) {
    const n = [-u[1], u[0]], count = 1 + Math.floor(r() * 3)
    for (let k = 0; k < count; k++) {
      const side = r() < 0.5 ? -1 : 1, back = 1.5 + r() * 4, off = 2.6 + r() * 1.4
      const [w, h, l, col] = kinds[Math.floor(r() * kinds.length)]
      vehicles.push({ x: end[0] - u[0] * back + n[0] * side * off, z: end[1] - u[1] * back + n[1] * side * off, a: Math.atan2(u[0], u[1]) + (r() < 0.5 ? 0 : Math.PI / 2), w, h, l, col })
    }
  }
  if (vehicles.length) {
    const g = new THREE.BoxGeometry(1, 1, 1); g.translate(0, 0.5, 0)
    const inst = new THREE.InstancedMesh(g, new THREE.MeshLambertMaterial({ color: '#ffffff' }), vehicles.length)
    mats.push(inst.material)
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color()
    vehicles.forEach((v, i) => {
      m4.compose(new THREE.Vector3(v.x, 0.12, v.z), q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), v.a), new THREE.Vector3(v.w, v.h, v.l))
      inst.setMatrixAt(i, m4); inst.setColorAt(i, c.set(v.col))
    })
    inst.castShadow = true; inst.receiveShadow = true
    root.add(inst)
  }
  // jet bridges: raised walkways on a pillar, with a rotunda where they meet the aircraft
  const parts = []
  for (const raw of extra.bridge || []) {
    const p = toLocal(raw); if (p.length < 2 || !clip(p)) continue
    for (let i = 1; i < p.length; i++) {
      const [x1, z1] = p[i - 1], [x2, z2] = p[i], len = Math.hypot(x2 - x1, z2 - z1); if (len < 0.05) continue
      const g = new THREE.BoxGeometry(0.34, 0.32, len); g.rotateY(Math.atan2(x2 - x1, z2 - z1)); g.translate((x1 + x2) / 2, 0.52, (z1 + z2) / 2); parts.push(g)
    }
    const e = p[p.length - 1]
    const leg = new THREE.BoxGeometry(0.12, 0.4, 0.12); leg.translate(e[0], 0.2, e[1]); parts.push(leg)
    const cab = new THREE.BoxGeometry(0.42, 0.36, 0.42); cab.translate(e[0], 0.54, e[1]); parts.push(cab)
  }
  if (parts.length) {
    const m = new THREE.Mesh(mergeGeometries(parts.map((g) => g.toNonIndexed()), false), new THREE.MeshLambertMaterial({ color: '#d6d8da' }))
    mats.push(m.material); m.castShadow = true; m.receiveShadow = true; root.add(m)
  }
}
function offsetLine(p, off) {
  return p.map((q, i) => {
    const a = p[Math.max(0, i - 1)], b = p[Math.min(p.length - 1, i + 1)]
    const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1
    return [q[0] - (dz / l) * off, q[1] + (dx / l) * off]
  })
}
