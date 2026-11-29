import * as THREE from 'three'
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { glowTexture } from './world.js'

// Tail colours by ICAO airline prefix. Unknown operators get a stable colour from their callsign.
const AIRLINES = {
  AAL: ['American', '#a7b4c2', '#c8102e'], UAL: ['United', '#1b3d8f', '#1b3d8f'], DAL: ['Delta', '#0b2a5b', '#c01933'], SWA: ['Southwest', '#304cb2', '#f9b612'],
  ENY: ['Envoy', '#a7b4c2', '#36495a'], SKW: ['SkyWest', '#0b2a5b', '#7a8aa0'], ASA: ['Alaska', '#01426a', '#64ccc9'], JBU: ['JetBlue', '#00205b', '#0033a0'],
  NKS: ['Spirit', '#ffe600', '#1a1a1a'], FFT: ['Frontier', '#1e7b4b', '#1e7b4b'], RPA: ['Republic', '#0b2a5b', '#c8102e'], PDT: ['Piedmont', '#a7b4c2', '#c8102e'],
  FDX: ['FedEx', '#4d148c', '#ff6600'], UPS: ['UPS', '#4b2e1e', '#ffb500'], AAY: ['Allegiant', '#f7a800', '#004b8d'], EJA: ['NetJets', '#2a2f36', '#9aa3ad'],
  BAW: ['British Airways', '#1f3d7a', '#c8102e'], VIR: ['Virgin Atlantic', '#c8102e', '#8a1538'], SHT: ['British Airways', '#1f3d7a', '#c8102e'], EIN: ['Aer Lingus', '#00715f', '#89c541'],
  DLH: ['Lufthansa', '#05164d', '#f9ba00'], AFR: ['Air France', '#002157', '#e4002b'], KLM: ['KLM', '#00a1de', '#00a1de'], IBE: ['Iberia', '#d7192d', '#ffcc00'],
  SAS: ['SAS', '#000a4b', '#000a4b'], SWR: ['Swiss', '#e30613', '#e30613'], AUA: ['Austrian', '#e30613', '#e30613'], TAP: ['TAP', '#00a650', '#e2001a'],
  ACA: ['Air Canada', '#d22630', '#1a1a1a'], QTR: ['Qatar', '#5c0632', '#5c0632'], UAE: ['Emirates', '#c8102e', '#3d7c3f'], ETD: ['Etihad', '#bd8b13', '#bd8b13'],
  SIA: ['Singapore', '#11256b', '#f99f1c'], CPA: ['Cathay', '#006564', '#006564'], ANA: ['ANA', '#13448f', '#00a3e0'], JAL: ['JAL', '#cc0000', '#cc0000'],
  EZY: ['easyJet', '#ff6600', '#ff6600'], RYR: ['Ryanair', '#073590', '#f1c933'], WZZ: ['Wizz', '#c6007e', '#c6007e'], LOG: ['Loganair', '#003366', '#e4002b'],
  THY: ['Turkish', '#c8102e', '#c8102e'], SVA: ['Saudia', '#006b3f', '#c9a14a'], GFA: ['Gulf Air', '#b88a3b', '#b88a3b'], OMA: ['Oman Air', '#8a6d3b', '#007a5e'],
  IGO: ['IndiGo', '#1a2b6d', '#1a2b6d'], AIC: ['Air India', '#c8102e', '#7b1e2a'], AXB: ['Air India Express', '#e95320', '#e95320'], SEJ: ['SpiceJet', '#d41e2b', '#f7b500'],
  AKJ: ['Akasa', '#ff6c2c', '#ff6c2c'], VTI: ['Vistara', '#5f2468', '#c7a35a'], IAD: ['AirAsia India', '#ff0000', '#ff0000'], ALK: ['SriLankan', '#003b75', '#d71e3a'],
  MAS: ['Malaysia', '#003d7c', '#e2231a'], FDB: ['flydubai', '#ff6200', '#00205b'], ABY: ['Air Arabia', '#e2001a', '#e2001a'], KAC: ['Kuwait', '#0e4c92', '#0e4c92'],
}

export function airlineOf(callsign) {
  const p = (callsign || '').slice(0, 3).toUpperCase()
  if (/^[A-Z]{3}$/.test(p) && /\d/.test((callsign || '').slice(3, 4) || '')) return AIRLINES[p] ? { code: p, name: AIRLINES[p][0], tail: AIRLINES[p][1], accent: AIRLINES[p][2] } : { code: p, name: null, tail: hashColor(p), accent: hashColor(p + 'x') }
  return { code: null, name: null, tail: hashColor(callsign || 'x'), accent: '#7b8794' }
}
function hashColor(s) {
  let h = 0
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return new THREE.Color().setHSL((h % 360) / 360, 0.5, 0.45).getStyle()
}

