import * as T from 'three'
import {
  HALF_WIDTH, HALF_DEPTH, BRIDGES, BRIDGE_HALF, WATER_WIDTH, river,
  elevation, onBridge, props, randomSource, clamp
} from '../../shared/map.ts'
import { Shapes, banners, gold, type Vec } from './shapes.ts'

const wood = '#74422b'
const band = '#484052'

export function groundY(x: number, z: number) {
  const h = elevation(x, z)
  if (onBridge(z) && Math.abs(x) < 4.6) return Math.max(h, bridgeY(x))
  return h
}

function bridgeY(x: number) {
  return 0.36 - 0.015 * x * x
}

function pathDistance(x: number, z: number) {
  const ax = Math.abs(x)
  const center = Math.abs(z - 0.55 * Math.sin(x * 0.42))
  const fork = Math.abs(Math.abs(z) - 11 + clamp((ax - 5) * 0.85, 0, 11))
  return Math.min(center + Math.max(0, ax - 20), fork)
}

function terrain(random: () => number) {
  const land = new Shapes()
  const a = new T.Color('#418654')
  const b = new T.Color('#9ec956')
  const shade = new T.Color('#34784f')
  const path = new T.Color('#d5aa65')
  const c = new T.Color()
  function patch(p: Vec, q: Vec, r: Vec) {
    const x = (p[0] + q[0] + r[0]) / 3
    const z = (p[2] + q[2] + r[2]) / 3
    const d = Math.abs(x - river(z)) - WATER_WIDTH
    const field = 0.53 + 0.25 * Math.cos(x * 0.68 + z * 0.35) + 0.19 * Math.sin(z * 0.95 - x * 0.2)
    c.copy(a).lerp(b, field * 0.82)
    const edge = Math.max(Math.abs(x) - 22, Math.abs(z) - 13)
    c.lerp(shade, clamp(edge * 0.14 + 0.04, 0, 0.88))
    const trail = pathDistance(x, z)
    c.lerp(path, clamp((1.73 - trail + 0.36 * random()) * 0.73, 0, 0.93))
    if (d < 0.86) c.lerp(path, clamp(1.6 - 1.9 * d, 0, 1))
    if (d < 0) c.set('#b5a272')
    c.multiplyScalar(0.91 + random() * 0.17)
    land.triangle(p, q, r, c)
  }
  const sizeX = HALF_WIDTH + 14
  const sizeZ = HALF_DEPTH + 9
  let row: Vec[] = []
  for (let j = -sizeZ * 2; j <= sizeZ * 2; j++) {
    const prev = row
    row = []
    for (let i = -sizeX * 2; i <= sizeX * 2; i++) {
      const x = i / 2 + (random() - 0.5) * 0.27
      const z = j / 2 + (random() - 0.5) * 0.27
      const d = Math.abs(x - river(z)) - WATER_WIDTH
      const y = d < 0 ? Math.max(-1, d * 2) : elevation(x, z) + random() * 0.038
      const pt: Vec = [x, y, z]
      const k = row.length
      if (prev.length && k) {
        patch(prev[k - 1], row[k - 1], pt)
        patch(prev[k - 1], pt, prev[k])
      }
      row.push(pt)
    }
  }
  const mesh = land.mesh(new T.MeshLambertMaterial({ vertexColors: true }))
  mesh.castShadow = false
  return mesh
}

