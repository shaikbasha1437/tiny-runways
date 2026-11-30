import * as THREE from 'three'
import { AIRPORTS, ORDER } from './airports.js'
import { makeProjector, distNm, bearing, UNIT } from './geo.js'
import { sunPosition } from './sun.js'
import { buildWorld } from './world.js'
import { cloudTexture } from './textures.js'
import { airlineOf, paintOf } from './planes.js'
import { resolveType } from './types.js'
import { Fleet, renderThumb, outlineWidth } from './fleet.js'
import { Feed } from './data.js'
import { Imagery, grade } from './imagery.js'
import { CONFIG } from './config.js'

const $ = (id) => document.getElementById(id)
const hud = $('hud')
const touch = matchMedia('(pointer: coarse)').matches

// ---------- renderer ----------
let renderer
try {
  renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
} catch (e) {
  $('welcome-text').textContent = 'This needs WebGL, which this browser has turned off.'
  throw e
}
renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
renderer.setSize(innerWidth, innerHeight)
renderer.shadowMap.enabled = true
renderer.shadowMap.type = THREE.PCFSoftShadowMap
renderer.outputColorSpace = THREE.SRGBColorSpace
$('stage').appendChild(renderer.domElement)
const canvas = renderer.domElement

const scene = new THREE.Scene()
scene.background = new THREE.Color('#d9e0e3')
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 14000)
// Looking north and down at 56°, like a model on a table: building fronts and aircraft have depth,
// and an aircraft's height shows as the gap between it and its shadow.
const TILT = 56 * Math.PI / 180, SIN_T = Math.sin(TILT), COS_T = Math.cos(TILT)
const ambient = new THREE.AmbientLight('#ffffff', 1.25)
const sun = new THREE.DirectionalLight('#fffaf0', 1.1)
sun.castShadow = true
sun.shadow.mapSize.set(touch ? 2048 : 4096, touch ? 2048 : 4096)
sun.shadow.bias = -0.0005
sun.shadow.normalBias = 0.02
sun.shadow.camera.near = 1; sun.shadow.camera.far = 8000
ambient.layers.enableAll(); sun.layers.enableAll()
scene.add(ambient, sun, sun.target)

// ---------- the cloud ring around the model ----------
const fog = new THREE.Mesh(new THREE.PlaneGeometry(40000, 40000), new THREE.ShaderMaterial({
  transparent: true, depthWrite: false,
  uniforms: { uC: { value: new THREE.Vector2() }, uR: { value: 600 }, uT: { value: 0 }, uTex: { value: cloudTexture() }, uNight: { value: 0 }, uReveal: { value: 0 } },
  vertexShader: 'varying vec2 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xz; gl_Position = projectionMatrix * viewMatrix * w; }',
  fragmentShader: `uniform vec2 uC; uniform float uR, uT, uNight, uReveal; uniform sampler2D uTex; varying vec2 vW;
    void main(){
      float a = texture2D(uTex, vW / 1500.0 + vec2(uT * 0.0016, uT * 0.0007)).r;
      float b = texture2D(uTex, vW / 520.0 - vec2(uT * 0.0025, -uT * 0.0012)).r;
      float c = texture2D(uTex, vW / 190.0 + vec2(uT * 0.004, 0.0)).r;
      float n = a * 0.55 + b * 0.3 + c * 0.15;
      float d = length(vW - uC) / uR;
      float edge = smoothstep(0.93, 1.01, d + (n - 0.5) * 0.36);
      // the welcome fog burns off from the middle outwards
      edge = max(edge, 1.0 - smoothstep(0.0, 1.0, uReveal * 1.6 - d * 0.6));
      vec3 col = mix(vec3(0.80, 0.83, 0.85), vec3(0.985, 0.99, 0.99), smoothstep(0.35, 0.75, n));
      col *= mix(1.0, 0.33, uNight);
      gl_FragColor = vec4(col, edge);
    }`,
}))
fog.rotation.x = -Math.PI / 2
fog.position.y = 6
fog.renderOrder = 10
scene.add(fog)

// ---------- camera control: drag to pan, wheel/pinch to zoom ----------
const view = { cx: 0, cz: 0, s: 1, minS: 0.03, maxS: 4, R: 600 } // s = scene units per CSS pixel
let flyAnim = null, vel = { x: 0, z: 0 }
function applyCamera() {
  const w = innerWidth * view.s / 2, h = innerHeight * view.s / 2
  camera.left = -w; camera.right = w; camera.top = h; camera.bottom = -h
  camera.position.set(view.cx, 5000 * SIN_T, view.cz + 5000 * COS_T)
  camera.lookAt(view.cx, 0, view.cz)
  camera.updateProjectionMatrix()
}
function clampView() {
  view.s = THREE.MathUtils.clamp(view.s, view.minS, view.maxS)
  if (following) return
  const lim = view.R * 2.6
  const d = Math.hypot(view.cx - view.c0x, view.cz - view.c0z)
  if (d > lim) { view.cx = view.c0x + (view.cx - view.c0x) * lim / d; view.cz = view.c0z + (view.cz - view.c0z) * lim / d }
}
function zoomAt(px, py, f) {
  const wx = view.cx + (px - innerWidth / 2) * view.s, wz = view.cz + (py - innerHeight / 2) * view.s / SIN_T
  view.s = THREE.MathUtils.clamp(view.s * f, view.minS, view.maxS)
  view.cx = wx - (px - innerWidth / 2) * view.s; view.cz = wz - (py - innerHeight / 2) * view.s / SIN_T
  clampView()
}
const pointers = new Map()
let dragMoved = 0, lastPinch = null, lastMove = 0
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId)
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
  dragMoved = 0; vel = { x: 0, z: 0 }; flyAnim = null
  if (pointers.size === 1) following = false
  canvas.classList.add('dragging')
})
canvas.addEventListener('pointermove', (e) => {
  const p = pointers.get(e.pointerId)
  if (!p) { hover(e); return }
  const dx = e.clientX - p.x, dy = e.clientY - p.y
  p.x = e.clientX; p.y = e.clientY
  if (pointers.size === 1) {
    view.cx -= dx * view.s; view.cz -= dy * view.s / SIN_T
    const now = performance.now(), dt = Math.max(8, now - lastMove); lastMove = now
    vel = { x: -dx * view.s / dt * 16, z: -dy * view.s / SIN_T / dt * 16 }
    dragMoved += Math.abs(dx) + Math.abs(dy)
    if (dragMoved > 6) setFollow(false)
  } else if (pointers.size === 2) {
    const [a, b] = [...pointers.values()]
    const dist = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2
    if (lastPinch) { view.cx -= (mx - lastPinch.mx) * view.s; view.cz -= (my - lastPinch.my) * view.s / SIN_T; zoomAt(mx, my, lastPinch.d / dist) }
    lastPinch = { d: dist, mx, my }
    dragMoved += 10
  }
  clampView()
})
const endPointer = (e) => {
  const was = pointers.size
  pointers.delete(e.pointerId)
  if (pointers.size < 2) lastPinch = null
  if (!pointers.size) canvas.classList.remove('dragging')
  if (was === 1 && dragMoved < 6 && e.type === 'pointerup') click(e)
  if (performance.now() - lastMove > 80) vel = { x: 0, z: 0 }
}
canvas.addEventListener('pointerup', endPointer)
canvas.addEventListener('pointercancel', endPointer)
canvas.addEventListener('wheel', (e) => {
  e.preventDefault(); flyAnim = null
  zoomAt(e.clientX, e.clientY, Math.exp(e.deltaY * (e.ctrlKey ? 0.01 : 0.0018)))
}, { passive: false })
canvas.addEventListener('dblclick', (e) => { flyAnim = null; zoomAt(e.clientX, e.clientY, 0.5) })
function flyTo(cx, cz, s, ms = 900) { flyAnim = { t0: performance.now(), ms, from: { ...view }, to: { cx, cz, s } } }

