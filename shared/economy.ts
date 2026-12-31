import plans from './buildings.json' with { type: 'json' }
import { BASE_X, HALF_DEPTH, HALF_WIDTH, WATER_WIDTH, distance, props, river } from './map.ts'
import { STEP_MS, UNIT_RADIUS, type Point, type Role, type Side, type Faction } from './protocol.ts'

export { plans }
export type Kind = keyof typeof plans
export type Resource = 'gold' | 'wood'
export type Stock = Record<Resource, number>
export type Structure = Point & {
  id: number; kind: Kind; side: Side; hp: number; built: number
  queue: number; training: number; recruits?: Role[]; ready?: number
}
export type Job = { task: 'gather' | 'build' | 'repair'; id: number; elapsed: number }
export type Cargo = { type: Resource; count: number }
export type Economy = {
  stocks: [Stock, Stock]; buildings: Structure[]; left: Record<number, number>; nextBuilding: number
}
export const ticks = (kind: Kind) => plans[kind].seconds * 1000 / STEP_MS
export const complete = (b: Structure) => b.built >= ticks(b.kind)
export const radius = (b: Structure) => plans[b.kind].radius
export const snapped = (p: Point) => ({ x: Math.round(p.x * 2) / 2, z: Math.round(p.z * 2) / 2 })
export const upkeep = (used: number) => used <= 50 ? 100 : used <= 80 ? 70 : 40
export const nodes = props.flatMap((p, id) => {
  if (p.type === 'keep' || p.type === 'rock') return []
  const type: Resource = p.type === 'mine' ? 'gold' : 'wood'
  return [{ ...p, id, type, amount: type === 'gold' ? 3500 : 120 }]
})
export const byNode = new Map(nodes.map(n => [n.id, n]))
export const remaining = (eco: Economy, id: number) => eco.left[id] ?? byNode.get(id)?.amount ?? 0

export function initialEconomy(): Economy {
  return {
    stocks: [{ gold: 320, wood: 180 }, { gold: 320, wood: 180 }],
    buildings: ([0, 1] as Side[]).map(side => ({
      id: side, kind: 'keep', side, x: side ? BASE_X : -BASE_X, z: 0,
      hp: 750, built: ticks('keep'), training: 0, queue: 0
    })),
    left: {}, nextBuilding: 2
  }
}

export function supply(eco: Economy, units: { side: Faction; hp?: number; casting?: number; hero?: { revival?: number } }[], side: Side) {
  const used = units.filter(u => u.side === side && u.hp !== 0).length
  let limit = 0, pending = units.filter(u => u.side === side && (u.hp !== 0 && u.casting || u.hero?.revival)).length
  for (const b of eco.buildings) {
    if (!b.hp || b.side !== side || !complete(b)) continue
    limit += plans[b.kind].supply
    pending += b.queue
  }
  return { used, limit: Math.min(100, limit), pending, rate: upkeep(used) }
}

export function placement(eco: Economy, units: (Point & { hp?: number })[], side: Side, kind: Kind, p: Point) {
  const spec = plans[kind]
  const r = spec.radius
  if (Math.abs(p.x) + r > HALF_WIDTH - 1 || Math.abs(p.z) + r > HALF_DEPTH - 1) return 'За границей карты'
  if (Math.abs(p.x - river(p.z)) < WATER_WIDTH + r + 1 || Math.abs(p.x) < 4.6 + r) return 'Оставьте свободным проход к мосту'
  if (eco.buildings.some(b => distance(p, b) < radius(b) + r + 1.2)) return 'Слишком близко к зданию'
  if (props.some((o, id) => eco.left[id] !== 0 && distance(o, p) < r + o.radius + 0.35)) return 'Мешает дерево, скала или шахта'
  if (units.some(u => u.hp !== 0 && distance(u, p) < r + UNIT_RADIUS + 0.12)) return 'На участке стоит отряд'
  const stock = eco.stocks[side]
  if (stock.gold < spec.gold || stock.wood < spec.wood) return 'Не хватает ресурсов'
  return ''
}
