import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { HorizontalTiltShiftShader } from 'three/addons/shaders/HorizontalTiltShiftShader.js'
import { VerticalTiltShiftShader } from 'three/addons/shaders/VerticalTiltShiftShader.js'
import { AIRPORTS, ORDER } from './airports.js'
import { makeProjector, distNm, bearing, UNIT } from './geo.js'
import { sunPosition } from './sun.js'
import { buildWorld } from './world.js'
import { makePlane, makeBlob, airlineOf, classify } from './planes.js'
import { Feed } from './data.js'

const $ = (id) => document.getElementById(id)
const isMobile = matchMedia('(max-width: 720px)').matches || navigator.maxTouchPoints > 1

// ---------- renderer, scene, camera ----------
let renderer
try {
  renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: true })
} catch (e) {
  $('loading-text').textContent = 'WebGL is not available in this browser.'
  throw e
}
renderer.setPixelRatio(Math.min(devicePixelRatio, isMobile ? 1.5 : 2))
renderer.setSize(innerWidth, innerHeight)
renderer.shadowMap.enabled = true
renderer.shadowMap.type = THREE.PCFSoftShadowMap
renderer.toneMapping = THREE.ACESFilmicToneMapping
renderer.toneMappingExposure = 1.05
$('stage').appendChild(renderer.domElement)

const scene = new THREE.Scene()
scene.background = new THREE.Color('#bcd3dc')
scene.fog = new THREE.Fog('#bcd3dc', 1600, 7000)
const camera = new THREE.PerspectiveCamera(32, innerWidth / innerHeight, 2, 20000)
const controls = new OrbitControls(camera, renderer.domElement)
controls.enableDamping = true
controls.dampingFactor = 0.08
controls.maxPolarAngle = 1.32
controls.minDistance = 25
controls.maxDistance = 4200
controls.screenSpacePanning = false
controls.zoomSpeed = 1.1

const hemi = new THREE.HemisphereLight('#eaf4ff', '#7d7358', 1.1)
scene.add(hemi)
const sun = new THREE.DirectionalLight('#fff4e0', 2.4)
sun.castShadow = true
sun.shadow.mapSize.set(isMobile ? 1024 : 2048, isMobile ? 1024 : 2048)
sun.shadow.bias = -0.0004
sun.shadow.normalBias = 0.6
const sc = sun.shadow.camera
sc.left = -450; sc.right = 450; sc.top = 450; sc.bottom = -450; sc.near = 10; sc.far = 4000
scene.add(sun, sun.target)