export function buildKeep(model: Shapes, x: number, z: number, side = x < 0 ? 0 : 1) {
  const flag = banners[side]
  const wall = '#edcf98'
  const gray = '#938d8b'
  const slate = '#555062'
  model.at(x, 0.12, z, side === 0 ? 0.82 : -0.82)
  model.pillar([0, 0.1, 0], 3, 3.45, 0.6, slate, 10)
  model.pillar([0, 0.45, 0], 2.98, 3.1, 0.28, gray, 10)
  model.box([0, 1.86, 0], [3.6, 2.7, 3.1], wall)
  model.box([0, 3.16, 0], [3.8, 0.3, 3.3], slate)
  model.box([0, 2.8, 0], [3.8, 0.14, 3.3], '#af7851')
  model.box([0, 1.36, 1.59], [1.46, 1.9, 0.2], gray)
  model.box([0, 1.31, 1.76], [1.16, 1.62, 0.15], '#483339')
  for (let i = -2; i <= 2; i++) {
    model.box([i * 0.23, 1.34, 1.85], [0.18, 1.48, 0.1], wood)
    model.box([0, 0.5 - (i + 2) * 0.08, 2.1 + (i + 2) * 0.29], [1.85, 0.21, 0.33], gray)
  }
  model.rock([0, 2.61, 1.76], [0.45, 0.49, 0.17], gold)
  model.rock([0, 2.61, 1.9], [0.36, 0.39, 0.1], flag.main)
  for (const sign of [-1, 1]) {
    for (let i = -2; i <= 2; i++) {
      model.box([sign * 1.78, 3.48, i * 0.65], [0.32, 0.52, 0.36], wall)
      model.box([i * 0.72, 3.48, sign * 1.48], [0.39, 0.52, 0.32], wall)
    }
  }
  function spire(x: number, z: number, h: number, r: number) {
    model.pillar([x, h / 2, z], r, r * 1.11, h, wall, 8)
    model.pillar([x, 0.73, z], r * 1.13, r * 1.22, 0.64, gray)
    model.pillar([x, h - 0.31, z], r * 1.13, r * 1.07, 0.29, '#b18057')
    model.pillar([x, h, z], r * 1.25, r * 1.3, 0.31, gold)
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4
      model.box([x + Math.sin(a) * r, h - 1, z + Math.cos(a) * r], [r * 0.24, r * 0.76, 0.11], slate, [0, a, 0])
    }
    model.pillar([x, h + r * 0.86, z], 0, r * 1.42, r * 2, flag.dark)
    model.pillar([x, h + r * 1.37, z], 0, r * 1.11, r * 2.15, flag.main)
    model.rock([x, h + r * 2.46, z], [0.14, 0.22, 0.14], gold)
  }
  spire(-1.68, 1.4, 3.45, 0.64)
  spire(1.68, 1.4, 3.45, 0.64)
  spire(-1.6, -1.35, 4, 0.61)
  spire(1.6, -1.35, 4, 0.61)
  spire(0, -0.42, 4.9, 1.14)
  model.pillar([0, 8, -0.42], 0.044, 0.055, 1.56, gold)
  model.box([0.54, 8.39, -0.42], [1.11, 0.66, 0.08], flag.main)
  model.box([0.54, 8.39, -0.365], [0.29, 0.29, 0.06], gold, [0, 0, 0.78])
  model.at()
}

function buildBridge(model: Shapes, center: number, random: () => number) {
  for (let i = -11; i <= 11; i++) {
    const x = i * 0.4
    model.box([x, bridgeY(x) - 0.08, center], [0.382, 0.19, BRIDGE_HALF * 2 + random() * 0.08],
      ['#b77846', '#cc9354', '#d59c5d'][Math.floor(random() * 3)], [0, 0, -0.03 * x])
  }
  for (const side of [-1, 1]) {
    const z = center + side * BRIDGE_HALF
    for (let i = -2; i <= 2; i++) {
      const x = i * 1.92
      const y = bridgeY(x)
      model.box([x, y, z], [0.29, 1.95, 0.29], wood)
      model.box([x, y + 0.7, z], [0.34, 0.17, 0.34], band)
      model.box([x, y + 0.97, z], [0.34, 0.1, 0.34], '#e9b16a')
      if (i === 2) continue
      model.box([x + 0.96, bridgeY(x + 0.96) + 0.52, z], [1.95, 0.14, 0.17], wood, [0, 0, -0.03 * (x + 0.96)])
      model.box([x + 0.96, bridgeY(x + 0.96) - 0.27, z], [1.95, 0.36, 0.24], wood, [0, 0, -0.03 * (x + 0.96)])
    }
  }
}

function forest(random: () => number, removed: Set<number>) {
  const trees = new Shapes()
  const colors = ['#165b4c', '#1f704b', '#398345', '#458d46', '#6caa45']
  const leaves = ['#e68b24', '#f4b333', '#92b62f', '#b5ca3f']
  const rocks = ['#737784', '#7e8182', '#8e8996', '#68697a']
  function tree(x: number, z: number, type: string, r: number) {
    const y = elevation(x, z)
    const h = r * (3.1 + random() * 2.5)
    trees.at(x, y, z, random() * 6.28)
    if (type === 'rock') {
      trees.rock([0, 0.38 * r, 0], [1.18 * r, r * (0.75 + random()), r],
        rocks[Math.floor(random() * 4)], [random(), 0, random()])
    } else {
      trees.pillar([0, h * 0.31, 0], 0.11, r * 0.33, h * 0.79, wood, 6)
      if (type === 'pine') {
        const k = Math.floor(random() * 3)
        for (let i = 0; i < 3; i++) {
          trees.pillar([0, h * (0.45 + 0.2 * i), 0], 0, (1.45 - 0.25 * i) * r,
            h * 0.59, colors[k + i], 7, [0, i * 1.2, -0.035])
        }
      } else {
        const k = Math.floor(random() * 2) * 2
        trees.rock([0, h * 0.62, 0], [1.65 * r, 1.55 * r, 1.35 * r], leaves[k])
        trees.rock([0.32, h * 0.8, 0], [1.34 * r, 1.31 * r, 1.22 * r], leaves[k + 1])
      }
    }
  }
  for (const [id, p] of props.entries()) {
    if (p.type === 'mine') continue
    trees.hidden = removed.has(id)
    if (p.type === 'keep') buildKeep(trees, p.x, p.z)
    else tree(p.x, p.z, p.type, p.radius)
  }
  trees.hidden = false
  for (let i = 0; i < 710; i++) {
    const x = random() * 76 - 38
    const z = random() * 50 - 25
    if (Math.abs(x) < HALF_WIDTH && Math.abs(z) < HALF_DEPTH || Math.abs(x - river(z)) < 3) continue
    tree(x, z, random() < 0.27 ? 'rock' : 'pine', 0.88 + random() * 0.55)
  }
  trees.at()
  for (const z of BRIDGES) buildBridge(trees, z, random)
  return trees.mesh(new T.MeshLambertMaterial({ vertexColors: true }))
}