// --- model classes ---------------------------------------------------------
const HEAVY = /^(B74|B77|B78|A33|A34|A35|A38|B76|MD11|IL96|A30|A31)/
const REGIONAL = /^(CRJ|E1[3-7]|E75|E70|AT[4-7]|DH8|SF34|J41|E45|E35|CL|GLF|GL[5-7]|C68|C56|C25|E55|LJ|FA|H25|PC24|E50|E54)/
const LIGHT = /^(C1[5-9]|C2[0-1]|C17[0-9]|P28|PA|SR2|DA4|DA2|BE[0-9]|M20|C82|C30|PC12|TBM|P46|AA5|DV20)/
const HELI = /^(EC|AS3|AS5|A10|A13|A16|A169|AW|B06|B407|B429|R44|R22|S76|H13|H14|H16|EH10|BK17)/

export function classify(type, cat) {
  const t = (type || '').toUpperCase()
  if (cat === 'A7' || HELI.test(t)) return 'heli'
  if (cat && cat[0] === 'C') return 'vehicle'
  if (HEAVY.test(t) || cat === 'A5' || cat === 'A4') return 'heavy'
  if (LIGHT.test(t) || cat === 'A1') return 'light'
  if (REGIONAL.test(t) || cat === 'A2') return 'regional'
  return 'narrow'
}

function wing(span, rootChord, tipChord, sweep, thick) {
  const s = new THREE.Shape()
  s.moveTo(0, rootChord / 2)
  s.lineTo(span / 2, rootChord / 2 - sweep)
  s.lineTo(span / 2, rootChord / 2 - sweep - tipChord)
  s.lineTo(0, -rootChord / 2)
  s.lineTo(-span / 2, rootChord / 2 - sweep - tipChord)
  s.lineTo(-span / 2, rootChord / 2 - sweep)
  s.closePath()
  const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: false })
  g.rotateX(-Math.PI / 2)
  return g
}
function fin(height, rootChord, tipChord, sweep, thick) {
  const s = new THREE.Shape()
  s.moveTo(rootChord / 2, 0)
  s.lineTo(rootChord / 2 - sweep, height)
  s.lineTo(rootChord / 2 - sweep - tipChord, height)
  s.lineTo(-rootChord / 2, 0)
  s.closePath()
  const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: false })
  g.translate(0, 0, -thick / 2)
  g.rotateY(Math.PI / 2)
  return g
}
const clean = (g) => { g = g.index ? g.toNonIndexed() : g; g.deleteAttribute('uv'); return g }
const merge = (list) => (list.length ? mergeGeometries(list.map(clean)) : null)
const box = (w, h, d, x, y, z) => { const b = new THREE.BoxGeometry(w, h, d); b.translate(x, y, z); return b }

