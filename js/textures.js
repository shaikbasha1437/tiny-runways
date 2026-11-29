import * as THREE from 'three'

// Procedural, hand-tuned ground textures for the illustrated look. All drawn here, no image assets.
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296) }
function canvas(n) { const c = document.createElement('canvas'); c.width = c.height = n; return [c, c.getContext('2d')] }
function tex(c, repeatUnits) {
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  t.repeat.set(1 / repeatUnits, 1 / repeatUnits)
  return t
}
function speckle(x, n, size, colors, r, alpha = 1) {
  for (let i = 0; i < n; i++) {
    x.globalAlpha = alpha * (0.4 + r() * 0.6)
    x.fillStyle = colors[Math.floor(r() * colors.length)]
    const s = size * (0.5 + r())
    x.fillRect(r() * x.canvas.width, r() * x.canvas.height, s, s)
  }
  x.globalAlpha = 1
}
function blotches(x, n, rad, color, r, alpha) {
  for (let i = 0; i < n; i++) {
    const cx = r() * x.canvas.width, cy = r() * x.canvas.height, rr = rad * (0.4 + r())
    for (const [ox, oy] of [[0, 0], [x.canvas.width, 0], [-x.canvas.width, 0], [0, x.canvas.height], [0, -x.canvas.height]]) {
      const g = x.createRadialGradient(cx + ox, cy + oy, 0, cx + ox, cy + oy, rr)
      g.addColorStop(0, color.replace('A', alpha)); g.addColorStop(1, color.replace('A', 0))
      x.fillStyle = g; x.fillRect(cx + ox - rr, cy + oy - rr, rr * 2, rr * 2)
    }
  }
}

const cache = {}
export function groundTextures() {
  if (cache.t) return cache.t
  const r = rng(7)
  // grass: olive green with mown texture, darker and dry patches
  let [c, x] = canvas(512)
  x.fillStyle = '#7f9a45'; x.fillRect(0, 0, 512, 512)
  blotches(x, 26, 70, 'rgba(98,122,48,A)', r, 0.55)
  blotches(x, 14, 45, 'rgba(176,170,96,A)', r, 0.45)
  speckle(x, 2600, 2, ['#6c8838', '#8fab52', '#94a95a', '#5f7a32'], r, 0.7)
  speckle(x, 90, 3, ['#c9b77a', '#b8a465'], r, 0.8)
  const grass = tex(c, 70)
  // sand / bare land
  ;[c, x] = canvas(512)
  x.fillStyle = '#e4c9a4'; x.fillRect(0, 0, 512, 512)
  blotches(x, 18, 80, 'rgba(214,183,146,A)', r, 0.5)
  speckle(x, 2400, 2, ['#d9bb94', '#ecd4b2', '#d2b088'], r, 0.6)
  const sand = tex(c, 80)
  // apron concrete: warm peach slabs with joint lines
  ;[c, x] = canvas(256)
  x.fillStyle = '#e8c4a0'; x.fillRect(0, 0, 256, 256)
  speckle(x, 900, 1.5, ['#dfb994', '#f0d0ae', '#e2bd98'], r, 0.6)
  x.strokeStyle = 'rgba(160,120,90,0.35)'; x.lineWidth = 1.2
  for (let i = 0; i <= 256; i += 32) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, 256); x.stroke(); x.beginPath(); x.moveTo(0, i); x.lineTo(256, i); x.stroke() }
  for (let i = 0; i < 10; i++) { x.fillStyle = `rgba(150,120,95,${0.06 + r() * 0.08})`; x.fillRect(Math.floor(r() * 8) * 32, Math.floor(r() * 8) * 32, 32, 32) }
  const concrete = tex(c, 8)
  // asphalt: cool grey with fine grain
  ;[c, x] = canvas(256)
  x.fillStyle = '#5d6066'; x.fillRect(0, 0, 256, 256)
  speckle(x, 3500, 1.4, ['#54575d', '#686b71', '#61646a', '#4e5156'], r, 0.7)
  blotches(x, 8, 40, 'rgba(70,72,78,A)', r, 0.35)
  const asphalt = tex(c, 12)
  // water: teal with soft ripples
  ;[c, x] = canvas(256)
  x.fillStyle = '#3f8d93'; x.fillRect(0, 0, 256, 256)
  blotches(x, 14, 50, 'rgba(60,128,136,A)', r, 0.5)
  blotches(x, 10, 40, 'rgba(84,160,164,A)', r, 0.35)
  const water = tex(c, 40)
  // city blocks: muted pale ground
  ;[c, x] = canvas(256)
  x.fillStyle = '#d8cbb6'; x.fillRect(0, 0, 256, 256)
  speckle(x, 1600, 2, ['#cdbfa8', '#e2d6c2', '#c8b9a1'], r, 0.6)
  const urban = tex(c, 30)
  // woods: dense dark canopy
  ;[c, x] = canvas(256)
  x.fillStyle = '#5d7d3a'; x.fillRect(0, 0, 256, 256)
  for (let i = 0; i < 260; i++) { const cx = r() * 256, cy = r() * 256, rr = 5 + r() * 7; x.fillStyle = ['#4f6e30', '#6a8c43', '#577734', '#73944b'][i % 4]; x.beginPath(); x.arc(cx, cy, rr, 0, 7); x.fill() }
  const woods = tex(c, 14)
  cache.t = { grass, sand, concrete, asphalt, water, urban, woods }
  return cache.t
}

// Cloud/fog noise for the soft edge around the model.
export function cloudTexture() {
  if (cache.cloud) return cache.cloud
  const r = rng(99)
  const [c, x] = canvas(512)
  x.fillStyle = '#808080'; x.fillRect(0, 0, 512, 512)
  for (const [n, rad, a] of [[40, 120, 0.25], [120, 50, 0.22], [300, 22, 0.18]]) {
    for (let i = 0; i < n; i++) {
      const v = r() > 0.5 ? 255 : 0
      blotches(x, 1, rad, `rgba(${v},${v},${v},A)`, r, a)
    }
  }
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  cache.cloud = t
  return t
}
