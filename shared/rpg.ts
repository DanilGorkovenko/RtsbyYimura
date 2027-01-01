import heroes from './heroes.json' with { type: 'json' }
import spells from './spells.json' with { type: 'json' }
import items from './items.json' with { type: 'json' }
import camps from './camps.json' with { type: 'json' }
import stats from './units.json' with { type: 'json' }
import type { Point, Position, Role } from './protocol.ts'

export { heroes, spells, items, camps }
export type Champion = keyof typeof heroes
export type Item = keyof typeof items
export type Monster = keyof typeof camps
export type GroundItem = Point & { id: number; item: Item }
export type Hero = {
  level: number; xp: number; points: number; ranks: number[]; cooldowns: number[]
  bag: Item[]; revival?: number
}
export type Adventure = {
  hero?: Hero; camp?: number; anchor?: Point; retreat?: boolean; alerted?: number
  ward?: number; wardEnd?: number; fury?: number; veil?: number; ambush?: number; poisonBy?: number
}
export type HeroAction =
  | { type: 'hireHero'; role: Champion }
  | { type: 'revive'; hero: number }
  | { type: 'learn' | 'cast'; hero: number; slot: number; target?: Point }
  | { type: 'contract'; hero: number; role: import('./arenas.ts').Mercenary }
  | { type: 'buy'; hero: number; item: Item }
  | { type: 'use' | 'drop' | 'sell'; hero: number; slot: number }
  | { type: 'give'; hero: number; slot: number; recipient: number }
  | { type: 'loot'; hero: number; drop: number }
export const champions = Object.keys(heroes) as Champion[]
export const rarities = ['Обычный', 'Необычный', 'Редкий', 'Эпический', 'Легендарный']
export const tints = ['#d2e1ea', '#92e588', '#6ac8ff', '#d59bff', '#ffb447']
export const campColor = ['#a3f678', '#ffdd58', '#ff7b64', '#e5a2ff']
export const campNames = ['Лёгкий', 'Средний', 'Тяжёлый', 'Босс']
export const attributes = ['Сила', 'Ловкость', 'Интеллект']
export const skill = (role: Role, slot: number) => spells[heroes[role as Champion].skills[slot] as keyof typeof spells]
export const threshold = (level: number) => 100 + (level - 1) * 40
export const reviveCost = (level: number) => 50 + level * 15
export const blankHero = (): Hero => ({ level: 1, xp: 0, points: 1, ranks: [0,0,0,0], cooldowns: [0,0,0,0], bag: [] })
export const isHero = (role: unknown): role is Champion => typeof role === 'string' && Object.hasOwn(heroes, role)
export const activeItem = (id: Item) => ['life', 'mana', 'scroll', 'summon', 'portal'].includes(items[id].fx)
export const requiredLevel = (slot: number, rank: number) => slot === 3 ? 6 : 1 + 2 * rank
export const sellPrice = (id: Item) => Math.floor(items[id].gold * 0.5)
export const power = (u: PositionLike, fx: string) => {
  if (!u.hero) return 0
  const i = heroes[u.role as Champion].skills.findIndex(k => spells[k as keyof typeof spells].fx === fx)
  return i < 0 ? 0 : skill(u.role, i).value * u.hero.ranks[i]
}
type PositionLike = Pick<Position, 'role' | 'hero'>
export function attributesOf(u: PositionLike) {
  const def = heroes[u.role as Champion], h = u.hero!
  const attr = def.attr.map((a, i) => a + (h.level - 1) * (i === def.main ? 3 : 2))
  let bonus = 0, armor = 0
  for (const id of h.bag) {
    const { fx, value } = items[id]
    if (fx === 'power') bonus += value
    if (fx === 'armor') armor += value
    for (const [i, key] of ['str', 'agi', 'int'].entries()) if (fx === key || fx === 'all') attr[i] += value
  }
  return { attr, bonus: bonus + Math.round(attr[def.main] * 0.65), armor }
}
export function profile(u: PositionLike) {
  const base = stats[u.role]
  if (!u.hero) return base
  const { attr: [str, agi, int], bonus, armor } = attributesOf(u)
  return { ...base, hp: base.hp + str * 7, mana: base.mana + int * 5,
    min: base.min + bonus, max: base.max + bonus, defense: base.defense + armor + Math.floor(agi / 6),
    interval: Math.max(10, Math.round(base.interval * 100 / (100 + agi * 1.8))),
    crit: base.crit + power(u, 'crit'), dodge: base.dodge + power(u, 'evade') }
}