function meadow(random: () => number) {
  const detail = new Shapes()
  for (let i = 0; i < 1550; i++) {
    const x = random() * 60 - 30
    const z = random() * 38 - 19
    const y = elevation(x, z) + 0.026
    const shore = Math.abs(x - river(z)) - WATER_WIDTH
    if (shore < 0 || pathDistance(x, z) < 1.5 || (Math.abs(x) < 4.8 && onBridge(z, -0.1))) continue
    const tint = random() > 0.55 ? '#648e30' : '#c1d44e'
    detail.at(x, y, z, random() * 6)
    for (let j = -1; j <= 1; j++) {
      const dx = j * 0.087
      const h = (0.13 + random() * 0.22) * (shore < 1 ? 1.7 : 1)
      detail.triangle([dx - 0.05, 0, 0], [dx + 0.05, 0, 0], [2 * dx, h, 0.09], tint)
      if (i % 7 === 0) detail.rock([2 * dx, h, 0.09], [0.071, 0.056, 0.071], i % 2 ? '#fff0ce' : '#ffae18', [0, 0, 0], true)
    }
  }
  detail.at()
  for (let i = 0; i < 480; i++) {
    const z = random() * 42 - 21
    if (onBridge(z, -0.6)) continue
    const x = river(z) + (i % 2 ? -1 : 1) * (WATER_WIDTH + random() * 0.87 - 0.51)
    const r = 0.08 + random() ** 3 * 0.49
    detail.rock([x, -0.035, z], [r, r * 0.7, r * 0.77], i % 4 ? '#98968c' : '#6a7784', [0, i, 0])
  }
  const mesh = detail.mesh(new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide }))
  mesh.castShadow = false
  return mesh
}

function water(random: () => number, scene: T.Scene, dynamic: T.Scene) {
  const stream = new Shapes()
  for (let j = -56; j < 56; j++) {
    const z = j / 2
    const edge = (a: number, b: number): Vec => [river(a) + b, -0.135, a]
    const colors = ['#97e6ce', '#52caca', '#24a8bf', '#218bb2', '#228db8', '#24a8bf', '#52caca', '#97e6ce']
    for (let k = 0; k < colors.length; k++) {
      const left = (k - 4) * 0.625
      const right = left + 0.625
      const c = new T.Color(colors[k]).multiplyScalar(0.95 + 0.06 * Math.sin(z * 3))
      stream.triangle(edge(z, left), edge(z + 0.5, left), edge(z, right), c)
      stream.triangle(edge(z + 0.5, left), edge(z + 0.5, right), edge(z, right), c.multiplyScalar(1.05))
    }
  }
  const surface = stream.mesh(new T.MeshLambertMaterial({ vertexColors: true }))
  surface.castShadow = false
  scene.add(surface)
  const glints = new T.InstancedMesh(new T.BoxGeometry(1, 0.025, 0.05),
    new T.MeshBasicMaterial({ color: '#b7faf0', transparent: true, opacity: 0.71 }), 165)
  const seeds = Array.from({ length: glints.count }, () => [random() * 4 - 2, random() * 48, random() * 0.4 + 0.12])
  const matrix = new T.Matrix4()
  dynamic.add(glints)
  return (time: number) => {
    seeds.forEach(([dx, start, length], i) => {
      const z = (start + time * 0.65) % 48 - 24
      const size = length * (0.52 + Math.sin(start + time * 2.3) * 0.48)
      glints.setMatrixAt(i, matrix.makeScale(size, 1, 1).setPosition(river(z) + dx, -0.09, z))
    })
    glints.instanceMatrix.needsUpdate = true
  }
}

export function landscape(scene: T.Scene, dynamic: T.Scene) {
  const random = randomSource(1103)
  scene.add(terrain(random), meadow(random))
  scene.add(woodland(new Set()))
  return water(random, scene, dynamic)
}

export function woodland(removed: Set<number>) {
  const mesh = forest(randomSource(1717), removed)
  mesh.name = 'woodland'
  return mesh
}