// ---------- post-processing: colour grade + tilt-shift ----------
const composer = new EffectComposer(renderer)
composer.setPixelRatio(renderer.getPixelRatio())
composer.addPass(new RenderPass(scene, camera))
const grade = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, sat: { value: 1.2 }, vig: { value: 0.22 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float sat; uniform float vig; varying vec2 vUv;
    void main(){ vec4 c = texture2D(tDiffuse, vUv); float l = dot(c.rgb, vec3(0.2126,0.7152,0.0722));
      c.rgb = mix(vec3(l), c.rgb, sat); float d = distance(vUv, vec2(0.5)); c.rgb *= 1.0 - vig * smoothstep(0.35, 0.85, d); gl_FragColor = c; }`,
})
composer.addPass(grade)
const hTilt = new ShaderPass(HorizontalTiltShiftShader)
const vTilt = new ShaderPass(VerticalTiltShiftShader)
composer.addPass(hTilt)
composer.addPass(vTilt)
composer.addPass(new OutputPass())
function sizeTilt() {
  const amt = isMobile ? 2.2 : 3.2
  hTilt.uniforms.h.value = amt / innerWidth
  vTilt.uniforms.v.value = amt / innerHeight
  hTilt.uniforms.r.value = vTilt.uniforms.r.value = 0.5
}
sizeTilt()

// On wide screens the side panel covers the left, so centre the view in the space beside it.
function frameView() {
  camera.aspect = innerWidth / innerHeight
  const shift = innerWidth > 720 && !$('panel').classList.contains('collapsed') ? 360 : 0
  if (shift) camera.setViewOffset(innerWidth, innerHeight, -shift / 2, 0, innerWidth, innerHeight)
  else camera.clearViewOffset()
  camera.updateProjectionMatrix()
}
addEventListener('resize', () => {
  frameView()
  renderer.setSize(innerWidth, innerHeight)
  composer.setSize(innerWidth, innerHeight)
  sizeTilt()
})

// ---------- state ----------
let airport, proj, world, feed
const planes = new Map() // hex -> {obj, blob, label, disp:{x,y,z,h}, data}
let selected = null, following = false, showLabels = true
const planeLayer = new THREE.Group()
scene.add(planeLayer)
const routeCache = new Map()
let nightF = 0

// ---------- airport picker ----------
const picker = $('airport-picker')
for (const code of ORDER) {
  const a = AIRPORTS[code]
  const b = document.createElement('button')
  b.role = 'tab'
  b.dataset.code = code
  b.innerHTML = `<b>${code}</b><span>${a.city.split(' · ')[0]}</span>`
  b.addEventListener('click', () => { location.hash = code })
  picker.appendChild(b)
}
addEventListener('hashchange', () => loadAirport(codeFromHash()))
function codeFromHash() { const c = location.hash.slice(1).toUpperCase(); return AIRPORTS[c] ? c : 'HYD' }

async function loadAirport(code) {
  if (airport?.code === code) return
  airport = AIRPORTS[code]
  proj = makeProjector(airport)
  for (const b of picker.children) b.setAttribute('aria-selected', String(b.dataset.code === code))
  $('loading').classList.remove('done')
  $('loading-text').textContent = `Building ${airport.name}…`
  deselect()
  feed?.stop()
  for (const p of planes.values()) removePlane(p)
  planes.clear()
  if (world) { scene.remove(world.root); world.dispose(); world = null }
  $('ap-name').textContent = `${airport.name} (${airport.code} / ${airport.icao})`
  $('ap-city').textContent = airport.city
  $('ap-wx').textContent = ''
  $('ap-metar').hidden = true
  scene.background.set(airport.sky)
  document.querySelector('meta[name=theme-color]').content = airport.sky

  try {
    const osm = await (await fetch(`data/${code}.osm.json`)).json()
    if (airport.code !== code) return
    world = buildWorld(osm, airport)
    scene.add(world.root)
  } catch (e) {
    console.error(e)
    $('loading-text').textContent = 'Could not load the airport map.'
    return
  }
  resetView(true)
  updateSky(true)
  setTimeout(() => $('loading').classList.add('done'), 150)

  feed = new Feed(airport, renderStatus)
  renderStatus({ mode: 'loading' })
  feed.start()
  loadWeather(code)
  loadMetar(code)
}

function resetView(snap) {
  let minX = -150, maxX = 150, minZ = -150, maxZ = 150
  const rw = world?.runways || []
  if (rw.length) { minX = minZ = Infinity; maxX = maxZ = -Infinity }
  for (const r of rw) for (const [x, z] of [r.a, r.b]) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z) }
  const ext = Math.max(maxX - minX, maxZ - minZ) / 2 + 60
  const d = Math.min(3200, ext * (innerWidth < innerHeight ? 3.6 : 2.6))
  const target = new THREE.Vector3((minX + maxX) / 2, 0, (minZ + maxZ) / 2)
  const pos = target.clone().add(new THREE.Vector3(-0.35 * d, 0.72 * d, 0.62 * d))
  following = false
  $('d-follow')?.setAttribute('aria-pressed', 'false')
  if (snap) { controls.target.copy(target); camera.position.copy(pos) } else { flyTo(target, pos) }
  controls.update()
}
let fly = null
function flyTo(target, pos) { fly = { t0: performance.now(), from: [controls.target.clone(), camera.position.clone()], to: [target, pos] } }

// ---------- status ----------
function ago(sec) {
  if (sec < 90) return `${Math.round(sec)} s ago`
  if (sec < 5400) return `${Math.round(sec / 60)} min ago`
  return `${(sec / 3600).toFixed(1)} h ago`
}
function renderStatus(s) {
  const el = $('status')
  el.className = 'status ' + s.mode
  let html = ''
  if (s.mode === 'loading') html = 'Looking for aircraft…'
  else if (s.mode === 'live') html = `<b>Live</b> · ${s.source} · updating every few seconds${s.error ? ' · last poll failed, retrying' : ''}`
  else if (s.mode === 'replay') {
    const age = Date.now() / 1000 - s.capturedAt
    const t = new Date(s.capturedAt * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', timeZone: airport.tz })
    html = `<b>Recent capture</b>, replaying ${Math.round(s.span / 10) * 10 || 0} s of real traffic recorded ${ago(age)} (${t} local) from ${s.sources.join(' + ')}. Browsers can't read the ADS-B APIs directly, so a scheduled job records them.${age > 3 * 3600 ? ' <b>This capture is stale.</b>' : ''}`
  } else if (s.mode === 'demo') html = '<b>SIMULATED demo traffic</b>, not real flights.'
  else html = `<b>Live data unavailable.</b> ${s.reason || ''}<br><button class="chip" id="demo-btn">Show simulated demo traffic</button>`
  el.innerHTML = `<span class="dot"></span><span>${html}</span>`
  $('demo-btn')?.addEventListener('click', () => feed.startDemo())
}
setInterval(() => { if (feed?.status?.mode === 'replay') renderStatus(feed.status) }, 30000)