// Dimensions in scene units (1 = 10 m) at true size; the group is scaled up a little for the miniature look.
// Parts are grouped by what they are painted: white body, grey wings, livery (fin, winglets, cheat mark),
// engines and dark details (windscreen, windows, intakes).
function buildClass(kind) {
  const P = { body: [], wings: [], livery: [], engines: [], dark: [] }
  let len, span
  if (kind === 'vehicle') {
    P.livery.push(box(0.4, 0.3, 0.8, 0, 0.25, 0)); P.dark.push(box(0.36, 0.08, 0.2, 0, 0.42, -0.22))
    len = 0.8; span = 0.4
  } else if (kind === 'heli') {
    const f = new THREE.CapsuleGeometry(0.18, 0.5, 4, 10); f.rotateX(Math.PI / 2); f.translate(0, 0.25, 0); P.livery.push(f)
    const boom = new THREE.CylinderGeometry(0.04, 0.06, 0.9, 6); boom.rotateX(Math.PI / 2); boom.translate(0, 0.32, 0.65); P.livery.push(boom)
    P.dark.push(box(0.03, 0.22, 0.12, 0, 0.42, 1.06))
    const rotor = new THREE.CylinderGeometry(0.6, 0.6, 0.01, 20); rotor.translate(0, 0.5, 0); P.dark.push(rotor)
    const glass = new THREE.SphereGeometry(0.15, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2); glass.rotateX(-Math.PI / 2); glass.translate(0, 0.28, -0.32); P.dark.push(glass)
    P.dark.push(box(0.4, 0.03, 0.7, 0, 0.02, 0))
    len = 1.2; span = 1.2
  } else {
    const D = {
      heavy: { L: 6.6, R: 0.31, S: 6.2, C: 1.1, SW: 1.5, er: 0.17, wl: 0 },
      narrow: { L: 3.8, R: 0.2, S: 3.5, C: 0.7, SW: 0.8, er: 0.1, wl: 0.22 },
      regional: { L: 3.0, R: 0.15, S: 2.7, C: 0.5, SW: 0.45, er: 0.07, wl: 0.16 },
      light: { L: 0.85, R: 0.07, S: 1.1, C: 0.16, SW: 0, er: 0, wl: 0 },
    }[kind]
    const y0 = D.R + 0.08 // fuselage centre height
    const fus = new THREE.CapsuleGeometry(D.R, D.L - D.R * 2, 6, 14)
    fus.rotateX(Math.PI / 2); fus.translate(0, y0, 0)
    P.body.push(fus)
    const wy = kind === 'light' ? y0 + D.R * 0.9 : y0 - D.R * 0.35
    const w = wing(D.S, D.C, D.C * 0.3, D.SW, 0.045); w.translate(0, wy, -D.L * 0.02); P.wings.push(w)
    const hs = wing(D.S * 0.36, D.C * 0.5, D.C * 0.2, D.SW * 0.5, 0.03); hs.translate(0, y0 + D.R * 0.4, D.L * 0.42); P.wings.push(hs)
    const vf = fin(D.R * 3.2, D.C * 0.7, D.C * 0.3, D.SW * 0.6 + 0.1, 0.045); vf.translate(0, y0 + D.R * 0.6, D.L * 0.4); P.livery.push(vf)
    // winglets at the tips, in the tail colour
    if (D.wl) for (const sgn of [-1, 1]) {
      const wl = fin(D.wl, D.C * 0.28, D.C * 0.12, D.C * 0.12, 0.03)
      wl.translate(sgn * D.S / 2, wy + 0.03, -D.L * 0.02 + D.SW - D.C / 2 + D.C * 0.15)
      P.livery.push(wl)
    }
    // engines under the wings, with dark intakes
    if (D.er) for (const k of [-0.3, 0.3]) {
      // hung just ahead of the leading edge at 30% of the span
      const ez = -D.L * 0.02 - D.C / 2 + Math.abs(k) * 2 * D.SW + D.C * 0.08, ex = k * D.S, ey = wy - D.er * 1.05
      const e = new THREE.CylinderGeometry(D.er, D.er * 0.8, D.C * 0.8, 12); e.rotateX(Math.PI / 2); e.translate(ex, ey, ez)
      P.engines.push(e)
      const intake = new THREE.CylinderGeometry(D.er * 0.78, D.er * 0.78, 0.02, 12); intake.rotateX(Math.PI / 2); intake.translate(ex, ey, ez - D.C * 0.4 - 0.005)
      P.dark.push(intake)
    }
    if (kind !== 'light') {
      // window lines, a short livery mark forward of the wing, and the windscreen
      for (const sgn of [-1, 1]) {
        P.dark.push(box(0.012, D.R * 0.16, D.L * 0.62, sgn * D.R * 0.985, y0 + D.R * 0.28, D.L * 0.02))
        P.livery.push(box(0.012, D.R * 0.34, D.L * 0.13, sgn * D.R * 0.99, y0 - D.R * 0.05, -D.L * 0.27))
      }
      const ws = new THREE.SphereGeometry(D.R * 0.98, 12, 6, Math.PI * 0.18, Math.PI * 0.64, Math.PI * 0.2, Math.PI * 0.2)
      ws.rotateX(-Math.PI / 2); ws.rotateY(Math.PI); ws.translate(0, y0, -D.L / 2 + D.R * 1.05)
      P.dark.push(ws)
    } else {
      P.dark.push(box(D.R * 1.5, D.R * 0.6, D.R * 1.6, 0, y0 + D.R * 0.75, -D.L * 0.12))
    }
    len = D.L; span = D.S
  }
  const parts = {}
  for (const k in P) parts[k] = merge(P[k])
  // a smoothed copy of everything for the dark outline shell
  const all = merge(Object.values(parts).filter(Boolean))
  all.deleteAttribute('normal')
  const shell = mergeVertices(all, 1e-4); shell.computeVertexNormals()
  return { parts, shell, len, span }
}

const classes = {}
const getClass = (k) => (classes[k] ||= buildClass(k))
const matCache = {}
const mat = (c, extra = {}) => (matCache[c + JSON.stringify(extra)] ||= new THREE.MeshStandardMaterial({ color: c, roughness: 0.6, metalness: 0.02, flatShading: true, ...extra }))
const SCALE = { heavy: 1.4, narrow: 1.5, regional: 1.6, light: 2.2, heli: 2.2, vehicle: 1.8 }

