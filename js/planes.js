import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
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

// Dimensions in scene units (1 = 10 m) at true size; the group is scaled up for the miniature look.
function buildClass(kind) {
  const body = [], wings = [], paint = [], dark = []
  if (kind === 'vehicle') {
    const b = new THREE.BoxGeometry(0.4, 0.3, 0.8); b.translate(0, 0.25, 0)
    paint.push(b)
    return { body: null, wings: null, paint: clean(mergeGeometries(paint.map(clean))), dark: null, len: 0.8 }
  }
  if (kind === 'heli') {
    const f = new THREE.CapsuleGeometry(0.18, 0.5, 4, 8); f.rotateX(Math.PI / 2); f.translate(0, 0.25, 0); paint.push(f)
    const boom = new THREE.CylinderGeometry(0.04, 0.06, 0.9, 6); boom.rotateX(Math.PI / 2); boom.translate(0, 0.32, 0.65); paint.push(boom)
    const rotor = new THREE.CylinderGeometry(0.6, 0.6, 0.01, 18); rotor.translate(0, 0.5, 0); dark.push(rotor)
    const skid = new THREE.BoxGeometry(0.4, 0.03, 0.7); skid.translate(0, 0.02, 0); dark.push(skid)
    return { body: null, wings: null, paint: mergeGeometries(paint.map(clean)), dark: mergeGeometries(dark.map(clean)), len: 1.2 }
  }
  const D = {
    heavy: { L: 6.6, R: 0.31, S: 6.2, C: 1.1, T: 0.3, SW: 1.5, eng: 2, er: 0.16 },
    narrow: { L: 3.8, R: 0.2, S: 3.5, C: 0.7, T: 0.2, SW: 0.8, eng: 2, er: 0.1 },
    regional: { L: 3.0, R: 0.15, S: 2.7, C: 0.5, T: 0.15, SW: 0.45, eng: 2, er: 0.07 },
    light: { L: 0.85, R: 0.07, S: 1.1, C: 0.16, T: 0.12, SW: 0, eng: 0, er: 0 },
  }[kind]
  const fus = new THREE.CapsuleGeometry(D.R, D.L - D.R * 2, 6, 12)
  fus.rotateX(Math.PI / 2); fus.translate(0, D.R + 0.08, 0)
  body.push(fus)
  const wy = D.R * (kind === 'light' ? 1.9 : 0.75) + 0.08
  const w = wing(D.S, D.C, D.C * 0.3, D.SW, 0.04); w.translate(0, wy, -D.L * 0.02); wings.push(w)
  const hs = wing(D.S * 0.36, D.C * 0.5, D.C * 0.2, D.SW * 0.5, 0.03); hs.translate(0, D.R * 1.4 + 0.08, D.L * 0.42); wings.push(hs)
  const vf = fin(D.R * 3.2, D.C * 0.7, D.C * 0.3, D.SW * 0.6 + 0.1, 0.04); vf.translate(0, D.R * 1.6 + 0.08, D.L * 0.4); paint.push(vf)
  const n = D.eng === 4 ? [-0.36, -0.2, 0.2, 0.36] : D.eng === 2 ? [-0.3, 0.3] : []
  for (const k of n) {
    const e = new THREE.CylinderGeometry(D.er, D.er * 0.85, D.C * 0.75, 10); e.rotateX(Math.PI / 2)
    e.translate(k * D.S, wy - D.er * 1.1, -D.L * 0.06 - Math.abs(k) * D.SW * 1.2 + D.C * 0.1)
    paint.push(e)
  }
  // a dark window band and cockpit to read as a plane at a glance
  const nose = new THREE.SphereGeometry(D.R * 0.62, 8, 6); nose.scale(1, 0.55, 1); nose.translate(0, D.R * 1.35 + 0.08, -D.L / 2 + D.R * 0.9); dark.push(nose)
  return {
    body: mergeGeometries(body.map(clean)), wings: mergeGeometries(wings.map(clean)),
    paint: mergeGeometries(paint.map(clean)), dark: mergeGeometries(dark.map(clean)), len: D.L, span: D.S,
  }
}