// ---------- weather ----------
const WMO = { 0: 'Clear', 1: 'Mostly clear', 2: 'Partly cloudy', 3: 'Overcast', 45: 'Fog', 48: 'Rime fog', 51: 'Light drizzle', 53: 'Drizzle', 55: 'Heavy drizzle', 61: 'Light rain', 63: 'Rain', 65: 'Heavy rain', 66: 'Freezing rain', 67: 'Freezing rain', 71: 'Light snow', 73: 'Snow', 75: 'Heavy snow', 77: 'Snow grains', 80: 'Showers', 81: 'Showers', 82: 'Heavy showers', 85: 'Snow showers', 86: 'Snow showers', 95: 'Thunderstorm', 96: 'Thunderstorm, hail', 99: 'Thunderstorm, hail' }
let weather = null
async function loadWeather(code) {
  const a = AIRPORTS[code]
  try {
    const u = `https://api.open-meteo.com/v1/forecast?latitude=${a.lat}&longitude=${a.lon}&current=temperature_2m,weather_code,cloud_cover,wind_speed_10m,wind_direction_10m,wind_gusts_10m,visibility,precipitation&wind_speed_unit=kn&timezone=auto`
    const j = await (await fetch(u)).json()
    if (airport.code !== code) return
    weather = j.current
    const c = weather
    const f = Math.round(c.temperature_2m * 9 / 5 + 32)
    const temp = code === 'DFW' ? `${f}°F / ${Math.round(c.temperature_2m)}°C` : `${Math.round(c.temperature_2m)}°C`
    $('ap-wx').textContent = `${temp} · ${WMO[c.weather_code] ?? '—'} · wind ${String(Math.round(c.wind_direction_10m)).padStart(3, '0')}° ${Math.round(c.wind_speed_10m)} kt`
    setWeatherScene(c)
  } catch { $('ap-wx').textContent = 'Weather unavailable' }
}
setInterval(() => airport && loadWeather(airport.code), 10 * 60 * 1000)

async function loadMetar(code) {
  try {
    const j = await (await fetch(`data/live/metar.json?v=${Math.floor(Date.now() / 60000)}`)).json()
    const m = j.metar?.[code]
    if (!m || airport.code !== code) return
    $('ap-metar').textContent = m.rawOb
    $('ap-metar').title = `METAR observed ${ago(Date.now() / 1000 - m.obsTime)}`
    $('ap-metar').hidden = false
  } catch { /* optional */ }
}

