import * as THREE from 'three'
import { buildModel } from './models.js'
import { glowTexture } from './world.js'

// Draws every aircraft with one instanced mesh per type (body, outline and shadow), so 100+
// aircraft cost a few dozen draw calls. Airline colours are per-instance attributes.

export const outlineWidth = { value: 0.05 }

const mainMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.0 })
mainMat.onBeforeCompile = (sh) => {
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', `#include <common>
attribute vec3 aBody, aBelly, aTail, aAcc, aEng; attribute vec4 aLiv;
varying vec3 vP, vBody, vBelly, vTail, vAcc, vEng; varying vec4 vLiv;`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>
  vP = color; vBody = aBody; vBelly = aBelly; vTail = aTail; vAcc = aAcc; vEng = aEng; vLiv = aLiv;
  if (color.r < -6.5 && aLiv.w < 1.5) transformed = vec3(0.0); // gear up in flight`)
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', `#include <common>
varying vec3 vP, vBody, vBelly, vTail, vAcc, vEng; varying vec4 vLiv;
float band(float x, float a, float b) { float w = max(fwidth(x), 1e-4); return smoothstep(a - w, a + w, x) * (1.0 - smoothstep(b - w, b + w, x)); }
vec3 paintColor() {
  float m = vP.x;
  if (m >= 0.0) return vP;
  if (m > -1.5) { // tail art
    float g = vP.y, ch = vP.z, t = vLiv.z, a = 0.0;
    if (t > 0.5 && t < 1.5) a = smoothstep(-0.02, 0.02, g - (0.18 + 0.62 * (1.0 - ch)));
    else if (t < 2.5 && t > 1.5) a = band(g, 0.42, 0.64);
    else if (t < 3.5 && t > 2.5) a = step(0.55, fract((g * 0.85 + ch * 0.55) * 2.2));
    else if (t > 3.5) a = smoothstep(0.7, 0.74, g);
    return mix(vTail, vAcc, a);
  }
  if (m > -2.5) return vEng;
  if (m > -6.5) { // fuselage
    float id = floor(-m), L = fract(-m) * 1000.0;
    float v = vP.y, zm = vP.z;
    float bl = vLiv.y;
    vec3 c = bl > 0.01 ? mix(vBelly, vBody, smoothstep(bl - 0.012, bl + 0.012, v)) : vBody;
    float flags = vLiv.w;
    if (mod(flags, 2.0) > 0.5) c = mix(c, vAcc, band(v, 0.44, 0.475));
    // a little darker underneath, as on a real fuselage in daylight
    c *= 0.84 + 0.16 * smoothstep(0.05, 0.55, v);
    bool win = id < 3.5 || (id > 4.5 && id < 5.5);
    bool cockpit = id < 4.5;
    if (win && zm > L * 0.13 && zm < L * 0.8) {
      float u = zm / 0.55, fw = fwidth(u);
      float d = mix(step(0.4, fract(u)) * step(fract(u), 0.78), 0.38, smoothstep(0.25, 0.7, fw));
      c = mix(c, vec3(0.15, 0.19, 0.25), band(v, 0.545, 0.585) * d * 0.92);
    }
    if (cockpit) {
      float zf = zm / L;
      float lo = 0.57 + (zf - 0.045) * 2.6;
      c = mix(c, vec3(0.1, 0.13, 0.18), band(zf, 0.045, 0.082) * band(v, lo, lo + 0.24));
    }
    return c;
  }
  return vec3(0.13, 0.15, 0.17); // gear
}`)
    .replace('#include <color_fragment>', 'diffuseColor.rgb = paintColor();')
    // a little self-light so white paint stays white in the shade, like an illustration
    .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * 0.12;')
    // soft darkening towards the silhouette gives the rounded, hand-shaded look of a model
    .replace('#include <opaque_fragment>', 'float ndv = clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);\n outgoingLight *= 0.68 + 0.32 * sqrt(ndv);\n #include <opaque_fragment>')
}
mainMat.customProgramCacheKey = () => 'tiny-fleet-livery'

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
    this.attrs = {}
    for (const [k, n] of [['aBody', 3], ['aBelly', 3], ['aTail', 3], ['aAcc', 3], ['aEng', 3], ['aLiv', 4]]) {
      this.attrs[k] = new THREE.InstancedBufferAttribute(new Float32Array(cap * n), n).setUsage(THREE.DynamicDrawUsage)
      geo.setAttribute(k, this.attrs[k])
    }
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
  /** paint: { body, belly, tail, acc, eng: Color, v: [_, bellyLine, tailArt, cheatline] }; gear: wheels down */
  add(type, inner, drop, paint, nav, gear = false) {
    let b = this.batches.get(type.key)
    if (!b) { b = new Batch(buildModel(type), this.layer, this.root); this.batches.set(type.key, b) }
    if (b.n >= b.cap) {
      const keep = b.meshes.map((m) => m.instanceMatrix.array.slice()), ka = Object.fromEntries(Object.entries(b.attrs).map(([k, a]) => [k, a.array.slice()]))
      b.grow(b.cap * 2); b.meshes.forEach((m, i) => m.instanceMatrix.array.set(keep[i])); for (const k in ka) b.attrs[k].array.set(ka[k])
    }
    const i = b.n++
    b.meshes[0].setMatrixAt(i, inner); b.meshes[1].setMatrixAt(i, inner); b.meshes[2].setMatrixAt(i, drop)
    const A = b.attrs
    for (const [k, c] of [['aBody', paint.body], ['aBelly', paint.belly], ['aTail', paint.tail], ['aAcc', paint.acc], ['aEng', paint.eng]]) A[k].setXYZ(i, c.r, c.g, c.b)
    A.aLiv.setXYZW(i, paint.v[0], paint.v[1], paint.v[2], (paint.v[3] ? 1 : 0) + (gear ? 2 : 0))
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
      for (const a of Object.values(b.attrs)) a.needsUpdate = true
    }
    this.navGeo.setDrawRange(0, this.navN); this.navPos.needsUpdate = true; this.navCol.needsUpdate = true
  }
}
const v = new THREE.Vector3()

// A small portrait of one aircraft for the plane page.
let thumb
export function renderThumb(canvas, type, paint, gear = true) {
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
  thumb.fleet.begin(); thumb.fleet.add(type, mat, new THREE.Matrix4().makeScale(0, 0, 0), paint, 0, gear); thumb.fleet.end()
  const size = Math.max(m.len, m.span)
  cam.position.set(size * 0.95, size * 0.95, size * 1.55); cam.lookAt(0, size * 0.04, 0)
  const keep = outlineWidth.value
  outlineWidth.value = size * 0.0045
  r.render(scene, cam)
  outlineWidth.value = keep
}