// ---------- finishing pass: tilt-shift softness at the top and bottom, a vignette, a light grade ----------
const usePost = !touch && new URLSearchParams(location.search).get('post') !== '0'
const postRT = usePost ? new THREE.WebGLRenderTarget(1, 1, { samples: 4, type: THREE.HalfFloatType }) : null
const postScene = new THREE.Scene(), postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
const postMat = new THREE.ShaderMaterial({
  uniforms: { tDiffuse: { value: postRT?.texture }, uRes: { value: new THREE.Vector2(1, 1) }, uAmt: { value: 2.6 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform vec2 uRes; uniform float uAmt; varying vec2 vUv;
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      float r = smoothstep(0.2, 0.5, abs(vUv.y - 0.5)) * uAmt;
      if (r > 0.25) {
        vec3 acc = c;
        for (int i = 0; i < 12; i++) {
          float a = float(i) * 2.39996, rr = sqrt((float(i) + 0.5) / 12.0) * r;
          acc += texture2D(tDiffuse, vUv + vec2(cos(a), sin(a)) * rr / uRes).rgb;
        }
        c = acc / 13.0;
      }
      vec2 q = (vUv - 0.5) * vec2(1.0, 1.15);
      c *= 1.0 - dot(q, q) * 0.42;
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, 1.06);
      gl_FragColor = vec4(max(c, 0.0), 1.0);
      #include <colorspace_fragment>
    }`,
  depthTest: false, depthWrite: false,
})
postScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), postMat))
function sizePost() {
  if (!postRT) return
  const d = renderer.getPixelRatio()
  postRT.setSize(Math.round(innerWidth * d), Math.round(innerHeight * d)); postMat.uniforms.uRes.value.set(innerWidth * d, innerHeight * d)
  postMat.uniforms.uAmt.value = 2.6 * d
}
sizePost()
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); sizePost(); setLimits(); placeLive() })

// ---------- state ----------
let airport, proj, world, feed, center = [0, 0]
const planes = new Map()
let selected = null, following = false, nightF = 0, weather = null, metar = null
// every aircraft is drawn through two instanced fleets: one over the clouds, one for the selected aircraft on top
const fleetAir = new Fleet(scene, 1), fleetSel = new Fleet(scene, 2)
const dropM = new THREE.Matrix4(), dropQ = new THREE.Quaternion(), dropP = new THREE.Vector3(), dropS = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0)
// models are true to scale against each other; all are drawn 1.5x so they read on the map like the original
const MODEL_SCALE = 1.5
const routeCache = new Map()

// ---------- airport picker ----------
for (const code of ORDER) {
  const b = document.createElement('button')
  b.type = 'button'; b.dataset.code = code
  b.innerHTML = `${code}<small>${AIRPORTS[code].short || AIRPORTS[code].city.split(' · ')[0]}</small>`
  b.addEventListener('click', () => { location.hash = code })
  $('airports').appendChild(b)
}
addEventListener('hashchange', () => loadAirport(codeFromHash()))
function codeFromHash() { const c = location.hash.slice(1).toUpperCase(); return AIRPORTS[c] ? c : 'HYD' }

function setLimits() {
  const m = Math.min(innerWidth, innerHeight)
  view.maxS = (view.R * 2 * 2.6) / m
  view.minS = 0.03
  clampView()
}
function homeScale() { return (view.R * 2 * 1.08) / Math.min(innerWidth, innerHeight - freeTop()) }
// on phones the panel sits over the top of the map, so centre the model in the space below it
function freeTop() { return innerWidth <= 600 ? Math.min(innerHeight * 0.45, hud.getBoundingClientRect().bottom + 8 + $('live').offsetHeight + 8) : 0 }
function goHome() {
  view.s = homeScale()
  view.cx = center[0]; view.cz = center[1] - (freeTop() / 2) * view.s / SIN_T
}

async function loadAirport(code) {
  if (airport?.code === code) return
  airport = AIRPORTS[code]
  proj = makeProjector(airport)
  for (const b of $('airports').children) b.setAttribute('aria-selected', String(b.dataset.code === code))
  $('title').textContent = `Tiny ${code}`
  $('intro-name').textContent = `${airport.name} (${code})`
  document.title = `Tiny ${code} · Tiny Runways`
  showPage('airport'); deselect()
  feed?.stop()
  for (const p of planes.values()) removePlane(p)
  planes.clear()
  if (world) { scene.remove(world.root); world.dispose(); world = null }
  const welcome = $('welcome')
  welcome.classList.remove('open')
  $('welcome-text').textContent = `Welcome to Tiny ${code}`
  fog.material.uniforms.uReveal.value = 0
  try {
    const osm = await (await fetch(`data/${code}.osm.json`)).json()
    osmData = osm
    if (airport.code !== code) return
    const qs = new URLSearchParams(location.search)
    useImagery = qs.get('imagery') !== '0'
    const extra = useImagery ? await fetch(`data/${code}.extra.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null) : null
    if (airport.code !== code) return
    world = buildWorld(osm, airport, { imagery: useImagery, extra, layers: qs.get('layers')?.split(',') })
    scene.add(world.root)
  } catch (e) { console.error(e); $('welcome-text').textContent = 'The airport map could not be loaded.'; return }
  // frame the model: centre on the runways, ring just outside them
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
  for (const r of world.runways) for (const [x, z] of [r.a, r.b]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z) }
  center = [(x0 + x1) / 2, (z0 + z1) / 2]
  view.R = Math.max(300, Math.hypot(x1 - x0, z1 - z0) / 2 + 130)
  view.c0x = center[0]; view.c0z = center[1]
  setLimits()
  goHome()
  imagery?.dispose(); imagery = null
  $('credit').hidden = !useImagery
  if (useImagery) imagery = new Imagery(scene, airport, center, view.R, { aprons: osmData.apron.map((f) => f.pts.map(([e, n]) => [e / 10, -n / 10])), maskSize: 2048, maxZ: touch ? 18 : 19, anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()) })
  fog.material.uniforms.uC.value.set(center[0], center[1])
  fog.material.uniforms.uR.value = view.R
  const at = new URLSearchParams(location.search).get('at')?.split(',').map(Number)
  if (at?.length === 3 && at.every(Number.isFinite)) { view.cx = center[0] + at[0]; view.cz = center[1] + at[1]; view.s = at[2] }
  updateSky(); renderRunways()
  feed = new Feed(airport, renderLive)
  renderLive({ mode: 'loading' })
  feed.start()
  loadWeather(code); loadMetar(code)
  requestAnimationFrame(() => { welcome.classList.add('open'); revealT0 = performance.now() })
}
let revealT0 = 0, roofT = 0, roofKey = '', imagery = null, useImagery = true, osmData = null