// clouds and rain driven by the current weather
const cloudLayer = new THREE.Group(); scene.add(cloudLayer)
let rain = null
const cloudMat = () => new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, flatShading: true, transparent: true, opacity: 0.9, depthWrite: false })
function setWeatherScene(c) {
  for (const c of cloudLayer.children) c.userData.mat.dispose()
  cloudLayer.clear()
  const n = Math.round((c.cloud_cover / 100) * 14)
  const geo = new THREE.IcosahedronGeometry(1, 1)
  for (let i = 0; i < n; i++) {
    const g = new THREE.Group()
    g.userData.mat = cloudMat()
    const puffs = 4 + Math.floor(Math.random() * 4)
    for (let k = 0; k < puffs; k++) {
      const m = new THREE.Mesh(geo, g.userData.mat)
      const s = 14 + Math.random() * 18
      m.scale.set(s * 1.3, s * 0.7, s)
      m.position.set((k - puffs / 2) * 16 + Math.random() * 8, Math.random() * 6, Math.random() * 18 - 9)
      m.castShadow = true
      g.add(m)
    }
    g.position.set(Math.random() * 1800 - 900, 170 + Math.random() * 60, Math.random() * 1800 - 900)
    cloudLayer.add(g)
  }
  const dir = ((c.wind_direction_10m + 180) * Math.PI) / 180
  const sp = Math.max(0.5, c.wind_speed_10m) * 0.514 / UNIT * 6
  cloudLayer.userData.v = new THREE.Vector3(Math.sin(dir) * sp, 0, -Math.cos(dir) * sp)
  // rain or snow
  if (rain) { scene.remove(rain); rain.geometry.dispose(); rain = null }
  const wet = c.precipitation > 0 || [51, 53, 55, 61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 99].includes(c.weather_code)
  const snow = [71, 73, 75, 77, 85, 86].includes(c.weather_code)
  if (wet || snow) {
    const N = isMobile ? 1500 : 3500
    const pos = new Float32Array(N * 6)
    for (let i = 0; i < N; i++) {
      const x = Math.random() * 900 - 450, y = Math.random() * 260, z = Math.random() * 900 - 450
      pos.set([x, y, z, x, y - (snow ? 0.6 : 5), z], i * 6)
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    rain = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: snow ? '#ffffff' : '#a9c4dc', transparent: true, opacity: 0.55 }))
    rain.userData.speed = snow ? 12 : 140
    scene.add(rain)
  }
  const vis = typeof c.visibility === 'number' ? c.visibility : 20000
  scene.fog.far = Math.max(2200, Math.min(7500, vis / UNIT * 1.6))
  scene.fog.near = scene.fog.far * 0.3
}

// ---------- sky, sun, night ----------
// ?time=2026-06-01T12:00Z previews the lighting at another moment (aircraft stay real)
const timeParam = new URLSearchParams(location.search).get('time')
const timeOffset = timeParam && !isNaN(Date.parse(timeParam)) ? Date.parse(timeParam) - Date.now() : 0
const now = () => new Date(Date.now() + timeOffset)
const dayCol = new THREE.Color(), nightCol = new THREE.Color('#2a3a52'), duskCol = new THREE.Color('#e9b38c'), tmpCol = new THREE.Color()
function updateSky() {
  if (!airport) return
  const { elevation, azimuth } = sunPosition(now(), airport.lat, airport.lon)
  nightF = THREE.MathUtils.clamp((4 - elevation) / 10, 0, 1)
  const dusk = THREE.MathUtils.clamp(1 - Math.abs(elevation - 2) / 10, 0, 1)
  dayCol.set(airport.sky)
  tmpCol.copy(dayCol).lerp(duskCol, dusk * 0.45).lerp(nightCol, nightF)
  scene.background.copy(tmpCol)
  scene.fog.color.copy(tmpCol)
  const el = Math.max(elevation, 18) * Math.PI / 180 // keep shadows readable; moonlight at night
  const az = (elevation > 0 ? azimuth : (azimuth + 180) % 360) * Math.PI / 180
  sun.userData.dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el))
  sun.intensity = THREE.MathUtils.lerp(2.5, 0.9, nightF)
  sun.color.set(nightF > 0.6 ? '#9fb4ff' : '#fff1dc').lerp(duskCol, dusk * 0.5)
  hemi.intensity = THREE.MathUtils.lerp(1.15, 0.6, nightF)
  hemi.color.set(nightF > 0.5 ? '#9fb3d9' : '#eaf4ff')
  renderer.toneMappingExposure = THREE.MathUtils.lerp(1.05, 0.9, nightF)
  world?.setNight(THREE.MathUtils.clamp(nightF * 1.2, 0, 1))
  document.body.classList.toggle('night', nightF > 0.5)
  $('ap-time').textContent = now().toLocaleString([], { timeZone: airport.tz, weekday: 'short', hour: '2-digit', minute: '2-digit' }) + ' local'
}
setInterval(updateSky, 15000)

