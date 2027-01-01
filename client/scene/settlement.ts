import * as T from 'three'
import {arena} from '../../shared/arenas.ts'
import { resources, remaining, ticks, plans, type Economy, type Kind } from '../../shared/economy.ts'
import type { Side } from '../../shared/protocol.ts'
import { banners, gold, iron, Shapes, steel } from './shapes.ts'
import { buildKeep, groundY } from './landscape.ts'
import { Raster } from './software.ts'

type Model = Kind | 'mine'
const oak = '#88502c', dark = '#432b29', sand = '#edcd90', slate = '#666275'
const sizes = { barracks: 7.4, tower: 7.6, academy: 7.8, workshop: 7.2, house: 4.8, mill: 5.6, forge: 6, market: 5.6, keep: 11.8, mine: 5.8 }

function model(kind: Model, side: Side, stage: number) {
  const m = new Shapes()
  const flag = banners[side]
  const r = kind === 'mine' ? 1.65 : plans[kind].radius
  if (kind === 'mine') {
    m.pillar([0, 0.11, 0], 1.55, 1.84, 0.42, '#745c48', 10)
    for (let i = -1; i <= 1; i++) {
      m.rock([i * 0.94, 0.83, -0.2], [1.04, i ? 1.24 : 1.8, 1.29], i ? '#736d75' : '#969093', [0.22, i, 0])
      m.rock([i * 0.86, i ? 1.85 : 2.46, -0.07], [0.54, 0.6, 0.6], '#e29c25', [0, 0, -i * 0.5], true)
      m.rock([i * 0.84 + 0.19, i ? 2.15 : 2.7, 0.14], [0.34, 0.49, 0.4], '#ffe262', [0, 0, i * 0.3], true)
    }
    m.box([0, 0.82, 1.12], [1.51, 1.26, 0.16], '#241c28')
    for (const i of [-1, 1]) {
      m.box([i * 0.73, 0.79, 1.26], [0.23, 1.52, 0.28], oak, [0, 0, i * 0.1])
      m.box([i * 0.37, 0.21, 1.56], [0.09, 0.12, 1.26], steel)
      m.box([i * 0.72, 0.97, 1.46], [0.17, 0.31, 0.17], '#ffce4d')
    }
    m.box([0, 1.59, 1.22], [2, 0.33, 0.37], '#a96839')
    for (let i = 0; i < 3; i++) m.box([0, 0.13, 1.46 + i * 0.32], [1.1, 0.12, 0.18], oak)
    return m.mesh()
  }
  if (kind === 'keep' && stage === 3) {
    buildKeep(m, 0, 0, side)
    return m.mesh()
  }
  m.at(0, 0, 0, side ? -0.28 : 0.68)
  m.pillar([0, 0.08, 0], r, r + 0.12, 0.5, '#827969', 10)
  const w = r * 0.7
  if (stage < 3) {
    const h = 0.44 + stage * r * 0.5
    m.box([0, 0.32, 0], [w * 2, 0.22, w * 2], '#c59863')
    if (stage > 0) m.box([0, h / 2, 0], [w * 1.85, h, w * 1.85], sand)
    for (const s of [-1, 1]) {
      for (const t of [-1, 1]) {
        m.box([s * w, 0.54 + h / 2, t * w], [0.13, h + 1, 0.13], oak)
        m.box([s * w, h * 0.5, t * w], [0.21, 0.12, 0.21], gold)
      }
      m.box([0, h, s * w], [2 * w + 0.3, 0.17, 0.16], dark)
      m.box([s * w, h + 0.12, 0], [0.32, 0.12, 2 * w + 0.42], '#d1995a')
      m.box([0, h * 0.65, s * (w + 0.05)], [Math.hypot(2 * w, h), 0.13, 0.12], oak, [0, 0, Math.atan2(h, 2 * w)])
    }
    m.box([w, h + 0.7, w], [0.55, 0.46, 0.11], flag.main)
    return m.mesh()
  }
  if (kind === 'tower' || kind === 'academy') {
    const magic = kind === 'academy'
    const r = magic ? 1.45 : 1.03
    m.pillar([0, 1.31, 0], r * 0.78, r, 2.6, magic ? sand : '#918896', 8)
    for (let i = 0; i < 8; i++) {
      const a = Math.PI / 4 * i
      m.box([Math.sin(a) * r * 0.86, 1.76, Math.cos(a) * r * 0.86], [0.17, 0.65, 0.12], i % 2 ? gold : dark, [0, a, 0])
      if (!magic) m.box([Math.sin(a), 3.17, Math.cos(a)], [0.52, 0.63, 0.43], '#d8c2a2', [0, a, 0])
    }
    for (const y of [0.46, 2.35, 2.85]) m.pillar([0, y, 0], r * 1.15, r * 1.1, 0.19, y === 2.35 ? flag.main : slate, 8)
    m.pillar([0, 2.63, 0], r * 1.13, r * 1.04, 0.37, flag.main, 8)
    if (magic) {
      m.pillar([0, 3.52, 0], 0.18, 1.66, 1.4, '#7244b9', 8)
      m.pillar([0, 4.18, 0], 0.34, 0.36, 0.22, gold, 8)
      m.rock([0, 4.7, 0], [0.35, 0.65, 0.35], '#64f7ff', [0, 0, 0], true)
      for (const x of [-1.26, 1.26]) {
        m.pillar([x, 1.1, 0.67], 0.54, 0.55, 2.1, sand)
        m.pillar([x, 2.67, 0.67], 0.03, 0.7, 1.22, flag.main)
      }
    } else {
      m.pillar([0, 3.7, 0], 0.07, 0.07, 1.8, oak)
      m.box([0.47, 4.19, 0], [0.91, 0.57, 0.08], flag.main)
      m.box([0.4, 4.19, 0.045], [0.27, 0.27, 0.04], gold, [0, 0, 0.78])
    }
    m.box([0, 0.89, r * 0.87], [0.73, 1.27, 0.3], dark)
    return m.mesh()
  }
  if (kind === 'barracks' || kind === 'workshop') {
    const smith = kind === 'workshop'
    m.box([0, 1.27, 0], [3.25, 2.33, 2.75], smith ? oak : '#ae9c8b')
    m.box([0, 1.01, 1.39], [1.54, 1.63, 0.16], dark)
    for (const side of [-1, 1]) {
      m.box([0, 2.79, side * 0.77], [3.66, 0.28, 1.92], smith ? '#9f492b' : flag.main, [side * 0.54, 0, 0])
      m.box([side * 1.44, 1.38, 1.42], [0.34, 2.6, 0.35], smith ? gold : slate)
      if (!smith) {
        m.box([side * 1.04, 1.59, 1.48], [0.38, 1.31, 0.1], flag.main)
        m.box([0, 2.26, 1.54], [0.13, 1.39, 0.16], steel, [0, 0, side * 0.77])
        m.box([side * 0.35, 1.94, 1.58], [0.46, 0.095, 0.12], gold, [0, 0, side * 0.77])
      } else {
        m.pillar([side * 1.68, 1.02, 0.2], 0.82, 0.82, 0.29, iron, 12, [0, 0, 1.57])
        m.pillar([side * 1.87, 1.02, 0.2], 0.43, 0.43, 0.15, gold, 8, [0, 0, 1.57])
        m.box([side * 0.95, 3.1, -0.55], [0.52, side > 0 ? 2.6 : 1.8, 0.56], slate)
      }
    }
    m.box([0, 3.29, 0], [3.79, 0.18, 0.2], gold)
    if (!smith) {
      m.pillar([-1.36, 3.69, 0], 0.07, 0.07, 1.76, dark)
      m.box([-0.87, 4.17, 0], [0.98, 0.62, 0.08], flag.main)
      m.box([-0.88, 4.17, 0.05], [0.28, 0.28, 0.04], gold, [0, 0, 0.78])
    } else {
      for (let i = 0; i < 3; i++) m.rock([i * 0.44 - 0.5, i === 1 ? 0.82 : 0.48, 1.54], [0.36, 0.34, 0.38], slate)
    }
    return m.mesh()
  }
  const market = kind === 'market'
  if (!market) {
    m.box([0, 1.17, 0], [1.95 * w, 1.8, 1.52 * w], kind === 'forge' ? '#888490' : sand)
    m.box([0, 0.93, 0.8 * w], [0.67, 1.24, 0.13], dark)
    m.box([0, 0.91, 0.87 * w], [0.47, 1.14, 0.1], kind === 'forge' ? '#ff8629' : oak)
    m.box([0.14, 0.9, w * 0.94], [0.1, 0.1, 0.1], gold)
  }
  for (const sign of [-1, 1]) {
    for (const s of [-1, 1]) {
      m.box([sign * w * 0.96, 1.15, s * w * 0.76], [0.16, 1.87, 0.16], oak)
      if (!market) m.box([sign * w * 0.99, 1.29, s * w * 0.33], [0.12, 0.48, 0.38], '#ffb640')
    }
    m.box([0, 1.93, sign * w * 0.77], [2.15 * w, 0.18, 0.23], dark)
    if (!market) {
      m.box([sign * 0.64 * w, 1.22, w * 0.8], [0.27, 0.47, 0.12], '#744026')
      m.box([sign * 0.64 * w, 1.25, w * 0.84], [0.17, 0.29, 0.12], '#ffdd78')
    }
    for (let i = -2; i <= 2; i++) {
      const tint = market && i % 2 === 0 ? '#fff2c4' : sign > 0 ? flag.main : flag.dark
      m.box([i * w * 0.47, 2.31, sign * w * 0.51], [w * 0.48, 0.18, 1.27 * w], tint, [sign * 0.59, 0, 0])
    }
  }
  m.box([0, 2.36 + 0.33 * w, 0], [w * 2.47, 0.13, 0.15], gold)
  if (market) {
    m.box([0, 0.6, w * 0.61], [2.12 * w, 0.59, 0.6], oak)
    for (let i = -2; i <= 2; i++)
      m.rock([i * w * 0.39, 0.97, w * 0.65], [0.24, 0.18, 0.23], [gold, '#ba4627', '#4e9f48'][Math.abs(i)])
  } else if (kind === 'mill') {
    for (let i = 0; i < 3; i++) {
      m.pillar([-w * 0.79 - (i % 2) * 0.39, 0.51 + (i === 2 ? 0.37 : 0), w * 0.84],
        0.22, 0.22, 1.51, '#b37136', 8, [1.57, 0, 0])
    }
    m.pillar([w, 1.5, w * 0.92], 0.56, 0.56, 0.16, steel, 12, [1.57, 0, 0])
    for (let i = 0; i < 6; i++) m.box([w, 1.5, w * 0.92], [1.26, 0.15, 0.1], steel, [0, 0, i * Math.PI / 6])
    m.rock([w, 1.5, w + 0.04], [0.19, 0.19, 0.14], iron)
  } else if (kind === 'forge') {
    m.box([-w * 0.62, 2.34, -0.28], [0.62, 2.66, 0.65], '#5c5161')
    m.box([-w * 0.62, 3.7, -0.28], [0.8, 0.23, 0.84], slate)
    m.box([-w * 0.62, 3.79, -0.28], [0.48, 0.12, 0.44], '#fe7826')
    m.pillar([w, 0.56, w], 0.28, 0.43, 0.69, dark)
    m.box([w, 1, w], [0.98, 0.23, 0.44], iron)
  } else {
    m.box([-0.64, 2.5, -0.25], [0.34, 1.3, 0.34], slate)
    m.box([-0.64, 3.15, -0.25], [0.46, 0.18, 0.46], dark)
  }
  return m.mesh()
}

