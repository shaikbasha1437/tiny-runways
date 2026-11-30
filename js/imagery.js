// Real aerial imagery under the model, streamed as map tiles at the detail the current zoom needs.
// Source: Esri World Imagery, shown live in the browser with attribution, for non-commercial use under
// Esri's terms of use. Tiles are never stored or redistributed by this project.
import * as THREE from 'three'
import { makeProjector, makeUnprojector } from './geo.js'

export const IMAGERY_CREDIT = 'Imagery © Esri, Maxar, Earthstar Geographics, USDA FSA, USGS, Aerogrid, IGN, Getmapping and the GIS User Community'
const URL = (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`

const lon2x = (lon, z) => ((lon + 180) / 360) * 2 ** z
const lat2y = (lat, z) => ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** z
const x2lon = (x, z) => (x / 2 ** z) * 360 - 180
const y2lat = (y, z) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) * 180) / Math.PI

export const grade = { value: new THREE.Vector4(1.22, 1.08, 0.05, 1) } // saturation, contrast, warmth, day level
// Aprons are repainted as clean concrete: the photo's parked aircraft would otherwise sit under the live ones.
const apron = { mask: { value: null }, box: { value: new THREE.Vector4(0, 0, 1, 0) }, color: { value: new THREE.Color('#b9b6ae') } }

function tileMaterial(tex) {
  const m = new THREE.MeshLambertMaterial({ map: tex })
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uGrade = grade; sh.uniforms.uMask = apron.mask; sh.uniforms.uBox = apron.box; sh.uniforms.uConc = apron.color
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vWxz;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n  vWxz = (modelMatrix * vec4(transformed, 1.0)).xz;')
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform vec4 uGrade; uniform sampler2D uMask; uniform vec4 uBox; uniform vec3 uConc; varying vec2 vWxz;
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
vec3 concrete(vec2 w) {
  vec2 m = w * 10.0; // metres
  float n = vnoise(m / 38.0) * 0.6 + vnoise(m / 9.0) * 0.4;
  vec3 c = uConc * (0.95 + n * 0.08);
  float slab = h21(floor(m / 5.0)); c *= 0.985 + slab * 0.03;
  vec2 f = (0.5 - abs(fract(m / 5.0) - 0.5)) * 5.0; // metres to the nearest joint
  float aa = max(fwidth(m.x), 1e-3);
  float joint = clamp(0.3 / aa, 0.0, 1.0) * (1.0 - smoothstep(0.0, aa, min(f.x, f.y)));
  c *= 1.0 - joint * 0.12;
  c *= 1.0 - smoothstep(0.55, 0.95, vnoise(m / 14.0 + 7.0)) * 0.06; // tyre and oil stains
  return c;
}`)
      .replace('#include <shadowmap_pars_fragment>', '#include <shadowmap_pars_fragment>\n#include <shadowmask_pars_fragment>')
      .replace('#include <opaque_fragment>', `
  vec3 im = diffuseColor.rgb;
  float lum = dot(im, vec3(0.299, 0.587, 0.114));
  im = mix(vec3(lum), im, uGrade.x);
  im = (im - 0.18) * uGrade.y + 0.18;
  im *= vec3(1.0 + uGrade.z, 1.0 + uGrade.z * 0.4, 1.0 - uGrade.z * 0.6);
  if (uBox.z > 0.0) {
    vec2 mu = (vWxz - uBox.xy) / uBox.z;
    float a = (mu.x > 0.0 && mu.x < 1.0 && mu.y > 0.0 && mu.y < 1.0) ? texture2D(uMask, mu).r : 0.0;
    im = mix(im, concrete(vWxz), smoothstep(0.25, 0.75, a));
  }
  outgoingLight = max(im, 0.0) * mix(0.62, 1.0, getShadowMask()) * uGrade.w;
  #include <opaque_fragment>`)
  }
  m.customProgramCacheKey = () => 'imagery-tile'
  return m
}

/** Rasterise apron polygons (scene units) into a soft world-space mask. */
function buildMask(polys, box, size) {
  const c = document.createElement('canvas'); c.width = c.height = size
  const x = c.getContext('2d')
  x.fillStyle = '#000'; x.fillRect(0, 0, size, size)
  x.fillStyle = '#fff'
  const k = size / box.size
  for (const p of polys) {
    x.beginPath()
    p.forEach(([px, pz], i) => { const u = (px - box.x) * k, v = (pz - box.z) * k; i ? x.lineTo(u, v) : x.moveTo(u, v) })
    x.closePath(); x.fill()
  }
  const t = new THREE.CanvasTexture(c); t.flipY = false; t.colorSpace = THREE.NoColorSpace; t.generateMipmaps = false
  t.minFilter = t.magFilter = THREE.LinearFilter
  return { tex: t, ctx: x, size, k }
}

// A top-down photo of the area in view, rendered from the tiles, so building roofs can wear the real roof.
export const roof = { map: { value: null }, box: { value: new THREE.Vector4(0, 0, 1, 1) }, on: { value: 0 } }
export const IMAGERY_LAYER = 3