// ---------- aircraft ----------
function removePlane(p) {
  planeLayer.remove(p.obj, p.blob)
  p.blob.material.dispose()
  p.obj.userData.hit.geometry.dispose()
  p.label?.remove()
}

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

function yFor(p) {
  if (p.alt === -1 || p.alt == null) return 0
  const agl = (p.alt - airport.elevFt) * 0.3048 / UNIT
  return Math.max(p.phase === 'gnd' ? 0 : 0.8, agl)
}

let current = []
let zoomScale = 1
function updatePlanes(dt) {
  if (!feed) return
  // grow the models a little as the camera pulls back so they stay readable
  zoomScale = THREE.MathUtils.clamp(camera.position.distanceTo(controls.target) / 650, 1, 2.4)
  const list = feed.snapshot()
  const seen = new Set()
  for (const p of list) {
    if (p.lat == null) continue
    p.dist = distNm(airport.lat, airport.lon, p.lat, p.lon)
    p.phase = phaseOf(p)
    seen.add(p.hex)
    let e = planes.get(p.hex)
    const kind = classify(p.type, p.cat)
    const [x, z] = proj.toXZ(p.lat, p.lon)
    const y = yFor(p)
    const show = p.alt == null || p.alt - airport.elevFt < 22000
    if (!e) {
      const al = airlineOf(p.flight)
      const obj = makePlane(kind, al)
      const blob = makeBlob()
      planeLayer.add(obj, blob)
      e = { obj, blob, disp: { x, y, z, h: p.track ?? 0 }, airline: al, turn: 0 }
      planes.set(p.hex, e)
    }
    e.data = p
    const k = 1 - Math.exp(-dt * 4)
    const D = e.disp
    const jump = Math.hypot(x - D.x, z - D.z) > 80
    D.x = jump ? x : D.x + (x - D.x) * k
    D.y = jump ? y : D.y + (y - D.y) * k
    D.z = jump ? z : D.z + (z - D.z) * k
    if (p.track != null) {
      const diff = ((p.track - D.h + 540) % 360) - 180
      const nh = (D.h + diff * Math.min(1, k * 1.2) + 360) % 360
      e.turn = e.turn * 0.95 + ((((nh - D.h + 540) % 360) - 180) / Math.max(dt, 1e-3)) * 0.05
      D.h = nh
    }
    const o = e.obj
    o.visible = show
    o.scale.setScalar(zoomScale)
    o.position.set(D.x, D.y, D.z)
    o.rotation.y = -D.h * Math.PI / 180
    const air = p.phase !== 'gnd' && D.y > 0.5
    const pitch = air && p.gs ? Math.atan2((p.rate ?? 0) / 196.85, p.gs * 0.5144) : 0
    o.userData.inner.rotation.x = THREE.MathUtils.clamp(pitch * 1.6, -0.25, 0.3)
    o.userData.inner.rotation.z = air ? THREE.MathUtils.clamp(-e.turn * 0.12, -0.45, 0.45) : 0
    const nav = o.userData.nav
    nav.visible = nightF > 0.35
    if (nav.visible && nav.userData.beacon) nav.userData.beacon.visible = (performance.now() + p.hex.charCodeAt(0) * 97) % 1200 < 140
    const b = e.blob
    b.visible = show && D.y < 400
    b.position.set(D.x, 0.45, D.z)
    const L = o.userData.length
    b.scale.set(L * zoomScale * 1.1 * (1 + D.y / 120), L * zoomScale * 1.2 * (1 + D.y / 120), 1)
    b.rotation.z = -D.h * Math.PI / 180
    b.material.opacity = THREE.MathUtils.clamp(1 - D.y / 250, 0.08, 1)
  }
  for (const [hex, e] of planes) if (!seen.has(hex)) { removePlane(e); planes.delete(hex); if (selected === hex) deselect() }
  current = list
}

