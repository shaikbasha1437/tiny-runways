import * as THREE from 'three'
import { buildModel } from './models.js'
import { glowTexture } from './world.js'
import { grade } from './imagery.js'

// Draws every aircraft with one instanced mesh per type (body, outline and shadow), so 100+
// aircraft cost a few dozen draw calls. Airline colours are per-instance attributes.

export const outlineWidth = { value: 0.05 }

const mainMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.0 })
mainMat.onBeforeCompile = (sh) => {
  sh.uniforms.uGrade = grade
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', `#include <common>
attribute vec3 aBody, aBelly, aTail, aAcc, aEng; attribute vec4 aLiv;
varying vec3 vP, vBody, vBelly, vTail, vAcc, vEng; varying vec4 vLiv;`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>
  vP = color; vBody = aBody; vBelly = aBelly; vTail = aTail; vAcc = aAcc; vEng = aEng; vLiv = aLiv;
  if (color.r < -6.5 && color.r > -7.5 && mod(aLiv.w, 4.0) < 1.5) transformed = vec3(0.0); // gear up in flight`)
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', `#include <common>
uniform vec4 uGrade;
varying vec3 vP, vBody, vBelly, vTail, vAcc, vEng; varying vec4 vLiv;
float gR = 0.4, gM = 0.0;
float band(float x, float a, float b) { float w = max(fwidth(x), 1e-4); return smoothstep(a - w, a + w, x) * (1.0 - smoothstep(b - w, b + w, x)); }
// a panel line of width w (in units of x) that fades out instead of shimmering when it gets thinner than a pixel
float pline(float x, float a, float w) { float fw = max(fwidth(x), 1e-5); return (1.0 - smoothstep(0.0, max(w, fw * 0.8), abs(x - a))) * clamp(5.0 * w / fw, 0.0, 1.0); }
vec3 lin(vec3 c) { return pow(c, vec3(2.2)); }
vec3 wingColor(float id, float f, float c) {
  bool top = mod(id, 2.0) < 0.5, stab = id > 9.5;
  vec3 col = top ? lin(vec3(0.78, 0.785, 0.79)) : lin(vec3(0.68, 0.69, 0.7));
  gR = 0.5;
  if (!top) return col;
  float L = 0.0, shade = 1.0;
  if (!stab) {
    // flaps (inboard, outboard), aileron, spoilers, slats, leading-edge strip
    float cs = step(0.08, f) * step(f, 0.965);
    float tePanel = step(0.745, c) * cs;
    shade *= mix(1.0, 0.93, tePanel);
    L = max(L, pline(c, 0.745, 0.004) * cs);
    L = max(L, (pline(f, 0.34, 0.003) + pline(f, 0.56, 0.003) + pline(f, 0.74, 0.003)) * step(0.745, c));
    float sp = step(0.12, f) * step(f, 0.7) * step(0.6, c) * step(c, 0.745);
    shade *= mix(1.0, 0.9, sp);
    L = max(L, pline(c, 0.6, 0.003) * sp + pline(fract(f * 11.0), 0.0, 0.03) * sp);
    float sl = step(0.15, f) * step(f, 0.965);
    L = max(L, pline(c, 0.115, 0.004) * sl + pline(fract(f * 7.0), 0.0, 0.02) * sl * step(c, 0.115));
    // spar and fuel-tank access panels: faint rows
    L = max(L, 0.35 * pline(c, 0.33, 0.003) * step(0.05, f) * step(f, 0.93));
    // walkway and wing root: darker, as the root sits in the fuselage's shadow
    shade *= mix(0.86, 1.0, smoothstep(0.0, 0.1, f));
    shade *= mix(0.93, 1.0, step(0.06, f) + step(0.3, c) * 0.0);
  } else {
    L = max(L, pline(c, 0.68, 0.006) * step(0.05, f) * step(f, 0.96));
    L = max(L, pline(f, 0.5, 0.004) * step(0.68, c));
    shade *= mix(0.88, 1.0, smoothstep(0.0, 0.12, f));
  }
  // bright metal leading edge, darker trailing edge
  col = mix(col, lin(vec3(0.88, 0.89, 0.9)), (1.0 - smoothstep(0.0, 0.05, c)) * 0.8);
  if (c < 0.05) { gR = 0.25; gM = 0.35; }
  shade *= mix(1.0, 0.85, smoothstep(0.96, 1.0, c));
  return col * shade * (1.0 - 0.55 * clamp(L, 0.0, 1.0));
}
vec3 paintColor() {
  float m = vP.x;
  if (m >= 0.0) return vP;
  if (m > -1.5) { // tail art
    float g = vP.y, ch = vP.z, t = vLiv.z, a = 0.0;
    if (t > 0.5 && t < 1.5) a = smoothstep(-0.02, 0.02, g - (0.18 + 0.62 * (1.0 - ch)));
    else if (t < 2.5 && t > 1.5) a = band(g, 0.42, 0.64);
    else if (t < 3.5 && t > 2.5) a = step(0.55, fract((g * 0.85 + ch * 0.55) * 2.2));
    else if (t > 3.5) a = smoothstep(0.7, 0.74, g);
    gR = 0.35;
    return mix(vTail, vAcc, a);
  }
  if (m > -2.5) { // engine nacelle: polished lip, painted cowl with a seam, bare-metal exhaust
    float ax = vP.y;
    vec3 c = vEng;
    c *= 1.0 - 0.25 * pline(ax, 0.47, 0.006);
    c = mix(c, lin(vec3(0.86, 0.87, 0.88)), 1.0 - smoothstep(0.03, 0.05, ax));
    c = mix(c, lin(vec3(0.42, 0.43, 0.45)), smoothstep(0.84, 0.86, ax));
    c = mix(c, lin(vec3(0.22, 0.22, 0.23)), smoothstep(0.89, 0.91, ax));
    gR = ax < 0.05 || ax > 0.84 ? 0.25 : 0.38; gM = ax < 0.05 || ax > 0.84 ? 0.55 : 0.0;
    return c;
  }
  if (m > -6.5) { // fuselage
    float id = floor(-m), L = fract(-m) * 1000.0;
    float v = vP.y, zm = vP.z, zf = zm / L;
    float bl = vLiv.y;
    vec3 c = bl > 0.01 ? mix(vBelly, vBody, smoothstep(bl - 0.012, bl + 0.012, v)) : vBody;
    float flags = vLiv.w;
    bool cheat = mod(flags, 2.0) > 0.5, titles = mod(floor(flags / 4.0), 2.0) > 0.5;
    float art = vLiv.x;
    if (cheat) c = mix(c, vAcc, band(v, 0.44, 0.475));
    // tail colour sweeping up over the rear fuselage
    if (art > 0.5 && art < 1.5) c = mix(c, vTail, smoothstep(-0.01, 0.01, v - (1.05 - 0.8 * smoothstep(0.74, 0.97, zf))) * step(0.7, zf));
    // a narrow accent swoosh ahead of the tail
    if (art > 1.5) c = mix(c, vAcc, band(v - (zf - 0.62) * 2.4, 0.22, 0.3) * step(0.6, zf) * step(zf, 0.9));
    // airline titles: a row of letter-sized blocks above the windows, in the tail colour (or the accent on a white tail)
    if (titles) {
      vec3 tc = dot(vTail, vec3(0.3, 0.59, 0.11)) > 0.75 ? vAcc : vTail;
      float u = zm / 1.15, letter = step(0.22, fract(u)) * step(fract(u), 0.9) * (1.0 - step(0.86, fract(zm / 8.9)));
      c = mix(c, tc, band(zf, 0.17, 0.17 + 14.0 / L) * band(v, 0.63, 0.71) * letter * 0.9);
    }
    // a little darker underneath, as on a real fuselage in daylight
    c *= 0.82 + 0.18 * smoothstep(0.05, 0.55, v);
    bool win = id < 3.5 || (id > 4.5 && id < 5.5);
    bool cockpit = id < 4.5;
    if (win && zm > L * 0.13 && zm < L * 0.8) {
      float u = zm / 0.53, fw = fwidth(u);
      float d = mix(step(0.4, fract(u)) * step(fract(u), 0.76), 0.36, smoothstep(0.25, 0.7, fw));
      c = mix(c, lin(vec3(0.16, 0.2, 0.26)), band(v, 0.548, 0.584) * d * 0.9);
      // passenger doors: thin outlines at the front and back
      for (int k = 0; k < 2; k++) {
        float dz = k == 0 ? L * 0.11 : L * 0.86;
        float r = band(zm, dz - 0.55, dz + 0.55) * band(v, 0.47, 0.67);
        float inner = band(zm, dz - 0.45, dz + 0.45) * band(v, 0.49, 0.65);
        c *= 1.0 - 0.35 * clamp(r - inner, 0.0, 1.0);
      }
    }
    if (cockpit) {
      float lo = 0.57 + (zf - 0.045) * 2.6;
      c = mix(c, lin(vec3(0.08, 0.11, 0.16)), band(zf, 0.045, 0.082) * band(v, lo, lo + 0.24));
      if (zf < 0.085 && v > lo && v < lo + 0.24) { gR = 0.12; }
    }
    // faint circumferential panel joints
    c *= 1.0 - 0.06 * pline(fract(zm / 5.3), 0.0, 0.012) * step(0.1, zf) * step(zf, 0.9);
    gR = gR == 0.4 ? 0.3 : gR;
    return c;
  }
  if (m > -7.5) return vec3(0.03, 0.035, 0.04); // gear
  if (m > -11.5) return wingColor(floor(-m + 0.5), vP.y, vP.z);
  // wing-to-body fairing, in the belly colour
  gR = 0.4;
  return vBelly * 0.92;
}`)
    .replace('#include <color_fragment>', 'diffuseColor.rgb = paintColor();')
    .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = gR;')
    .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n metalnessFactor = gM;')
    // the sky reflected in the paint: brighter on upward faces, a sheen at grazing angles
    .replace('#include <opaque_fragment>', `
  vec3 upV = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
  float ndv = clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);
  float sky = dot(normalize(normal), upV) * 0.5 + 0.5;
  // white paint under a bright sky clips to flat white; scale it into range and let the sky shape it
  outgoingLight *= 0.5 + 0.38 * sky;
  // the aerial photo was taken in high sun: keep the paint at least as bright as daylight would make it,
  // so a low winter sun doesn't turn white aircraft grey against a bright photo (uGrade.w is the day level)
  outgoingLight = max(outgoingLight, diffuseColor.rgb * (0.38 + 0.5 * sky * sky) * uGrade.w);
  outgoingLight += vec3(0.7, 0.74, 0.8) * pow(1.0 - ndv, 4.0) * 0.16 * (1.0 - gR) * sky;
  #include <opaque_fragment>`)
}
mainMat.customProgramCacheKey = () => 'tiny-fleet-livery'

