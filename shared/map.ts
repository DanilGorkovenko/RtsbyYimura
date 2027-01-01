import type { Point, Role, Side, Soldier } from './protocol.ts'

export const HALF_WIDTH = 30
export const HALF_DEPTH = 19
export const WATER_WIDTH = 2.2
export const BRIDGES = [-11, 0, 11]
export const BRIDGE_HALF = 2.35
export const BASE_X = 18
export const MAP_NAME = 'Янтарный брод'
export const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max))
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z)

export function river(z: number) {
  return 1.6 * Math.sin(z * Math.PI / 11) + 0.48 * Math.sin(z * Math.PI / 5.5)
}

export function onBridge(z: number, padding = 0) {
  return BRIDGES.some(center => Math.abs(z - center) <= BRIDGE_HALF - padding)
}

// Low, gently sloped banks flatten under the bridges and the two forts.
export function elevation(x: number, z: number) {
  const shore = Math.abs(x - river(z)) - WATER_WIDTH
  const meadow = 0.16 + 0.12 * Math.cos(x * 0.49) * Math.cos(z * 0.64)
    + 0.09 * Math.sin(0.57 * z) * Math.sin(0.44 * x)
  const ridge = Math.max(0, Math.abs(z) - 14, Math.abs(x) - 25)
  return Math.min(1, Math.max(0, shore) / 3) * meadow + ridge * ridge * 0.024
}

export function randomSource(seed: number) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

export type Prop = Point & { radius: number; type: 'pine' | 'birch' | 'rock' | 'keep' | 'mine' | 'post' }

function createProps() {
  const props: Prop[] = []
  const random = randomSource(8191)
  function pair(type: Prop['type'], x: number, z: number, radius: number) {
    props.push({ x, z, radius, type }, { x: -x, z: -z, radius, type })
  }
  pair('keep', BASE_X, 0, 3.15)
  pair('mine', -19, -9, 1.65)
  pair('mine', -7, 13.5, 1.65)
  // Rotational symmetry gives both armies the same paths to the crossings.
  for (const [cx, cz, spread, count] of [
    [7.7, -5.9, 2.3, 9], [9, 6.7, 2.35, 10], [16, -8.8, 3.2, 15],
    [17, 7.9, 2.65, 13], [23, -4, 3.2, 16], [24, 4, 3.2, 16],
    [12, 15, 3.5, 18], [6.5, -15.6, 2.35, 11], [22, -14, 3.6, 17],
    [24, 15, 4.6, 22], [15, -17.3, 2.9, 13], [29, -9, 3, 14],
    [29, 8, 3.3, 15], [29.4, 0, 2.7, 11], [5, 17.5, 2.3, 11]
  ]) {
    for (let i = 0; i < count * 3; i++) {
      const angle = random() * Math.PI * 2
      const r = random() ** 0.55 * spread
      const x = cx + Math.cos(angle) * r
      const z = cz + Math.sin(angle) * r
      const kind = random()
      const type = kind < 0.24 ? 'rock' : kind < 0.44 ? 'birch' : 'pine'
      const radius = type === 'rock' ? 0.56 + random() * 0.8 : 0.52 + random() * 0.38
      if (x - river(z) < WATER_WIDTH + radius + 0.7) continue
      if (x > 7.4 && x < 13.2 && Math.abs(z) < 5.8) continue
      // Keep a clear building apron around each base and two expansion sites.
      const mirroredZ = x < 0 ? z : -z
      if (x > 11.7 && x < 22.5 && mirroredZ > -10 && mirroredZ < 10.5) continue
      if (x > 6.2 && x < 16 && mirroredZ > -10 && mirroredZ < -3.8) continue
      if (x > 6 && x < 19 && mirroredZ > 9 && mirroredZ < 17.7) continue
      if (x > 20 && x < 25 && Math.abs(z) < 5.3) continue
      if (props.some(p => Math.hypot(p.x - x, p.z - z) < (p.radius + radius) * 0.93)) continue
      pair(type, x, z, radius)
    }
  }
  for (const [x, z] of [[-14, 7.6], [-15.6, 7.3], [-12.5, 7.1], [-12, 8.8], [-16.8, 8.5], [-10.5, 8.5]]) {
    if (props.every(p => distance(p, {x,z}) > p.radius + 0.85)) pair('pine', x, z, 0.77)
  }
  return props
}

export const props = createProps()

export function startingUnits(base = BASE_X): Soldier[] {
  const army: Soldier[] = []
  const rows: Role[][] = [['guard', 'captain', 'guard'], ['archer', 'guard', 'archer']]
  for (const side of [0, 1] as Side[]) {
    const sign = side === 0 ? -1 : 1
    rows.forEach((row, rank) => row.forEach((role, file) => {
      army.push({ id: army.length, side, role, x: sign * (base - 9 + 2.6 * rank), z: (file - 1) * 2.95 })
    }))
  }
  for (const side of [0, 1] as Side[]) {
    for (const z of [-2.2, 0, 2.2]) {
      army.push({ id: army.length, side, role: 'worker', x: (side ? 1 : -1) * (base - 4.3), z })
    }
  }
  return army
}
