import type { Kind } from './economy.ts'
import type { Point, Role, Side } from './protocol.ts'
import stats from './units.json' with { type: 'json' }

export const troops: Partial<Record<Kind, Role[]>> = {
  keep: ['worker'], barracks: ['guard', 'archer', 'knight', 'captain'],
  academy: ['mage', 'healer'], workshop: ['siege', 'scout']
}
export type Target = { type: 'unit' | 'building'; id: number }
export type Order = { mode: 'attack'; enemy: Target } | { mode: 'hold' } |
  { mode: 'follow'; ally: number } | { mode: 'assault' | 'patrol'; to: Point; from: Point }
export type Vitals = {
  hp: number; mana: number; ready: number; struck: number
  order?: Order; focus?: Target; angle?: number; swing?: number; down?: number
  casting?: number; summonReady?: number; expires?: number
  slow?: number; poison?: number; stun?: number; silence?: number; curse?: number
}
export type Missile = {
  role: Role | 'tower'; side: Side; from: Point; to: Point; aim: Target
  start: number; end: number; power: number; critical: boolean
}
export type Effect = Point & {
  tick: number; side: Side; value: number; kind: 'hit' | 'critical' | 'heal' | 'miss' | 'fall' | 'ruin' | 'frost' | 'rock'
}
export type Battle = {
  tick: number; shots: Missile[]; effects: Effect[]; losses: [number, number]; razed: [number, number]
  winner?: Side | 'draw'
}
export const newBattle = (): Battle => ({ tick: 0, shots: [], effects: [], losses: [0, 0], razed: [0, 0] })
export const vitals = (role: Role): Vitals => ({
  hp: stats[role].hp, mana: stats[role].mana, ready: 0, struck: -1000
})
export const attackNames = { normal: 'Обычная', pierce: 'Колющая', magic: 'Магическая', siege: 'Осадная', heroic: 'Героическая', universal: 'Универсальная' }
export const armorNames = { none: 'Без брони', light: 'Лёгкая', medium: 'Средняя', heavy: 'Тяжёлая', fortified: 'Укреплённая', heroic: 'Героическая' }
const armorIndex = Object.keys(armorNames)
const damage: Record<string, number[]> = {
  normal: [1, 1, 1.3, 1, 0.65, 0.9],
  pierce: [1.3, 1.45, 0.85, 0.65, 0.4, 0.8],
  magic: [1, 1.15, 0.85, 1.45, 0.55, 0.8],
  siege: [0.9, 0.65, 0.85, 0.85, 2, 0.55],
  heroic: [1.1, 1.1, 1.1, 1.1, 0.85, 1],
  universal: [1, 1, 1, 1, 1, 1]
}
export function powerAgainst(power: number, attack: string, defender?: Role) {
  if (attack === 'universal') return power
  const target = defender && stats[defender]
  const modifier = damage[attack][armorIndex.indexOf(target ? target.armor : 'fortified')]
  const defense = target ? target.defense : 2
  const resistance = target && attack === 'magic' ? target.resist : 0
  return Math.max(1, Math.round(power * modifier * (1 - resistance / 100) / (1 + 0.06 * defense)))
}
export const alive = (u: { hp?: number }) => u.hp !== 0
export const point = (p: Point) => ({ x: p.x, z: p.z })