// ---------- panel pages ----------
function showPage(v) {
  hud.dataset.view = v
  for (const p of document.querySelectorAll('.page')) p.inert = p.id !== `${v}-page`
  placeLive()
}
document.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => { showPage(b.dataset.open.replace('-page', '')); if (b.dataset.open === 'flights-page') renderFlights(true) }))
document.querySelectorAll('.back').forEach((b) => b.addEventListener('click', () => { if (hud.dataset.view === 'plane') deselect(); showPage('airport') }))
$('details').addEventListener('toggle', placeLive)
document.querySelectorAll('details.sub').forEach((d) => d.addEventListener('toggle', placeLive))
function placeLive() { requestAnimationFrame(() => { const r = hud.getBoundingClientRect(); $('live').style.top = `${r.bottom + 8}px` }) }
new ResizeObserver(placeLive).observe(hud)
$('hud-toggle').addEventListener('click', () => {
  const collapsed = hud.dataset.collapsed !== 'true'
  hud.dataset.collapsed = String(collapsed)
  $('hud-toggle').setAttribute('aria-expanded', String(!collapsed))
})
// search
$('search-toggle').addEventListener('click', () => {
  const on = hud.dataset.search !== 'true'
  hud.dataset.search = String(on)
  $('search').hidden = !on
  $('search-toggle').setAttribute('aria-expanded', String(on))
  if (on) $('search').focus(); else { $('search').value = ''; $('search-miss').hidden = true }
})
$('search').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return
  const q = $('search').value.trim().toUpperCase().replace(/\s+/g, '')
  if (!q) return
  const hit = currentList.find((p) => [p.flight, p.reg, p.hex].some((s) => (s || '').toUpperCase().replace(/-/g, '') === q.replace(/-/g, '')))
    || currentList.find((p) => [p.flight, p.reg].some((s) => (s || '').toUpperCase().includes(q)))
  if (hit) { $('search-miss').hidden = true; select(hit.hex, true) } else { $('search-miss').textContent = `No flight matching “${$('search').value}” near ${airport.code} right now.`; $('search-miss').hidden = false; placeLive() }
})