// ---------- labels ----------
const v3 = new THREE.Vector3()
function updateLabels() {
  const items = []
  for (const [hex, e] of planes) {
    if (!e.obj.visible) { if (e.label) e.label.style.display = 'none'; continue }
    const isSel = hex === selected
    if (!showLabels && !isSel) { if (e.label) e.label.style.display = 'none'; continue }
    v3.copy(e.obj.position); v3.y += e.obj.userData.length * 0.35 + 2
    const d = camera.position.distanceTo(v3)
    v3.project(camera)
    const on = v3.z < 1 && Math.abs(v3.x) < 1.05 && Math.abs(v3.y) < 1.05
    if (!isSel && e.data.phase === 'gnd' && d > 900) { if (e.label) e.label.style.display = 'none'; continue }
    items.push({ hex, e, isSel, d, on, sx: (v3.x + 1) / 2 * innerWidth, sy: (1 - v3.y) / 2 * innerHeight })
  }
  items.sort((a, b) => (b.isSel - a.isSel) || a.d - b.d)
  let shown = 0
  for (const it of items) {
    const want = it.on && (it.isSel || shown < (isMobile ? 18 : 40))
    if (!want) { if (it.e.label) it.e.label.style.display = 'none'; continue }
    shown++
    if (!it.e.label) { it.e.label = document.createElement('div'); it.e.label.className = 'tag'; $('labels').appendChild(it.e.label) }
    const p = it.e.data
    const txt = `${p.flight || p.reg || p.hex}<i>${p.phase === 'gnd' ? 'GND' : p.alt != null ? Math.round(p.alt / 100) * 100 + ' ft' : ''}</i>`
    if (it.e.label._t !== txt) { it.e.label.innerHTML = txt; it.e.label._t = txt }
    it.e.label.classList.toggle('sel', it.isSel)
    it.e.label.style.display = ''
    it.e.label.style.transform = `translate(${it.sx}px, ${it.sy}px) translate(-50%, -100%)`
    it.e.label.style.left = '0'; it.e.label.style.top = '0'
  }
}

// ---------- side panel ----------
const PH = { arr: 'arriving', dep: 'departing', gnd: 'ground', cru: 'en route' }
function updatePanel() {
  if (!airport) return
  const list = current.filter((p) => p.lat != null)
  const cnt = { arr: 0, dep: 0, gnd: 0, cru: 0 }
  for (const p of list) cnt[p.phase]++
  $('c-total').textContent = list.length
  $('c-arr').textContent = cnt.arr
  $('c-dep').textContent = cnt.dep
  $('c-gnd').textContent = cnt.gnd
  // which way are arrivals landing? (from the real tracks, not a guess from the wind)
  const finals = list.filter((p) => p.phase === 'arr' && p.dist < 12 && p.alt - airport.elevFt < 5000 && p.track != null)
  if (finals.length && world?.runways.length) {
    let sx = 0, sy = 0
    for (const p of finals) { sx += Math.sin(p.track * Math.PI / 180); sy += Math.cos(p.track * Math.PI / 180) }
    const mean = (Math.atan2(sx, sy) * 180 / Math.PI + 360) % 360
    const ends = new Set()
    for (const r of world.runways) for (const end of (r.ref || '').split('/')) {
      const h = parseInt(end, 10) * 10
      if (h && Math.abs(((h - mean + 540) % 360) - 180) < 25) ends.add(end)
    }
    $('flow').textContent = `Arrivals on final are heading ${String(Math.round(mean)).padStart(3, '0')}°${ends.size ? `, lining up for runway ${[...ends].sort().join(' / ')}` : ''}.`
  } else $('flow').textContent = ''
  const q = $('search').value.trim().toUpperCase()
  const rows = list
    .filter((p) => !q || [p.flight, p.reg, p.type, p.hex].some((s) => (s || '').toUpperCase().includes(q)))
    .sort((a, b) => (a.phase === 'cru') - (b.phase === 'cru') || a.dist - b.dist)
    .slice(0, 80)
  const ul = $('flights')
  const html = rows.map((p) => {
    const al = planes.get(p.hex)?.airline || airlineOf(p.flight)
    const alt = p.phase === 'gnd' ? `${Math.round(p.gs ?? 0)} kt` : `${p.alt != null ? Math.round(p.alt).toLocaleString() + ' ft' : '—'}`
    return `<li data-hex="${p.hex}" class="${p.hex === selected ? 'sel' : ''}"><span class="sw" style="background:${al.tail}"></span><span class="cs">${esc(p.flight || p.reg || p.hex)}<span class="ty">${esc(p.type || '')}</span></span><span class="al">${alt}</span><span class="ph ${p.phase}">${PH[p.phase]}</span></li>`
  }).join('')
  if (ul._h !== html) { ul.innerHTML = html || '<li class="muted">No aircraft right now.</li>'; ul._h = html }
  if (selected) renderDetail()
}
$('flights').addEventListener('click', (ev) => { const li = ev.target.closest('li[data-hex]'); if (li) select(li.dataset.hex, true) })
$('search').addEventListener('input', () => { $('flights')._h = ''; updatePanel() })
function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])) }

