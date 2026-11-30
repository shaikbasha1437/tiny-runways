import * as THREE from 'three'
import { buildModel } from './models.js'
import { glowTexture } from './world.js'

// Draws every aircraft with one instanced mesh per type (body, outline and shadow), so 100+
// aircraft cost a few dozen draw calls. Airline colours are per-instance attributes.

export const outlineWidth = { value: 0.05 }

const mainMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.02, flatShading: true })
mainMat.onBeforeCompile = (sh) => {
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nattribute vec3 aTail;\nattribute vec3 aEng;')
    .replace('#include <color_vertex>', '#include <color_vertex>\n#ifdef USE_COLOR\n if (color.r < -1.5) vColor = aEng; else if (color.r < -0.5) vColor = aTail;\n#endif')
  // a little self-light so white paint stays white in the shade, like an illustration
  sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * 0.17;')
}
mainMat.customProgramCacheKey = () => 'tiny-fleet'

const shellMat = new THREE.ShaderMaterial({
  side: THREE.BackSide,
  uniforms: { uW: outlineWidth, uColor: { value: new THREE.Color('#252b33') } },
  vertexShader: `uniform float uW;
    void main() {
      vec4 p = vec4(position, 1.0); vec3 n = normal;
      #ifdef USE_INSTANCING
        p = instanceMatrix * p; n = mat3(instanceMatrix) * n;
      #endif
      vec4 mv = modelViewMatrix * p;
      mv.xyz += normalize(normalMatrix * n) * uW;
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: 'uniform vec3 uColor; void main(){ gl_FragColor = vec4(uColor, 1.0); }',
})
// depthWrite keeps overlapping parts of one shadow from darkening twice
const dropMat = new THREE.MeshBasicMaterial({ color: '#1d2733', transparent: true, opacity: 0.3, depthWrite: true })

const NAV_COLORS = [new THREE.Color('#ff3b3b'), new THREE.Color('#3bff6a'), new THREE.Color('#ffffff'), new THREE.Color('#ff2020')]

class Batch {
  constructor(model, layer, parent) {
    this.model = model; this.layer = layer; this.parent = parent; this.cap = 0; this.n = 0
    this.grow(8)
  }
  grow(cap) {
    const old = this.meshes
    this.cap = cap
    const geo = this.model.geo.clone()
    this.tail = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3).setUsage(THREE.DynamicDrawUsage)
    this.eng = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3).setUsage(THREE.DynamicDrawUsage)
    geo.setAttribute('aTail', this.tail); geo.setAttribute('aEng', this.eng)
    const main = new THREE.InstancedMesh(geo, mainMat, cap)
    const shell = new THREE.InstancedMesh(this.model.shell, shellMat, cap)
    const drop = new THREE.InstancedMesh(this.model.geo, dropMat, cap)
    drop.renderOrder = -1
    this.meshes = [main, shell, drop]
    for (const m of this.meshes) { m.count = 0; m.frustumCulled = false; m.layers.set(this.layer); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.parent.add(m) }
    if (old) for (const m of old) { this.parent.remove(m); if (m === old[0]) m.geometry.dispose(); m.dispose() }
  }
  get main() { return this.meshes[0] }
}

export class Fleet {
  constructor(parent, layer) {
    this.root = new THREE.Group(); parent.add(this.root)
    this.layer = layer
    this.batches = new Map()
    const cap = 1024
    this.navGeo = new THREE.BufferGeometry()
    this.navPos = new THREE.BufferAttribute(new Float32Array(cap * 3), 3).setUsage(THREE.DynamicDrawUsage)
    this.navCol = new THREE.BufferAttribute(new Float32Array(cap * 3), 3).setUsage(THREE.DynamicDrawUsage)
    this.navGeo.setAttribute('position', this.navPos); this.navGeo.setAttribute('color', this.navCol)
    this.navCap = cap
    this.nav = new THREE.Points(this.navGeo, new THREE.PointsMaterial({ size: 9, sizeAttenuation: false, map: glowTexture(), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }))
    this.nav.frustumCulled = false; this.nav.layers.set(layer); this.root.add(this.nav)
  }
  begin() { for (const b of this.batches.values()) b.n = 0; this.navN = 0 }
  /** inner: world matrix of the model; drop: world matrix of its shadow; nav: 0 off, 1 lights, 2 lights + beacon */
  add(type, inner, drop, tail, eng, nav) {
    let b = this.batches.get(type.key)
    if (!b) { b = new Batch(buildModel(type), this.layer, this.root); this.batches.set(type.key, b) }
    if (b.n >= b.cap) { const keep = b.meshes.map((m) => m.instanceMatrix.array.slice()), t = b.tail.array.slice(), e = b.eng.array.slice(); b.grow(b.cap * 2); b.meshes.forEach((m, i) => m.instanceMatrix.array.set(keep[i])); b.tail.array.set(t); b.eng.array.set(e) }
    const i = b.n++
    b.meshes[0].setMatrixAt(i, inner); b.meshes[1].setMatrixAt(i, inner); b.meshes[2].setMatrixAt(i, drop)
    b.tail.setXYZ(i, tail.r, tail.g, tail.b); b.eng.setXYZ(i, eng.r, eng.g, eng.b)
    if (nav) for (const [x, y, z, k] of b.model.nav) {
      if (this.navN >= this.navCap) break
      if (k === 3 && nav < 2) continue
      v.set(x, y, z).applyMatrix4(inner)
      this.navPos.setXYZ(this.navN, v.x, v.y, v.z)
      const c = NAV_COLORS[k]; this.navCol.setXYZ(this.navN, c.r, c.g, c.b)
      this.navN++
    }
  }
  end() {
    for (const b of this.batches.values()) {
      for (const m of b.meshes) { m.count = b.n; m.instanceMatrix.needsUpdate = true }
      b.tail.needsUpdate = true; b.eng.needsUpdate = true
    }
    this.navGeo.setDrawRange(0, this.navN); this.navPos.needsUpdate = true; this.navCol.needsUpdate = true
  }
}
const v = new THREE.Vector3()

// A small portrait of one aircraft for the plane page.
let thumb
export function renderThumb(canvas, type, tail, eng) {
  if (!thumb) {
    const r = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true })
    r.setPixelRatio(Math.min(devicePixelRatio, 2)); r.outputColorSpace = THREE.SRGBColorSpace
    const scene = new THREE.Scene()
    scene.add(new THREE.AmbientLight('#ffffff', 1.5))
    const d = new THREE.DirectionalLight('#ffffff', 1.4); d.position.set(-3, 6, -2); scene.add(d)
    thumb = { r, scene, cam: new THREE.PerspectiveCamera(24, 2, 0.01, 100), fleet: null }
  }
  const { r, scene, cam } = thumb
  const w = canvas.clientWidth || 220, h = canvas.clientHeight || 104
  r.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix()
  if (!thumb.fleet) thumb.fleet = new Fleet(scene, 0)
  const m = buildModel(type)
  const mat = new THREE.Matrix4().makeRotationY(Math.PI * 0.8)
  thumb.fleet.begin(); thumb.fleet.add(type, mat, new THREE.Matrix4().makeScale(0, 0, 0), tail, eng, 0); thumb.fleet.end()
  const size = Math.max(m.len, m.span)
  cam.position.set(size * 0.95, size * 0.95, size * 1.55); cam.lookAt(0, size * 0.04, 0)
  const keep = outlineWidth.value
  outlineWidth.value = size * 0.0045
  r.render(scene, cam)
  outlineWidth.value = keep
}