const classes = {}
const getClass = (k) => (classes[k] ||= buildClass(k))
const matCache = {}
const mat = (c, extra = {}) => (matCache[c + JSON.stringify(extra)] ||= new THREE.MeshStandardMaterial({ color: c, roughness: 0.55, metalness: 0.05, flatShading: true, ...extra }))
const SCALE = { heavy: 1.7, narrow: 1.9, regional: 2.0, light: 3, heli: 3, vehicle: 2.2 }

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
  const body = kind === 'vehicle' ? '#f2c230' : '#f7f7f5'
  if (c.body) inner.add(new THREE.Mesh(c.body, mat(body, { emissive: body, emissiveIntensity: 0.28 })))
  if (c.wings) inner.add(new THREE.Mesh(c.wings, mat('#dfe3e8', { emissive: '#dfe3e8', emissiveIntensity: 0.18 })))
  if (c.paint) inner.add(new THREE.Mesh(c.paint, mat(kind === 'vehicle' ? '#f2c230' : kind === 'heli' ? airline.accent : airline.tail)))
  if (c.dark) inner.add(new THREE.Mesh(c.dark, mat('#2b3440')))
  inner.traverse((o) => { if (o.isMesh) { o.castShadow = true } })
  // a thin dark rim so a white plane still reads against white clouds or concrete
  const rim = new THREE.Group()
  for (const m of [...inner.children]) if (m.isMesh) { const r = new THREE.Mesh(m.geometry, rimMat); r.userData.rim = true; rim.add(r) }
  rim.scale.set(1.12, 1, 1.07); rim.position.y = -0.35
  inner.add(rim)
  const s = SCALE[kind]
  inner.scale.setScalar(s)
  const drop = new THREE.Group()
  for (const m of [...inner.children]) if (m.isMesh && !m.userData.rim && m !== rim) { const r = new THREE.Mesh(m.geometry, dropMat); r.userData.rim = true; drop.add(r) }
  drop.scale.setScalar(s); drop.scale.y = 0.05; drop.visible = false
  g.add(drop)
  // nav lights (shown at night): red left wingtip, green right, white tail, red beacon
  const nav = new THREE.Group()
  if (kind !== 'vehicle') {
    const m = navMaterials()
    const span = (c.span || 1) * s / 2
    const y = 0.4 * s
    const add = (mtl, x, yy, z, size) => { const sp = new THREE.Sprite(mtl); sp.position.set(x, yy, z); sp.scale.setScalar(size); nav.add(sp); return sp }
    add(m.red, -span, y, 0, 3)
    add(m.green, span, y, 0, 3)
    add(m.white, 0, y, (c.len * s) / 2, 2.5)
    nav.userData.beacon = add(m.beacon, 0, y * 1.8, 0, 3.5)
  }
  nav.visible = false
  g.add(nav)
  // invisible, generous hit target for clicks and taps
  const hit = new THREE.Mesh(new THREE.SphereGeometry(Math.max(4, (c.len * s) / 1.6), 8, 6), new THREE.MeshBasicMaterial({ visible: false }))
  hit.position.y = 1
  g.add(hit)
  g.userData = { inner, nav, hit, drop, kind, length: c.len * s }
  return g
}

const dropMat = new THREE.MeshBasicMaterial({ color: '#1d2733', transparent: true, opacity: 0.3, depthWrite: false })
const rimMat = new THREE.MeshBasicMaterial({ color: '#1d2733', transparent: true, opacity: 0.6, depthWrite: false })

// Soft round shadow under each aircraft (stays visible when real shadows fall off-map).
let blobTex
export function makeBlob() {
  if (!blobTex) {
    const cv = document.createElement('canvas'); cv.width = cv.height = 64
    const x = cv.getContext('2d')
    const gr = x.createRadialGradient(32, 32, 2, 32, 32, 32)
    gr.addColorStop(0, 'rgba(0,0,0,0.45)'); gr.addColorStop(1, 'rgba(0,0,0,0)')
    x.fillStyle = gr; x.fillRect(0, 0, 64, 64)
    blobTex = new THREE.CanvasTexture(cv)
  }
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false }))
  m.rotation.x = -Math.PI / 2
  return m
}
