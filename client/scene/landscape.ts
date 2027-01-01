import * as T from 'three'
import { BRIDGE_HALF, randomSource, clamp } from '../../shared/map.ts'
import type { Arena } from '../../shared/arenas.ts'
import { Shapes, banners, gold, type Vec } from './shapes.ts'

const wood = '#74422b'
const band = '#484052'

export function groundY(map: Arena, x: number, z: number) {
  const {height:elevation,onBridge} = map
  const h = elevation(x, z)
  if (onBridge(z) && Math.abs(x) < 4.6) return Math.max(h, bridgeY(x))
  return h
}

function bridgeY(x: number) {
  return 0.36 - 0.015 * x * x
}

function terrain(map: Arena, random: () => number) {
  const {height:elevation, trail:pathDistance, palette, width:HALF_WIDTH, depth:HALF_DEPTH} = map
  const land = new Shapes()
  const a = new T.Color(palette[0])
  const b = new T.Color(palette[1])
  const shade = new T.Color(palette[2])
  const path = new T.Color(palette[3])
  const c = new T.Color()
  function patch(p: Vec, q: Vec, r: Vec) {
    const x = (p[0] + q[0] + r[0]) / 3
    const z = (p[2] + q[2] + r[2]) / 3
    const d = map.water(z) ? map.shore(x,z) : 12
    const field = 0.53 + 0.25 * Math.cos(x * 0.68 + z * 0.35) + 0.19 * Math.sin(z * 0.95 - x * 0.2)
    c.copy(a).lerp(b, field * 0.82)
    const edge = Math.max(Math.abs(x) - HALF_WIDTH + 8, Math.abs(z) - HALF_DEPTH + 6)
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
  const density = map.id === 'ford' ? 2 : 1.5
  let row: Vec[] = []
  for (let j = -sizeZ * density; j <= sizeZ * density; j++) {
    const prev = row
    row = []
    for (let i = -sizeX * density; i <= sizeX * density; i++) {
      const x = i / density + (random() - 0.5) * 0.27
      const z = j / density + (random() - 0.5) * 0.27
      const d = map.water(z) ? map.shore(x,z) : 12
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

function outpost(t:Shapes) {
  const canvas = '#32b9af', trim = '#ffda89', canvasLight = '#ffedc1'
  t.pillar([0,0.21,0],1.8,1.92,0.42,'#735339',10)
  for (const i of [-1,1]) for (const j of [-1,1]) t.pillar([1.17*i,1.29,j],0.1,0.12,2,wood,6)
  for(let i=-3;i<=3;i++) for(const sign of [-1,1]) {
    const tint = i%2 ? canvas : canvasLight
    t.box([i*0.43,2.58,0.66*sign],[0.44,0.13,1.58],tint,[sign*0.51,0,0])
    t.box([i*0.43,2.12,1.32*sign],[0.43,0.35,0.12],tint)
  }
  t.box([0,0.78,1.1],[2.5,0.73,0.6],wood)
  t.box([0,1.14,1.1],[2.65,0.1,0.75],trim)
  for (const i of [-1,0,1]) t.rock([i*0.63,1.35,1.1],[0.24,0.26,0.24],i?gold:canvas)
  t.pillar([-1.16,3.33,0],0.045,0.05,1.7,wood)
  t.box([-0.7,3.81,0],[0.96,0.58,0.08],canvas)
  t.rock([-0.7,3.81,0.04],[0.18,0.22,0.06],trim)
  t.at()
}

function forest(map:Arena, random: () => number, removed: Set<number>) {
  const {height:elevation, props, bridges:BRIDGES, width:HALF_WIDTH, depth:HALF_DEPTH} = map
  const trees = new Shapes()
  const colors = ['#165b4c', '#1f704b', '#398345', '#458d46', '#6caa45']
  const leaves = ['#e68b24', '#f4b333', '#92b62f', '#b5ca3f']
  if(map.id === 'ash') {
    colors.splice(0,5,'#572c46','#76313a','#a23d34','#c05635','#ea803e')
    leaves.splice(0,4,'#d96419','#ffb433','#be4540','#e26441')
  } else if(map.id === 'lake') {
    colors.splice(0,5,'#135266','#207778','#33857a','#55a891','#86ceb6')
    leaves.splice(0,4,'#81b5aa','#ade7ca','#64bfbf','#89c6c8')
  } else if(map.id === 'winds') {
    leaves.splice(0,4,'#da7c17','#ffca45','#b89019','#d7aa23')
  }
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
    if (p.type === 'post') {
      trees.at(p.x,elevation(p.x,p.z),p.z,0.22)
      outpost(trees)
    } else if (p.type === 'keep') buildKeep(trees, p.x, p.z)
    else tree(p.x, p.z, p.type, p.radius)
  }
  trees.hidden = false
  for (let i = 0; i < 710; i++) {
    const x = (random()*2-1)*(HALF_WIDTH+8)
    const z = (random()*2-1)*(HALF_DEPTH+6)
    if (Math.abs(x) < HALF_WIDTH && Math.abs(z) < HALF_DEPTH || map.shore(x,z) < 0.8) continue
    tree(x, z, random() < 0.27 ? 'rock' : 'pine', 0.88 + random() * 0.55)
  }
  trees.at()
  for (const z of BRIDGES) buildBridge(trees, z, random)
  return trees.mesh(new T.MeshLambertMaterial({ vertexColors: true }))
}

function meadow(map:Arena,random: () => number) {
  const {height:elevation, trail:pathDistance, onBridge, channel:river} = map
  const detail = new Shapes()
  for (let i = 0; i < 1550; i++) {
    const x = (random()*2-1)*map.width
    const z = (random()*2-1)*map.depth
    const y = elevation(x, z) + 0.026
    const shore = map.water(z) ? map.shore(x,z) : 12
    if (shore < 0 || pathDistance(x, z) < 1.5 || (Math.abs(x) < 4.8 && onBridge(z, -0.1))) continue
    const tint = map.id==='ash' ? (random()>0.55?'#993944':'#f1a134') : random() > 0.55 ? '#648e30' : '#c1d44e'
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
    const z = (random()*2-1)*(map.depth+2)
    if (!map.water(z) || onBridge(z, -0.6)) continue
    const x = river(z) + (i % 2 ? -1 : 1) * (map.water(z) + random() * 0.87 - 0.51)
    const r = 0.08 + random() ** 3 * 0.49
    detail.rock([x, -0.035, z], [r, r * 0.7, r * 0.77], i % 4 ? '#98968c' : '#6a7784', [0, i, 0])
  }
  const mesh = detail.mesh(new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide }))
  mesh.castShadow = false
  return mesh
}

function water(map:Arena,random: () => number, scene: T.Scene, dynamic: T.Scene) {
  const river = map.channel, length = map.depth * 2+10
  const stream = new Shapes()
  for (let j = -length-8; j < length+8; j++) {
    const z = j / 2
    if (!map.water(z) && !map.water(z+0.5)) continue
    const edge = (a: number, b: number): Vec => [river(a) + b * (map.water(a)+0.3)/2.5, -0.135, a]
    const colors = ['#97e6ce', '#52caca', '#24a8bf', '#218bb2', '#228db8', '#24a8bf', '#52caca', '#97e6ce']
    for (let k = 0; k < colors.length; k++) {
      const left = (k - 4) * 0.625
      const right = left + 0.625
      const c = new T.Color(colors[k]).lerp(new T.Color(map.palette[4]),map.id === 'ford' ? 0 : 0.52).multiplyScalar(0.95 + 0.06 * Math.sin(z * 3))
      stream.triangle(edge(z, left), edge(z + 0.5, left), edge(z, right), c)
      stream.triangle(edge(z + 0.5, left), edge(z + 0.5, right), edge(z, right), c.multiplyScalar(1.05))
    }
  }
  const surface = stream.mesh(new T.MeshLambertMaterial({ vertexColors: true }))
  surface.castShadow = false
  scene.add(surface)
  const glints = new T.InstancedMesh(new T.BoxGeometry(1, 0.025, 0.05),
    new T.MeshBasicMaterial({ color: '#b7faf0', transparent: true, opacity: 0.71 }), 165)
  const seeds = Array.from({ length: glints.count }, () => [random() * 4 - 2, random() * length, random() * 0.4 + 0.12])
  const matrix = new T.Matrix4()
  dynamic.add(glints)
  return (time: number) => {
    seeds.forEach(([dx, start, glintLength], i) => {
      const z = (start + time * 0.65) % length - length/2
      const size = glintLength * (0.52 + Math.sin(start + time * 2.3) * 0.48)
      glints.setMatrixAt(i, matrix.makeScale(map.water(z) ? size:0, 1, 1).setPosition(river(z) + dx*map.water(z)/2.2, -0.09, z))
    })
    glints.instanceMatrix.needsUpdate = true
  }
}

export function landscape(map:Arena, scene: T.Scene, dynamic: T.Scene) {
  const random = randomSource(1103)
  scene.add(terrain(map,random), meadow(map,random))
  scene.add(woodland(map,new Set()))
  return water(map,random, scene, dynamic)
}

export function woodland(map:Arena,removed: Set<number>) {
  const mesh = forest(map,randomSource(1717), removed)
  mesh.name = 'woodland'
  return mesh
}
