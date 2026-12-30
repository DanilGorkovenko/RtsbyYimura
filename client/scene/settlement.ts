import * as T from 'three'
import { nodes, remaining, ticks, plans, type Economy, type Kind } from '../../shared/economy.ts'
import type { Side } from '../../shared/protocol.ts'
import { banners, gold, iron, Shapes, steel } from './shapes.ts'
import { buildKeep, groundY } from './landscape.ts'
import { Raster } from './software.ts'

type Model = Kind | 'mine'
const oak = '#88502c', dark = '#432b29', sand = '#edcd90', slate = '#666275'
const sizes = { house: 4.8, mill: 5.6, forge: 6, market: 5.6, keep: 11.8, mine: 5.8 }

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
    for (const n of nodes) if (n.type === 'gold' && remaining(eco, n.id)) list.push({ kind: 'mine', side: 0, stage: 3, x: n.x, z: n.z })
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
      mesh.position.set(x, groundY(x, z), z)
      scene.add(mesh)
      return { mesh, image: software ? picture(kind, side, stage) : document.createElement('canvas'), width: sizes[kind] }
    })
  }
}

export const modelWidth = (kind: Kind) => sizes[kind]