// ---------- selection & detail ----------
function select(hex, fly) {
  selected = hex
  $('detail').hidden = false
  const e = planes.get(hex)
  if (fly && e) {
    const t = e.obj.position.clone()
    const off = camera.position.clone().sub(controls.target).setLength(Math.max(120, Math.min(420, camera.position.distanceTo(controls.target) * 0.5)))
    flyTo(t, t.clone().add(off))
  }
  renderDetail(true)
  lookupRoute(hex)
}
function deselect() { selected = null; following = false; $('detail').hidden = true; $('d-follow').setAttribute('aria-pressed', 'false') }
$('d-close').addEventListener('click', deselect)
$('d-follow').addEventListener('click', () => {
  following = !following
  $('d-follow').setAttribute('aria-pressed', String(following))
})

function renderDetail() {
  const e = planes.get(selected)
  if (!e) return
  const p = e.data
  $('d-callsign').textContent = p.flight || p.reg || p.hex.toUpperCase()
  const info = routeCache.get(p.hex)
  $('d-airline').textContent = info?.airline || e.airline.name || (p.flight ? '' : 'No callsign broadcast')
  $('d-route').textContent = info?.route || ''
  const rows = [
    ['Phase', PH[p.phase]],
    ['Type', [p.type, info?.model].filter(Boolean).join(' · ') || '—'],
    ['Registration', p.reg || '—'],
    ['Altitude', p.alt === -1 ? 'On the ground' : p.alt != null ? `${Math.round(p.alt).toLocaleString()} ft` : '—'],
    ['Ground speed', p.gs != null ? `${Math.round(p.gs)} kt` : '—'],
    ['Vertical rate', p.rate != null && p.alt !== -1 ? `${p.rate > 0 ? '+' : ''}${Math.round(p.rate)} ft/min` : '—'],
    ['Track', p.track != null ? `${String(Math.round(p.track)).padStart(3, '0')}°` : '—'],
    ['From airport', `${p.dist.toFixed(1)} nm`],
    ['Squawk', p.squawk || '—'],
    ['ICAO hex', p.hex.toUpperCase()],
  ]
  const html = rows.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')
  if ($('d-grid')._h !== html) { $('d-grid').innerHTML = html; $('d-grid')._h = html }
}

async function lookupRoute(hex) {
  if (routeCache.has(hex)) return
  const e = planes.get(hex)
  if (!e) return
  const cs = e.data.flight
  const info = {}
  routeCache.set(hex, info)
  const tasks = []
  if (cs && /^[A-Z]{3}\d/.test(cs)) {
    tasks.push(fetch(`https://api.adsbdb.com/v0/callsign/${encodeURIComponent(cs)}`).then((r) => r.ok ? r.json() : null).then((j) => {
      const fr = j?.response?.flightroute
      if (!fr) return
      if (fr.airline?.name) info.airline = fr.airline.name
      const o = fr.origin, d = fr.destination
      if (o && d) info.route = `${o.iata_code || o.icao_code} ${o.municipality ? '(' + o.municipality + ')' : ''} → ${d.iata_code || d.icao_code} ${d.municipality ? '(' + d.municipality + ')' : ''}  ·  usual route for this callsign`
    }).catch(() => {}))
  }
  tasks.push(fetch(`https://api.adsbdb.com/v0/aircraft/${hex}`).then((r) => r.ok ? r.json() : null).then((j) => {
    const a = j?.response?.aircraft
    if (a) info.model = [a.manufacturer, a.type].filter(Boolean).join(' ')
  }).catch(() => {}))
  await Promise.all(tasks)
  if (selected === hex) renderDetail()
}