const shellMat = new THREE.ShaderMaterial({
  side: THREE.BackSide,
  uniforms: { uW: outlineWidth, uColor: { value: new THREE.Color('#2e353e') } },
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
// soft contact shadow under aircraft on the ground: the planform, blurred, a little darker than the sun shadow
const contactMat = new THREE.MeshBasicMaterial({ color: '#0e141b', transparent: true, opacity: 0.42, depthWrite: false })
function contactTexture(model) {
  const N = 192, cv = document.createElement('canvas'); cv.width = cv.height = N
  const ctx = cv.getContext('2d'), P = model.plan
  const ext = Math.max(model.len, model.span) * 10 * 0.62 // metres from centre to canvas edge
  const X = (x) => N / 2 + (x / ext) * (N / 2), Z = (z) => N / 2 + (z / ext) * (N / 2)
  // alphaMap reads the green channel, so draw white on an opaque black canvas
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, N, N)
  ctx.fillStyle = '#fff'
  if (P) {
    // the fuselage sits close to the ground and darkens it most; wings and tailplane only a little
    ctx.globalAlpha = 0.22
    for (const poly of [P.wing, P.stab]) for (const sgn of [-1, 1]) {
      ctx.beginPath(); poly.forEach(([x, z], i) => (i ? ctx.lineTo : ctx.moveTo).call(ctx, X(sgn * x), Z(z))); ctx.closePath(); ctx.fill()
    }
    ctx.globalAlpha = 1
    const [z0, z1, r] = P.body
    ctx.beginPath(); ctx.ellipse(N / 2, (Z(z0) + Z(z1)) / 2, X(r * 1.1) - N / 2, (Z(z1) - Z(z0)) / 2, 0, 0, Math.PI * 2); ctx.fill()
  } else { ctx.beginPath(); ctx.ellipse(N / 2, N / 2, (model.span * 10 / ext) * N / 4, (model.len * 10 / ext) * N / 4, 0, 0, Math.PI * 2); ctx.fill() }
  // blur by layering shifted copies (canvas filters are missing on some phones)
  const tmp = document.createElement('canvas'); tmp.width = tmp.height = N
  const t = tmp.getContext('2d')
  for (const r of [1, 2, 3, 4]) {
    t.drawImage(cv, 0, 0)
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, N, N); ctx.globalAlpha = 1 / 9
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) ctx.drawImage(tmp, dx * r, dz * r)
    ctx.globalAlpha = 1
  }
  const tex = new THREE.CanvasTexture(cv)
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter
  const mat = contactMat.clone(); mat.alphaMap = tex
  const geo = new THREE.PlaneGeometry(ext * 2 / 10, ext * 2 / 10).rotateX(-Math.PI / 2)
  return { geo, mat }
}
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
    if (!this.model.contact) this.model.contact = contactTexture(this.model)
    const contact = new THREE.InstancedMesh(this.model.contact.geo, this.model.contact.mat, cap)
    contact.renderOrder = -2
    this.meshes = [main, shell, drop, contact]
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
  add(type, inner, drop, paint, nav, gear = false, contact = null) {
    let b = this.batches.get(type.key)
    if (!b) { b = new Batch(buildModel(type), this.layer, this.root); this.batches.set(type.key, b) }
    if (b.n >= b.cap) {
      const keep = b.meshes.map((m) => m.instanceMatrix.array.slice()), ka = Object.fromEntries(Object.entries(b.attrs).map(([k, a]) => [k, a.array.slice()]))
      b.grow(b.cap * 2); b.meshes.forEach((m, i) => m.instanceMatrix.array.set(keep[i])); for (const k in ka) b.attrs[k].array.set(ka[k])
    }
    const i = b.n++
    b.meshes[0].setMatrixAt(i, inner); b.meshes[1].setMatrixAt(i, inner); b.meshes[2].setMatrixAt(i, drop); b.meshes[3].setMatrixAt(i, contact || ZERO)
    const A = b.attrs
    for (const [k, c] of [['aBody', paint.body], ['aBelly', paint.belly], ['aTail', paint.tail], ['aAcc', paint.acc], ['aEng', paint.eng]]) A[k].setXYZ(i, c.r, c.g, c.b)
    A.aLiv.setXYZW(i, paint.v[0], paint.v[1], paint.v[2], (paint.v[3] ? 1 : 0) + (gear ? 2 : 0) + (paint.titles ? 4 : 0))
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
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0)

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