// ---------- live status ----------
function ago(sec) { return sec < 90 ? `${Math.max(0, Math.round(sec))} s ago` : sec < 5400 ? `${Math.round(sec / 60)} min ago` : `${(sec / 3600).toFixed(1)} h ago` }
function renderLive(s) {
  const el = $('live')
  el.className = 'card ' + s.mode
  let t = ''
  if (s.mode === 'loading') t = 'Connecting…'
  else if (s.mode === 'live') t = `Live · ${s.source === 'relay' ? (s.upstream || 'ADS-B') : s.source} · ${ago((Date.now() - s.updated) / 1000)}${s.error ? ' · retrying' : ''}`
  else if (s.mode === 'replay') {
    // be plain about it: this is a recording, and say how old
    const age = Date.now() / 1000 - s.capturedAt
    const at = new Date(s.capturedAt * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    if (s.delay != null) {
      t = `Near live · ${Math.max(1, Math.round(s.delay / 60))} min behind`
      el.classList.remove('stale'); el.classList.add('near')
      el.title = `Real positions played about ${Math.round(s.delay / 60)} minutes behind real time. Second-by-second updates need the relay (see the README).`
    } else {
      t = `Not live · recorded ${ago(age)}`
      el.classList.toggle('stale', age > 600)
      el.title = `Replaying traffic recorded at ${at} your time, in a loop. Live updates need the relay (see the README).`
    }
  }
  else if (s.mode === 'demo') t = 'Simulated demo traffic'
  else t = 'Live data unavailable'
  $('live-text').textContent = t
  // keep the intro honest about what the planes are right now
  $('intro-feed').textContent = s.mode === 'live' ? 'updated every few seconds'
    : s.mode === 'replay' ? (s.delay != null ? `played back about ${Math.max(1, Math.round(s.delay / 60))} minutes behind real time` : `replayed in a loop from a recording made ${ago(Date.now() / 1000 - s.capturedAt)}`)
    : s.mode === 'demo' ? 'but live data is unavailable, so simulated traffic is shown'
    : s.mode === 'loading' ? 'loading now' : 'when a feed is available (none is right now)'
  if (s.mode === 'none') { const b = document.createElement('button'); b.textContent = 'Demo'; b.title = 'Show simulated traffic'; b.onclick = () => feed.startDemo(); el.appendChild(b) } else el.querySelector('button')?.remove()
  renderFeeds()
}
setInterval(() => feed?.status && renderLive(feed.status), 1000)
function renderFeeds() {
  const s = feed?.status || {}
  const rows = []
  if (s.mode === 'live') rows.push(['Aircraft', `live via ${s.source === 'relay' ? 'relay' : s.source}${s.upstream ? ' (' + s.upstream + ')' : ''}, every ${Math.round((feed.pollMs || 5000) / 1000)} s`])
  else if (s.mode === 'replay') rows.push(['Aircraft', s.delay != null ? `${s.sources.join(' + ')}, about ${Math.round(s.delay / 60)} min behind real time` : `capture from ${s.sources.join(' + ')}, ${ago(Date.now() / 1000 - s.capturedAt)}, looped`])
  else rows.push(['Aircraft', s.mode === 'demo' ? 'simulated' : 'unavailable'])
  rows.push(['Weather', weather ? 'Open-Meteo' : '—'], ['METAR', metar ? 'aviationweather.gov' : '—'])
  $('feeds').innerHTML = rows.map(([k, v]) => `<div><span>${k}</span><b>${esc(v)}</b></div>`).join('')
}

// ---------- weather, METAR, runways ----------
const WMO = { 0: 'Clear', 1: 'Mostly clear', 2: 'Partly cloudy', 3: 'Overcast', 45: 'Fog', 48: 'Fog', 51: 'Drizzle', 53: 'Drizzle', 55: 'Drizzle', 61: 'Light rain', 63: 'Rain', 65: 'Heavy rain', 71: 'Snow', 73: 'Snow', 75: 'Heavy snow', 80: 'Showers', 81: 'Showers', 82: 'Heavy showers', 95: 'Thunderstorm', 96: 'Thunderstorm', 99: 'Thunderstorm' }
async function loadWeather(code) {
  const a = AIRPORTS[code]
  try {
    const j = await (await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${a.lat}&longitude=${a.lon}&current=temperature_2m,weather_code,wind_speed_10m,wind_direction_10m,visibility&wind_speed_unit=kn&timezone=auto`)).json()
    if (airport.code === code) { weather = j.current; renderAirportLine() }
  } catch { weather = null }
}
setInterval(() => airport && loadWeather(airport.code), 600000)
async function loadMetar(code) {
  metar = null; $('metar').textContent = 'Not available.'; $('metar-age').textContent = ''
  try {
    const got = await Promise.allSettled([CONFIG.LIVE_DATA_URL && `${CONFIG.LIVE_DATA_URL}metar.json`, `data/live/metar.json?v=${Math.floor(Date.now() / 60000)}`].filter(Boolean).map((u) => fetch(u).then((r) => r.json())))
    const j = got.map((r) => r.value).filter((d) => d?.metar).sort((a, b) => b.fetched_at - a.fetched_at)[0]
    if (!j) throw new Error('no METAR')
    if (airport.code !== code || !j.metar?.[code]) return
    metar = j.metar[code]
    $('metar').textContent = metar.rawOb
    $('metar-age').textContent = ago(Date.now() / 1000 - metar.obsTime)
  } catch { /* optional */ }
}
function renderAirportLine() {
  const t = now().toLocaleTimeString([], { timeZone: airport.tz, hour: 'numeric', minute: '2-digit' })
  const rows = [['Local time', t]]
  if (weather) {
    const c = Math.round(weather.temperature_2m), f = Math.round(weather.temperature_2m * 9 / 5 + 32)
    rows.push(['Weather', `${airport.code === 'DFW' ? f + '°F' : c + '°C'} · ${WMO[weather.weather_code] ?? '—'}`], ['Wind', `${String(Math.round(weather.wind_direction_10m)).padStart(3, '0')}° at ${Math.round(weather.wind_speed_10m)} kt`])
  }
  $('ap-line').innerHTML = rows.map(([k, v]) => `<div><span>${k}</span><b>${esc(v)}</b></div>`).join('')
}
function renderRunways(flowEnds) {
  const names = [...new Set(world.runways.map((r) => r.ref).filter(Boolean))]
  $('runways').innerHTML = `<div><span>Runways</span><b>${esc(names.join(', '))}</b></div>` + (flowEnds ? `<div><span>Landing on</span><b>${esc(flowEnds)}</b></div>` : '')
}

// ---------- sun and night ----------
const timeParam = new URLSearchParams(location.search).get('time')
const timeOffset = timeParam && !isNaN(Date.parse(timeParam)) ? Date.parse(timeParam) - Date.now() : 0
const now = () => new Date(Date.now() + timeOffset)
const fogDay = new THREE.Color('#d9e0e3'), fogNight = new THREE.Color('#47525c')
function updateSky() {
  if (!airport) return
  const { elevation, azimuth } = sunPosition(now(), airport.lat, airport.lon)
  nightF = THREE.MathUtils.clamp((3 - elevation) / 9, 0, 1)
  const el = THREE.MathUtils.clamp(elevation, 38, 62) * Math.PI / 180
  const az = (elevation > 0 ? azimuth : 200) * Math.PI / 180
  sun.userData.dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el))
  shadowDir.set(-sun.userData.dir.x, -sun.userData.dir.z).normalize(); shadowLen = 1 / Math.tan(el)
  ambient.intensity = THREE.MathUtils.lerp(1.25, 0.4, nightF)
  ambient.color.set(nightF > 0.5 ? '#9fb2d6' : '#ffffff')
  sun.intensity = THREE.MathUtils.lerp(1.1, 0.25, nightF)
  scene.background.copy(fogDay).lerp(fogNight, nightF)
  fog.material.uniforms.uNight.value = nightF * 0.85
  world?.setNight(THREE.MathUtils.clamp(nightF * 1.3, 0, 1))
  // the aerial photo was taken by day: dim and cool it after sunset
  grade.value.set(THREE.MathUtils.lerp(1.22, 0.75, nightF), THREE.MathUtils.lerp(1.08, 0.95, nightF), THREE.MathUtils.lerp(0.05, -0.16, nightF), THREE.MathUtils.lerp(1, 0.3, nightF))
  document.body.classList.toggle('night', nightF > 0.5)
  renderAirportLine()
}
setInterval(updateSky, 15000)

// ---------- aircraft ----------
function removePlane(p) { p.label?.remove() }
function phaseOf(p) {
  if (p.alt === -1) return 'gnd'
  if (p.alt == null) return 'cru'
  const agl = p.alt - airport.elevFt
  if (agl < 200 && (p.gs ?? 0) < 80) return 'gnd'
  if (agl > 12000) return 'cru'
  const rate = p.rate ?? 0
  if (rate <= -300) return 'arr'
  if (rate >= 300) return 'dep'
  if (agl < 4000 && p.dist < 15 && p.track != null) {
    const toApt = bearing(p.lat, p.lon, airport.lat, airport.lon)
    return Math.abs(((p.track - toApt + 540) % 360) - 180) < 60 ? 'arr' : 'dep'
  }
  return 'cru'
}
let currentList = [], zoomBoost = 1
const L_AIR = 1, L_SEL = 2
const shadowDir = new THREE.Vector2(0.4, 0.6)
let shadowLen = 0.8 // ground distance of a shadow per unit of height
// Heights are squeezed so climbing and descending aircraft read clearly without flying off the screen.
const visAlt = (agl) => 150 * (1 - Math.exp(-agl / 130))
function updatePlanes(dt) {
  if (!feed) return
  // aircraft stay close to true size like a model; zoomed far out they grow a little so they can still be seen
  zoomBoost = THREE.MathUtils.clamp(view.s / 0.45, 1, 1.8)
  outlineWidth.value = Math.min(view.s * 1.6, 0.14)
  const list = feed.snapshot()
  const seen = new Set()
  for (const p of list) {
    if (p.lat == null) continue
    p.dist = distNm(airport.lat, airport.lon, p.lat, p.lon)
    p.phase = phaseOf(p)
    seen.add(p.hex)
    let e = planes.get(p.hex)
    const [x, z] = proj.toXZ(p.lat, p.lon)
    const agl = p.alt == null || p.alt === -1 || p.phase === 'gnd' ? 0 : Math.max(0.6, (p.alt - airport.elevFt) * 0.3048 / UNIT)
    const y = visAlt(agl)
    if (!e) {
      const al = airlineOf(p.flight || p.reg)
      const type = resolveType(p.type, p.cat, p.flight)
      // a stand-in object that carries the transform; the fleets draw the actual model
      const obj = new THREE.Object3D(), inner = new THREE.Object3D()
      obj.add(inner)
      e = { obj, type, disp: { x, y, z, h: p.track ?? 0 }, airline: al, paint: paintOf(al, type.spec.vehicle), turn: 0, pop: 0, nav: 0 }
      sizeProxy(e)
      planes.set(p.hex, e)
    }
    e.data = p; e.dying = 0
    // callsigns and type codes often arrive a few messages after the first position
    const sig = `${p.flight}|${p.reg}|${p.type}|${p.cat}`
    if (e.sig !== sig) {
      if (e.sig !== undefined) {
        e.airline = airlineOf(p.flight || p.reg)
        const type = resolveType(p.type, p.cat, p.flight)
        if (type.key !== e.type.key) { e.type = type; sizeProxy(e) }
        e.paint = paintOf(e.airline, e.type.spec.vehicle)
        if (selected === p.hex) thumbFor = null
      }
      e.sig = sig
    }
    const k = 1 - Math.exp(-dt * 4), D = e.disp
    // a big gap between where the plane is drawn and where it should be means a fresh track or the
    // replay starting over: pop it in at its new place instead of sliding it across the map
    if (Math.hypot(x - D.x, z - D.z) > 15) { D.x = x; D.y = y; D.z = z; if (p.track != null) D.h = p.track; e.pop = 0 }
    D.x += (x - D.x) * k; D.y += (y - D.y) * k; D.z += (z - D.z) * k
    if (p.track != null) {
      const diff = ((p.track - D.h + 540) % 360) - 180
      const nh = (D.h + diff * Math.min(1, k * 1.3) + 360) % 360
      e.turn = e.turn * 0.94 + ((((nh - D.h + 540) % 360) - 180) / Math.max(dt, 1e-3)) * 0.06
      D.h = nh
    }
    e.pop = Math.min(1, e.pop + dt / 0.35)
    placePlane(e, p.hex)
    e.nav = nightF > 0.35 ? ((performance.now() + p.hex.charCodeAt(1) * 97) % 1200 < 140 ? 2 : 1) : 0
  }
  for (const [hex, e] of planes) {
    if (seen.has(hex)) continue
    if (selected === hex) deselect()
    // shrink away rather than blink out
    e.dying = (e.dying || 0) + dt
    if (e.dying > 0.3) { removePlane(e); planes.delete(hex); continue }
    e.pop = Math.max(0, 1 - e.dying / 0.3)
    placePlane(e, hex)
  }
  currentList = list.filter((p) => p.lat != null)
  fleetAir.begin(); fleetSel.begin()
  for (const [hex, e] of planes) {
    e.obj.updateMatrixWorld(true)
    ;(hex === selected ? fleetSel : fleetAir).add(e.type, e.obj.userData.inner.matrixWorld, e.dropM, e.paint, e.nav, e.data.phase === 'gnd' || (e.disp.y < 2.5 && (e.data.rate ?? 0) < 400), e.contactM)
  }
  fleetAir.end(); fleetSel.end()
}
function sizeProxy(e) {
  const t = e.type.spec, inner = e.obj.children[0]
  const sc = t.vehicle ? 1.2 : MODEL_SCALE
  inner.scale.setScalar(sc)
  const span = (t.heli ? t.rotor : t.vehicle ? t.D : t.S) / 10
  e.obj.userData = { inner, length: (t.L / 10) * sc, span: span * sc }
}
function placePlane(e, hex) {
  const D = e.disp, o = e.obj
  const ease = e.pop * e.pop * (3 - 2 * e.pop)
  const sc = zoomBoost * Math.max(0.001, ease)
  o.scale.setScalar(sc)
  o.position.set(D.x, D.y, D.z)
  o.rotation.y = -D.h * Math.PI / 180
  // bank into turns; a little nose-up while climbing, nose-down on approach
  const air = e.data.phase !== 'gnd'
  o.userData.inner.rotation.z = air ? THREE.MathUtils.clamp(-e.turn * 0.12, -0.45, 0.45) : 0
  o.userData.inner.rotation.x = air ? THREE.MathUtils.clamp((e.data.rate ?? 0) / 12000, -0.06, 0.12) : 0
  // shadow on the ground (or the clouds) straight down-sun from the aircraft;
  // true shadow length on the ground, but squeezed for high aircraft so the shadow stays near its plane
  const reach = (0.9 * sc + 14 * (1 - Math.exp(-D.y / 18))) * shadowLen
  const s2 = sc * o.userData.inner.scale.x
  dropP.set(D.x + shadowDir.x * reach, 0.2, D.z + shadowDir.y * reach)
  dropQ.setFromAxisAngle(UP, o.rotation.y)
  dropS.set(s2, 0.002, s2)
  e.dropM = (e.dropM || new THREE.Matrix4()).compose(dropP, dropQ, dropS)
  // soft contact shadow right under aircraft on (or just above) the ground
  if (D.y < 0.8) {
    dropP.set(D.x, 0.21, D.z); dropS.set(s2, 1, s2)
    e.contactM = (e.contactM || new THREE.Matrix4()).compose(dropP, dropQ, dropS)
  } else e.contactM = null
}
// screen position of a world point
const v3 = new THREE.Vector3()
// the ground point that appears at the same place on screen as a point in the air
function groundOf(p) { return [p.x, p.z - p.y * COS_T / SIN_T] }
let thumbFor = null
function toScreen(x, y, z) { v3.set(x, y, z).project(camera); return [(v3.x + 1) / 2 * innerWidth, (1 - v3.y) / 2 * innerHeight] }

// ---------- labels ----------
// Like the original: aircraft in the air are always named; taxiing ones once you zoom in a little,
// parked ones only up close. Labels sit above the aircraft and never overlap each other or other aircraft.
let hovered = null
function screenOf(o) { return toScreen(o.position.x, o.position.y, o.position.z) }
function updateLabels() {
  const cand = []
  for (const [hex, e] of planes) {
    const hideLabel = () => { if (e.label) e.label.style.display = 'none' }
    if (e.dying) { hideLabel(); continue }
    const d = e.data, parked = d.phase === 'gnd' && (d.gs ?? 0) < 3
    const pri = hex === selected ? 0 : hex === hovered ? 1 : d.phase !== 'gnd' ? 2 : !parked && view.s < 0.5 ? 3 : parked && view.s < 0.16 ? 4 : -1
    if (pri < 0) { hideLabel(); continue }
    cand.push([pri, d.dist ?? 99, hex, e])
  }
  cand.sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const boxes = []
  for (const id of ['hud', 'live', 'hud-toggle']) { const el = $(id); if (el && el.offsetParent !== null && getComputedStyle(el).opacity !== '0') { const r = el.getBoundingClientRect(); boxes.push([r.left - 4, r.top - 4, r.right + 4, r.bottom + 4]) } }
  const icons = []
  for (const [hex, e] of planes) {
    if (e.dying) continue
    const [sx, sy] = screenOf(e.obj)
    if (sx < -40 || sx > innerWidth + 40 || sy < -40 || sy > innerHeight + 40) continue
    const r = Math.max(4, (e.obj.userData.span * e.obj.scale.x) / view.s / 2 * 0.75)
    icons.push([sx - r, sy - r * 0.8, sx + r, sy + r * 0.8, hex])
  }
  for (const [pri, , hex, e] of cand) {
    const [sx, sy] = screenOf(e.obj)
    const p = e.data
    const id = p.flight || p.reg || p.hex.toUpperCase()
    const txt = pri <= 1 ? `${id} · ${e.type.name}` : id
    const half = Math.max(3, (e.obj.userData.length * e.obj.scale.x) / view.s / 2) + 2
    const w = txt.length * 6.4 + (pri === 0 ? 12 : 4), h = pri === 0 ? 17 : 13
    const ly = sy - half - h - 2
    const box = [sx - w / 2, ly, sx + w / 2, ly + h]
    let show = sx > -40 && sx < innerWidth + 40 && sy > -20 && sy < innerHeight + 40
    const hit = (q) => box[0] < q[2] && box[2] > q[0] && box[1] < q[3] && box[3] > q[1]
    if (show && pri > 1) show = !boxes.some(hit) && !icons.some((q) => q[4] !== hex && hit(q))
    if (show) {
      boxes.push(box)
      if (!e.label) { e.label = document.createElement('div'); e.label.className = 'tag'; $('labels').appendChild(e.label) }
      if (e.label.textContent !== txt) e.label.textContent = txt
      e.label.classList.toggle('sel', pri === 0)
      e.label.classList.toggle('hov', pri === 1)
      e.label.style.transform = `translate(${Math.round(sx)}px, ${Math.round(ly)}px) translateX(-50%)`
    }
    if (e.label) e.label.style.display = show ? '' : 'none'
  }
}

// ---------- flights list & details ----------
const PHASE = { arr: 'Arriving', dep: 'Departing', gnd: 'On the ground', cru: 'Passing by' }
function statusLine(p) {
  if (p.phase === 'gnd') return (p.gs ?? 0) > 3 ? `Taxiing · ${Math.round(p.gs)} kt` : 'Parked'
  const alt = p.alt != null ? `${Math.round(p.alt).toLocaleString()} ft` : ''
  return `${PHASE[p.phase]}${alt ? ' · ' + alt : ''}`
}
function renderFlights(force) {
  if (hud.dataset.view !== 'flights' && !force) return
  const order = { arr: 0, dep: 1, gnd: 2, cru: 3 }
  const rows = [...currentList].sort((a, b) => order[a.phase] - order[b.phase] || a.dist - b.dist).slice(0, 120)
  const html = rows.map((p) => {
    const info = routeCache.get(p.hex)
    const sub = [planes.get(p.hex)?.type.name || p.type, p.reg, info?.short].filter(Boolean).join(' · ')
    return `<li data-hex="${p.hex}"><b>${esc(p.flight || p.reg || p.hex.toUpperCase())}</b><span class="st">${esc(statusLine(p))}</span>${sub ? `<span class="sub">${esc(sub)}</span>` : ''}</li>`
  }).join('') || '<li class="muted">No aircraft right now.</li>'
  const ul = $('flights')
  if (ul._h !== html) { ul.innerHTML = html; ul._h = html }
}
$('flights').addEventListener('click', (e) => { const li = e.target.closest('li[data-hex]'); if (li) select(li.dataset.hex, true) })

function updateCounts() {
  if (!airport) return
  const c = { arr: 0, dep: 0, gnd: 0, cru: 0 }
  for (const p of currentList) c[p.phase]++
  $('flight-count').textContent = currentList.length ? String(currentList.length) : ''
  $('counts').innerHTML = [['Tracked', currentList.length], ['Arriving', c.arr], ['Departing', c.dep], ['On the ground', c.gnd]].map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('')
  const finals = currentList.filter((p) => p.phase === 'arr' && p.dist < 12 && p.alt - airport.elevFt < 5000 && p.track != null)
  let flow = ''
  if (finals.length && world) {
    let sx = 0, sy = 0
    for (const p of finals) { sx += Math.sin(p.track * Math.PI / 180); sy += Math.cos(p.track * Math.PI / 180) }
    const mean = (Math.atan2(sx, sy) * 180 / Math.PI + 360) % 360
    const ends = new Set()
    for (const r of world.runways) for (const end of (r.ref || '').split('/')) { const h = parseInt(end, 10) * 10; if (h && Math.abs(((h - mean + 540) % 360) - 180) < 25) ends.add(end) }
    flow = [...ends].sort().join(', ')
  }
  renderRunways(flow)
  renderAirportLine()
}

function setFollow(on) { following = on; $('follow').setAttribute('aria-pressed', String(on)) }
$('follow').addEventListener('click', () => setFollow(!following))
function select(hex, fly) {
  selected = hex
  showPage('plane')
  const e = planes.get(hex)
  if (fly && e) { const [gx, gz] = groundOf(e.obj.position); flyTo(gx, gz, Math.min(view.s, 0.25)) }
  else if (e) {
    const [sx, sy] = screenOf(e.obj), r = hud.getBoundingClientRect(), bottom = Math.max(r.bottom, $('live').getBoundingClientRect().bottom)
    if (sx < r.right + 30 && sy < bottom + 30 && innerWidth > 600) flyTo(view.cx - (r.right + 30 + (innerWidth - r.right) / 2 - sx) * view.s * 0.6, view.cz, view.s, 600)
  }
  setFollow(!!fly)
  renderPlane()
  lookupRoute(hex)
}
function deselect() { selected = null; thumbFor = null; setFollow(false); if (hud.dataset.view === 'plane') showPage('airport') }
function renderPlane() {
  const e = planes.get(selected); if (!e) return
  const p = e.data, info = routeCache.get(p.hex) || {}
  const al = airlineOf(p.flight || p.reg), num = /^[A-Z]{3}\d/.test(p.flight || '') && al.name ? p.flight.slice(3) : null
  $('plane-title').textContent = num ? `${al.name} ${num}` : p.flight || p.reg || p.hex.toUpperCase()
  if (thumbFor !== selected) { thumbFor = selected; try { renderThumb($('plane-thumb'), e.type, e.paint, e.data.phase === 'gnd') } catch (err) { console.warn(err) } }
  if (info.from) {
    $('route').hidden = false
    $('r-from').textContent = info.from; $('r-from-name').textContent = info.fromName || ''
    $('r-to').textContent = info.to; $('r-to-name').textContent = info.toName || ''
  } else $('route').hidden = true
  const dl = (rows) => rows.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')
  const a = dl([
    ['Airline', info.airline || e.airline.name || '—'],
    ['Aircraft type', e.type.known ? `${e.type.name} (${e.type.code})` : e.type.name],
    ...(info.model ? [['Model', info.model]] : []),
    ['Tail number', p.reg || '—'],
    ['ICAO hex', p.hex.toUpperCase()],
  ])
  const f = dl([
    ['Status', statusLine(p)],
    ['Altitude', p.alt === -1 ? 'Ground' : p.alt != null ? `${Math.round(p.alt).toLocaleString()} ft` : '—'],
    ['Speed', p.gs != null ? `${Math.round(p.gs)} kt` : '—'],
    ['Vertical rate', p.rate != null && p.alt !== -1 ? `${p.rate > 0 ? '+' : ''}${Math.round(p.rate)} ft/min` : '—'],
    ['Heading', p.track != null ? `${String(Math.round(p.track)).padStart(3, '0')}°` : '—'],
    ['Distance', `${p.dist.toFixed(1)} nm from ${airport.code}`],
    ['Squawk', p.squawk || '—'],
  ])
  if ($('plane-details')._h !== a) { $('plane-details').innerHTML = a; $('plane-details')._h = a }
  if ($('plane-flight')._h !== f) { $('plane-flight').innerHTML = f; $('plane-flight')._h = f }
  const s = feed?.status || {}
  $('fresh').textContent = s.mode === 'live' ? `Updated ${ago((Date.now() - s.updated) / 1000)}` : s.mode === 'replay' ? (s.delay != null ? `About ${Math.round(s.delay / 60)} min behind` : `Recorded ${ago(Date.now() / 1000 - s.capturedAt)}`) : s.mode === 'demo' ? 'Simulated' : ''
  $('source').textContent = s.mode === 'live' ? (s.upstream || s.source) : s.mode === 'replay' ? s.sources.join(' + ') : ''
}
async function lookupRoute(hex) {
  if (routeCache.has(hex)) return
  const e = planes.get(hex); if (!e) return
  const cs = e.data.flight, info = {}
  routeCache.set(hex, info)
  const jobs = []
  if (cs && /^[A-Z]{3}\d/.test(cs)) jobs.push(fetch(`https://api.adsbdb.com/v0/callsign/${encodeURIComponent(cs)}`).then((r) => (r.ok ? r.json() : null)).then((j) => {
    const fr = j?.response?.flightroute; if (!fr) return
    if (fr.airline?.name) info.airline = fr.airline.name
    if (fr.origin && fr.destination) {
      info.from = fr.origin.iata_code || fr.origin.icao_code; info.fromName = fr.origin.municipality || fr.origin.name
      info.to = fr.destination.iata_code || fr.destination.icao_code; info.toName = fr.destination.municipality || fr.destination.name
      info.short = `${info.from} → ${info.to}`
    }
  }).catch(() => {}))
  jobs.push(fetch(`https://api.adsbdb.com/v0/aircraft/${hex}`).then((r) => (r.ok ? r.json() : null)).then((j) => {
    const a = j?.response?.aircraft; if (a) info.model = [a.manufacturer, a.type].filter(Boolean).join(' ')
  }).catch(() => {}))
  await Promise.all(jobs)
  if (selected === hex) renderPlane()
}