// clicks / taps on aircraft
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2()
let down = null
renderer.domElement.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY] })
renderer.domElement.addEventListener('pointerup', (e) => {
  if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return
  ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1)
  ray.setFromCamera(ndc, camera)
  const hits = []
  for (const [hex, p] of planes) if (p.obj.visible) hits.push([hex, p.obj.userData.hit])
  const res = ray.intersectObjects(hits.map((h) => h[1]), false)
  if (res.length) { const h = hits.find((x) => x[1] === res[0].object); select(h[0], false) } else if (!following) deselect()
})
controls.addEventListener('start', () => { fly = null })

// ---------- toolbar ----------
function toggle(btn, fn) { btn.addEventListener('click', () => { const v = btn.getAttribute('aria-pressed') !== 'true'; btn.setAttribute('aria-pressed', String(v)); fn(v) }) }
toggle($('t-labels'), (v) => { showLabels = v })
toggle($('t-tilt'), (v) => { hTilt.enabled = vTilt.enabled = v })
$('t-reset').addEventListener('click', () => resetView(false))
$('collapse').addEventListener('click', () => {
  const c = $('panel').classList.toggle('collapsed')
  $('collapse').setAttribute('aria-expanded', String(!c))
  $('collapse').textContent = c ? '▴' : '▾'
  frameView()
})
if (isMobile && innerWidth < 720) { $('panel').classList.add('collapsed'); $('collapse').textContent = '▴' }

// ---------- loop ----------
const clock = new THREE.Clock()
let panelT = 0
function frame() {
  requestAnimationFrame(frame)
  const dt = Math.min(clock.getDelta(), 0.1)
  updatePlanes(dt)
  if (fly) {
    const f = Math.min(1, (performance.now() - fly.t0) / 1200)
    const s = f * f * (3 - 2 * f)
    controls.target.lerpVectors(fly.from[0], fly.to[0], s)
    camera.position.lerpVectors(fly.from[1], fly.to[1], s)
    if (f >= 1) fly = null
  } else if (following && selected && planes.get(selected)) {
    const t = planes.get(selected).obj.position
    const delta = t.clone().sub(controls.target).multiplyScalar(Math.min(1, dt * 3))
    controls.target.add(delta); camera.position.add(delta)
  }
  controls.update()
  // keep the sun's shadow box around what we're looking at
  if (sun.userData.dir) {
    const span = THREE.MathUtils.clamp(camera.position.distanceTo(controls.target) * 0.75, 150, 900)
    sc.left = -span; sc.right = span; sc.top = span; sc.bottom = -span; sc.updateProjectionMatrix()
    sun.target.position.copy(controls.target)
    sun.position.copy(controls.target).addScaledVector(sun.userData.dir, 1500)
  }
  // focus band of the tilt-shift follows the zoom: stronger when far away
  const dist = camera.position.distanceTo(controls.target)
  const amt = (isMobile ? 2 : 3) * THREE.MathUtils.clamp(dist / 900, 0.35, 1.4)
  hTilt.uniforms.h.value = amt / innerWidth
  vTilt.uniforms.v.value = amt / innerHeight
  const camDist = camera.position.distanceTo(controls.target)
  if (cloudLayer.userData.v) for (const c of cloudLayer.children) {
    c.position.addScaledVector(cloudLayer.userData.v, dt)
    for (const ax of ['x', 'z']) { if (c.position[ax] > 950) c.position[ax] -= 1900; if (c.position[ax] < -950) c.position[ax] += 1900 }
    // fade clouds that drift close to the camera so they never block the view
    c.userData.mat.opacity = THREE.MathUtils.clamp((camera.position.distanceTo(c.position) - camDist * 0.95) / (camDist * 0.4), 0, 0.85)
    c.visible = c.userData.mat.opacity > 0.02
  }
  if (rain) {
    rain.position.x = controls.target.x; rain.position.z = controls.target.z
    const pa = rain.geometry.getAttribute('position'), a = pa.array, fall = rain.userData.speed * dt
    for (let i = 1; i < a.length; i += 6) { a[i] -= fall; a[i + 3] -= fall; if (a[i + 3] < 0) { a[i] += 260; a[i + 3] += 260 } }
    pa.needsUpdate = true
  }
  updateLabels()
  panelT += dt
  if (panelT > 1) { panelT = 0; updatePanel() }
  composer.render()
}

frameView()
loadAirport(codeFromHash())
frame()
window.__tiny = { planes, get feed() { return feed }, camera, controls }