// Outline: the back faces of a shell pushed out along its normals by about one screen pixel.
export const outlineWidth = { value: 0.05 }
const outlineMat = new THREE.ShaderMaterial({
  side: THREE.BackSide,
  uniforms: { uW: outlineWidth, uColor: { value: new THREE.Color('#252b33') } },
  vertexShader: 'uniform float uW; void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); vec3 n = normalize(normalMatrix * normal); mv.xyz += n * uW; gl_Position = projectionMatrix * mv; }',
  fragmentShader: 'uniform vec3 uColor; void main(){ gl_FragColor = vec4(uColor, 1.0); }',
})

let navMats
function navMaterials() {
  if (navMats) return navMats
  const t = glowTexture()
  const mk = (color) => new THREE.SpriteMaterial({ map: t, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })
  navMats = { red: mk('#ff3b3b'), green: mk('#3bff6a'), white: mk('#ffffff'), beacon: mk('#ff2020') }
  return navMats
}

export function makePlane(kind, airline) {
  const c = getClass(kind)
  const g = new THREE.Group()
  const inner = new THREE.Group()
  g.add(inner)
  const P = c.parts
  const white = '#f8f8f6', liv = kind === 'vehicle' ? '#f2c230' : kind === 'heli' ? airline.accent : airline.tail
  const eng = kind === 'vehicle' ? liv : airline.engine || airline.tail
  if (P.body) inner.add(new THREE.Mesh(P.body, mat(white, { emissive: white, emissiveIntensity: 0.22 })))
  if (P.wings) inner.add(new THREE.Mesh(P.wings, mat('#c9cfd6', { emissive: '#c9cfd6', emissiveIntensity: 0.12 })))
  if (P.livery) inner.add(new THREE.Mesh(P.livery, mat(liv)))
  if (P.engines) inner.add(new THREE.Mesh(P.engines, mat(eng)))
  if (P.dark) inner.add(new THREE.Mesh(P.dark, mat('#27303b')))
  const shell = new THREE.Mesh(c.shell, outlineMat); shell.userData.rim = true
  inner.add(shell)
  const s = SCALE[kind]
  inner.scale.setScalar(s)
  // plane-shaped shadow, placed on the ground (or the clouds) under the aircraft each frame
  const drop = new THREE.Group()
  for (const k of ['body', 'wings', 'livery', 'engines']) if (P[k]) drop.add(new THREE.Mesh(P[k], dropMat))
  drop.scale.set(s, 0.001, s)
  g.add(drop)
  // nav lights (shown at night): red left wingtip, green right, white tail, red beacon
  const nav = new THREE.Group()
  if (kind !== 'vehicle') {
    const m = navMaterials()
    const span = (c.span || 1) * s / 2
    const y = 0.4 * s
    const add = (mtl, x, yy, z, size) => { const sp = new THREE.Sprite(mtl); sp.position.set(x, yy, z); sp.scale.setScalar(size); nav.add(sp); return sp }
    add(m.red, -span, y, 0, 2.4)
    add(m.green, span, y, 0, 2.4)
    add(m.white, 0, y, (c.len * s) / 2, 2)
    nav.userData.beacon = add(m.beacon, 0, y * 1.8, 0, 2.8)
  }
  nav.visible = false
  g.add(nav)
  g.userData = { inner, nav, drop, kind, length: c.len * s, span: c.span * s }
  return g
}

const dropMat = new THREE.MeshBasicMaterial({ color: '#1d2733', transparent: true, opacity: 0.3, depthWrite: true })

// A small portrait of one aircraft for the plane page.
let thumb
export function renderThumb(canvas, kind, airline) {
  if (!thumb) {
    const r = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true })
    r.setPixelRatio(Math.min(devicePixelRatio, 2)); r.outputColorSpace = THREE.SRGBColorSpace
    const scene = new THREE.Scene()
    scene.add(new THREE.AmbientLight('#ffffff', 1.5))
    const d = new THREE.DirectionalLight('#ffffff', 1.4); d.position.set(-3, 6, -2); scene.add(d)
    const cam = new THREE.PerspectiveCamera(24, 1, 0.1, 100)
    thumb = { r, scene, cam, model: null }
  }
  const { r, scene, cam } = thumb
  const w = canvas.clientWidth || 220, h = canvas.clientHeight || 110
  r.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix()
  if (thumb.model) scene.remove(thumb.model)
  const m = makePlane(kind, airline)
  m.userData.drop.visible = false
  m.userData.inner.scale.setScalar(1)
  m.rotation.y = Math.PI * 0.8
  scene.add(m); thumb.model = m
  const c = getClass(kind), size = Math.max(c.len, c.span || c.len)
  cam.position.set(size * 0.95, size * 1.15, size * 1.55); cam.lookAt(0, 0.1, 0)
  const keep = outlineWidth.value
  outlineWidth.value = size * 0.0045
  r.render(scene, cam)
  outlineWidth.value = keep
}