// picking
function pick(e) {
  let best = null, bestD = Infinity
  // generous: nearest plane within 14 px of the pointer (22 px on touch screens)
  for (const [hex, p] of planes) {
    if (p.dying) continue
    v3.copy(p.obj.position).project(camera)
    const d = Math.hypot((v3.x + 1) / 2 * innerWidth - e.clientX, (1 - v3.y) / 2 * innerHeight - e.clientY)
    const r = Math.max(touch ? 22 : 14, (p.obj.userData.length * p.obj.scale.x) / view.s / 2)
    if (d < r && d < bestD) { best = hex; bestD = d }
  }
  return best
}
function click(e) { const hex = pick(e); if (hex) select(hex, false); else if (selected) deselect() }
let hoverT = 0
function hover(e) { if (performance.now() - hoverT < 50) return; hoverT = performance.now(); hovered = pick(e); canvas.classList.toggle('clickable', !!hovered) }
canvas.addEventListener('pointerleave', () => { hovered = null })

// ---------- loop ----------
const clock = new THREE.Clock()
let slowT = 0
function frame() {
  requestAnimationFrame(frame)
  const dt = Math.min(clock.getDelta(), 0.1)
  if (flyAnim) {
    const f = Math.min(1, (performance.now() - flyAnim.t0) / flyAnim.ms), s = f * f * (3 - 2 * f)
    view.cx = THREE.MathUtils.lerp(flyAnim.from.cx, flyAnim.to.cx, s)
    view.cz = THREE.MathUtils.lerp(flyAnim.from.cz, flyAnim.to.cz, s)
    view.s = Math.exp(THREE.MathUtils.lerp(Math.log(flyAnim.from.s), Math.log(flyAnim.to.s), s))
    if (f >= 1) flyAnim = null
  } else if (!pointers.size && (Math.abs(vel.x) + Math.abs(vel.z)) > 1e-3) {
    view.cx += vel.x * dt * 1000 / 16; view.cz += vel.z * dt * 1000 / 16
    vel.x *= 0.9; vel.z *= 0.9; clampView()
  }
  updatePlanes(dt)
  if (following && selected && planes.get(selected) && !flyAnim) {
    const [gx, gz] = groundOf(planes.get(selected).obj.position)
    view.cx += (gx - view.cx) * Math.min(1, dt * 4); view.cz += (gz - view.cz) * Math.min(1, dt * 4)
  }
  applyCamera()
  // shadow box follows the view
  if (sun.userData.dir) {
    const sc = sun.shadow.camera, span = Math.min(1800, Math.max(innerWidth, innerHeight) * view.s * 0.6 / SIN_T)
    sc.left = -span; sc.right = span; sc.top = span; sc.bottom = -span; sc.updateProjectionMatrix()
    sun.target.position.set(view.cx, 0, view.cz)
    sun.position.set(view.cx, 0, view.cz).addScaledVector(sun.userData.dir, 3000)
  }
  const u = fog.material.uniforms
  u.uT.value += dt
  if (revealT0) u.uReveal.value = Math.min(1, (performance.now() - revealT0) / 2600)
  if (imagery && !imagery.ok && imagery.failures > 12) {
    // the imagery service can't be reached: fall back to the drawn map
    console.warn('Imagery unavailable, using the drawn map')
    imagery.dispose(); imagery = null; useImagery = false
    scene.remove(world.root); world.dispose(); world = buildWorld(osmData, airport, {}); scene.add(world.root)
    $('credit').hidden = true
  }
  if (imagery) {
    const hw = innerWidth * view.s / 2 + 20, hh = innerHeight * view.s / 2 / SIN_T + 20
    imagery.update(view.cx - hw, view.cx + hw, view.cz - hh, view.cz + hh, view.s / Math.min(devicePixelRatio, 2))
    roofT += dt
    const key = `${view.cx.toFixed(0)},${view.cz.toFixed(0)},${view.s.toFixed(3)},${imagery.version}`
    if (roofT > 0.35 && key !== roofKey) {
      roofT = 0; roofKey = key
      const r = Math.max(hw, hh) * 1.15
      imagery.renderRoof(renderer, view.cx - r, view.cx + r, view.cz - r - 8, view.cz + r - 8, touch ? 1024 : 2048)
    }
  }
  updateLabels()
  slowT += dt
  if (slowT > 1) { slowT = 0; updateCounts(); renderFlights(); if (selected) renderPlane() }
  render()
}
// Three passes so clouds never hide an aircraft: the map and clouds, then every aircraft (with its
// drop shadow) on top of the clouds, then the selected one on top of everything.
function render() {
  const bg = scene.background
  if (postRT) renderer.setRenderTarget(postRT)
  renderer.autoClear = true; renderer.shadowMap.autoUpdate = true
  camera.layers.set(0)
  renderer.render(scene, camera)
  renderer.autoClear = false; renderer.shadowMap.autoUpdate = false; scene.background = null
  for (const layer of [L_AIR, L_SEL]) {
    renderer.clearDepth()
    camera.layers.set(layer)
    renderer.render(scene, camera)
  }
  scene.background = bg; camera.layers.set(0); camera.layers.enable(L_AIR); camera.layers.enable(L_SEL)
  if (postRT) { renderer.setRenderTarget(null); renderer.autoClear = true; renderer.render(postScene, postCam) }
}
applyCamera()
loadAirport(codeFromHash())
frame()
window.__tiny = { planes, get feed() { return feed }, view, scene, fleetAir, get world() { return world }, get imagery() { return imagery }, toScreen, groundOf, renderer }
function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])) }