export class Imagery {
  constructor(parent, airport, center, radius, opts = {}) {
    this.root = new THREE.Group(); this.root.name = 'imagery'; parent.add(this.root)
    this.proj = makeProjector(airport); this.unproj = makeUnprojector(airport)
    this.center = center; this.R = radius; this.lat = airport.lat
    this.maxZ = opts.maxZ ?? 19
    this.tiles = new Map(); this.queue = []; this.active = 0; this.failures = 0
    this.loader = new THREE.ImageLoader(); this.loader.setCrossOrigin('anonymous')
    this.anisotropy = opts.anisotropy ?? 4
    this.onUpdate = opts.onUpdate || (() => {})
    const size = radius * 2 * 1.2
    this.box = { x: center[0] - size / 2, z: center[1] - size / 2, size }
    if (opts.aprons?.length) {
      this.mask = buildMask(opts.aprons, this.box, opts.maskSize || 4096)
      apron.mask.value = this.mask.tex; apron.box.value.set(this.box.x, this.box.z, this.box.size, 0)
      this.samples = []
    } else apron.box.value.set(0, 0, 0, 0)
    // a low-detail base that always covers the whole model
    const span = radius * 2 * 10 * 1.15 // metres
    const mpp0 = 156543.03 * Math.cos((this.lat * Math.PI) / 180)
    this.baseZ = Math.max(11, Math.min(16, Math.floor(Math.log2((mpp0 * 256 * 5) / span))))
    this.want(this.baseZ, this.bounds(center[0] - radius * 1.15, center[0] + radius * 1.15, center[1] - radius * 1.15, center[1] + radius * 1.15), true)
  }
  bounds(x0, x1, z0, z1) {
    const [latN, lonW] = this.unproj(x0, z0), [latS, lonE] = this.unproj(x1, z1)
    return { latN, latS, lonW, lonE }
  }
  key(z, x, y) { return `${z}/${x}/${y}` }
  want(z, b, keep = false) {
    const xa = Math.floor(lon2x(b.lonW, z)), xb = Math.floor(lon2x(b.lonE, z))
    const ya = Math.floor(lat2y(b.latN, z)), yb = Math.floor(lat2y(b.latS, z))
    const out = []
    for (let x = xa; x <= xb; x++) for (let y = ya; y <= yb; y++) {
      // only tiles that touch the model
      const cx = (x2lon(x + 0.5, z)), cy = y2lat(y + 0.5, z)
      const [px, pz] = this.proj.toXZ(cy, cx)
      const half = (156543.03 * Math.cos((this.lat * Math.PI) / 180) * 256) / 2 ** z / 10 * 0.75
      if (Math.hypot(px - this.center[0], pz - this.center[1]) > this.R * 1.12 + half) continue
      const k = this.key(z, x, y)
      let t = this.tiles.get(k)
      if (!t) { t = { z, x, y, k, state: 0, keep, used: 0 }; this.tiles.set(k, t); this.queue.push(t) }
      t.used = performance.now(); if (keep) t.keep = true
      out.push(t)
    }
    return out
  }
  /** Call every frame with the visible ground rectangle (scene units) and scene units per device pixel. */
  update(x0, x1, z0, z1, unitsPerPx) {
    const mpp0 = 156543.03 * Math.cos((this.lat * Math.PI) / 180)
    const z = THREE.MathUtils.clamp(Math.ceil(Math.log2(mpp0 / (unitsPerPx * 10)) - 0.25), this.baseZ, this.maxZ)
    this.z = z
    const b = this.bounds(x0, x1, z0, z1)
    const vis = new Set()
    for (const zz of [z - 2, z].filter((v) => v > this.baseZ)) for (const t of this.want(zz, b)) vis.add(t.k)
    // nearest tiles first
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2
    this.queue = this.queue.filter((t) => t.state === 0 && (t.keep || vis.has(t.k)))
    this.queue.sort((a, b) => (b.z - a.z) * 0 + this.dist(a, cx, cz) - this.dist(b, cx, cz) + (a.keep ? -1e6 : 0) - (b.keep ? -1e6 : 0))
    while (this.active < 8 && this.queue.length) this.load(this.queue.shift())
    // prune: hide/unload detail tiles far from the view, keep at most ~380
    if (this.tiles.size > 380) {
      const list = [...this.tiles.values()].filter((t) => !t.keep && !vis.has(t.k) && t.state === 2).sort((a, b) => a.used - b.used)
      for (const t of list.slice(0, this.tiles.size - 300)) this.drop(t)
    }
  }
  dist(t, cx, cz) {
    const [px, pz] = this.proj.toXZ(y2lat(t.y + 0.5, t.z), x2lon(t.x + 0.5, t.z))
    return Math.hypot(px - cx, pz - cz)
  }
  load(t) {
    t.state = 1; this.active++
    this.loader.load(URL(t.z, t.x, t.y), (img) => {
      this.active--
      if (!this.tiles.has(t.k)) return
      const tex = new THREE.Texture(img); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = this.anisotropy; tex.needsUpdate = true
      tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping
      const g = new THREE.BufferGeometry()
      const c = [[t.x, t.y], [t.x + 1, t.y], [t.x, t.y + 1], [t.x + 1, t.y + 1]].map(([x, y]) => this.proj.toXZ(y2lat(y, t.z), x2lon(x, t.z)))
      const yOff = -0.3 + (t.z - this.baseZ) * 0.012
      g.setAttribute('position', new THREE.Float32BufferAttribute(c.flatMap(([x, z]) => [x, yOff, z]), 3))
      g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3))
      g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 1, 1, 0, 0, 1, 0], 2))
      g.setIndex([0, 2, 1, 1, 2, 3])
      const mesh = new THREE.Mesh(g, tileMaterial(tex))
      mesh.receiveShadow = true; mesh.renderOrder = -10 + t.z
      mesh.layers.enable(IMAGERY_LAYER)
      t.mesh = mesh; t.state = 2; this.version = (this.version || 0) + 1
      if (t.keep && this.mask) this.sampleConcrete(img, c)
      this.root.add(mesh)
      this.onUpdate()
    }, undefined, () => { this.active--; t.state = 3; this.failures++ })
  }
  // the apron colour: the median of photo pixels inside the apron mask, across the base tiles
  sampleConcrete(img, corners) {
    const n = 64, cv = document.createElement('canvas'); cv.width = cv.height = n
    const g = cv.getContext('2d'); g.drawImage(img, 0, 0, n, n)
    let px; try { px = g.getImageData(0, 0, n, n).data } catch { return }
    const S = 1024
    if (!this._m) { const c2 = document.createElement('canvas'); c2.width = c2.height = S; const g2 = c2.getContext('2d'); g2.drawImage(this.mask.ctx.canvas, 0, 0, S, S); this._m = g2.getImageData(0, 0, S, S).data }
    const kk = S / this.box.size
    const [nw, ne, sw] = corners
    for (let j = 0; j < n; j += 2) for (let i = 0; i < n; i += 2) {
      const u = (i + 0.5) / n, v = (j + 0.5) / n
      const x = nw[0] + (ne[0] - nw[0]) * u, z = nw[1] + (sw[1] - nw[1]) * v
      const mu = Math.floor((x - this.box.x) * kk), mv = Math.floor((z - this.box.z) * kk)
      if (mu < 0 || mv < 0 || mu >= S || mv >= S || this._m[(mv * S + mu) * 4] < 250) continue
      const o = (j * n + i) * 4
      this.samples.push([px[o], px[o + 1], px[o + 2]])
    }
    if (this.samples.length > 50) {
      const s = [...this.samples].sort((a, b) => a[0] + a[1] + a[2] - b[0] - b[1] - b[2])
      const lo = s.slice(Math.floor(s.length * 0.3), Math.floor(s.length * 0.6))
      const avg = [0, 1, 2].map((k) => lo.reduce((a, p) => a + p[k], 0) / lo.length / 255)
      apron.color.value.setRGB(avg[0], avg[1], avg[2], THREE.SRGBColorSpace)
    }
  }
  drop(t) {
    if (t.mesh) { this.root.remove(t.mesh); t.mesh.geometry.dispose(); t.mesh.material.map.dispose(); t.mesh.material.dispose() }
    this.tiles.delete(t.k)
  }
  renderRoof(renderer, x0, x1, z0, z1, size) {
    if (!this.rt) {
      this.rt = new THREE.WebGLRenderTarget(size, size, { colorSpace: THREE.SRGBColorSpace })
      this.rt.texture.generateMipmaps = false
      this.cam = new THREE.OrthographicCamera(0, 1, 1, 0, 0.1, 100)
      this.cam.up.set(0, 0, -1); this.cam.layers.set(IMAGERY_LAYER)
    }
    const w = x1 - x0, h = z1 - z0
    const c = this.cam
    c.left = -w / 2; c.right = w / 2; c.top = h / 2; c.bottom = -h / 2
    c.position.set((x0 + x1) / 2, 50, (z0 + z1) / 2); c.lookAt((x0 + x1) / 2, 0, (z0 + z1) / 2); c.updateProjectionMatrix()
    const prevTarget = renderer.getRenderTarget(), bg = this.root.parent.background
    this.root.parent.background = null
    renderer.setRenderTarget(this.rt); renderer.setClearColor(0x9a9a92, 1); renderer.clear()
    const sm = renderer.shadowMap.enabled; renderer.shadowMap.enabled = false
    renderer.render(this.root.parent, c)
    renderer.shadowMap.enabled = sm
    renderer.setRenderTarget(prevTarget); this.root.parent.background = bg
    roof.map.value = this.rt.texture; roof.box.value.set(x0, z0, w, h); roof.on.value = 1
  }
  get ready() { return [...this.tiles.values()].filter((t) => t.keep).every((t) => t.state >= 2) }
  get ok() { return [...this.tiles.values()].some((t) => t.state === 2) }
  dispose() { apron.box.value.set(0, 0, 0, 0); roof.on.value = 0; this.rt?.dispose(); this.mask?.tex.dispose(); for (const t of [...this.tiles.values()]) this.drop(t); this.root.parent?.remove(this.root) }
}