export type Feature = { mesh: ReturnType<typeof model>; image: HTMLCanvasElement; width: number }
const sprites = new Map<string, HTMLCanvasElement>()
export function picture(kind: Model, side: Side, stage = 3) {
  const key = [kind, side, stage].join()
  const cached = sprites.get(key)
  if (cached) return cached
  const mesh = model(kind, side, stage)
  const width = sizes[kind]
  const image = new Raster(320, 320, Math.PI * 0.281, 0.238, 320 / width, 222)
  image.draw(mesh)
  const canvas = image.canvas()
  sprites.set(key, canvas)
  mesh.geometry.dispose()
  mesh.material.dispose()
  return canvas
}

export class Settlement {
  features: Feature[] = []
  private signature = ''
  update(scene: T.Scene, eco: Economy, software: boolean) {
    const list: { kind: Model; side: Side; stage: number; x: number; z: number }[] = []
    for (const n of resources(eco.mapId).nodes) if (n.type === 'gold' && remaining(eco, n.id)) list.push({ kind: 'mine', side: 0, stage: 3, x: n.x, z: n.z })
    for (const b of eco.buildings) if (b.id >= 2) {
      list.push({ kind: b.kind, side: b.side, stage: Math.floor(3 * b.built / ticks(b.kind)), x: b.x, z: b.z })
    }
    const key = JSON.stringify(list)
    if (key === this.signature) return
    this.signature = key
    for (const { mesh } of this.features) {
      scene.remove(mesh)
      mesh.geometry.dispose()
      mesh.material.dispose()
    }
    this.features = list.map(({ kind, side, stage, x, z }) => {
      const mesh = model(kind, side, stage)
      mesh.position.set(x, groundY(arena(eco.mapId),x, z), z)
      scene.add(mesh)
      return { mesh, image: software ? picture(kind, side, stage) : document.createElement('canvas'), width: sizes[kind] }
    })
  }
}

export const modelWidth = (kind: Kind) => sizes[kind]
