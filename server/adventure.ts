import { atPost, mercenaries } from '../shared/arenas.ts'
import { distance } from '../shared/map.ts'
import { alive, point } from '../shared/combat.ts'
import { complete, supply } from '../shared/economy.ts'
import { activeItem, attributesOf, blankHero, camps, items, power, profile, requiredLevel, reviveCost, sellPrice, threshold,
  type HeroAction, type Item, type Monster } from '../shared/rpg.ts'
import type { Faction, Point, Side } from '../shared/protocol.ts'
import stats from '../shared/units.json' with { type: 'json' }
import { recruit, type Unit, type Simulation } from './simulation.ts'
import { heal, injure } from './combat.ts'
import { cast } from './spells.ts'

const fail = (message: string): never => { throw new Error(message) }
export function flare(s: Simulation, u: Point, side: Faction, label: string, color: string, radius = 1.6, from?: Point) {
  s.battle.effects.push({ ...point(u), tick: s.tick, side, value: 0, kind: 'spell', label, color, radius, from: from && point(from) })
}

function spare(s: Simulation, side: Side, count = 1) {
  const { used, pending, limit } = supply(s.economy, s.units, side)
  return used + pending + count <= limit
}
const open = (s: Simulation, p: Point) => s.nav.nearestFree(p, s.units.filter(alive), 1.2)
function altar(s: Simulation, side: Side) { return open(s, { x: (side ? 1 : -1) * (s.map.base - 4), z: side ? -4 : 4 }) }
function normalize(u: Unit) {
  const spec = profile(u)
  u.hp = Math.min(u.hp, spec.hp)
  u.mana = Math.min(u.mana, spec.mana)
}

export function initCamps(s: Simulation) {
  for (const role of Object.keys(camps) as Monster[]) {
    const c = camps[role], centre = s.map.guard(role)
    // Resolve nearby trees on one bank, then rotate the actual positions.
    const homes: Point[] = []
    for (const sign of [1, -1]) for (let i = 0; i < c.count; i++) {
      const anchor = sign === 1 ? open(s, { x: centre.x - i * 1.5, z: centre.z }) :
        { x: -homes[i].x, z: -homes[i].z }
      if (sign === 1) homes.push(anchor)
      const v = recruit({ ...anchor, side: 2, id: s.units.length, role })
      v.camp = c.tier * 2 + Number(sign < 0)
      v.anchor = anchor
      s.units.push(v)
    }
  }
}

export function award(s: Simulation, u: Unit, amount: number) {
  const h = u.hero
  if (!h || u.side === 2 || !u.hp || h.level === 10) return
  h.xp += amount
  s.battle.xp[u.side] += amount
  while (h.level < 10 && h.xp >= threshold(h.level)) {
    const old = profile(u)
    h.xp -= threshold(h.level)
    h.level++; h.points++
    const spec = profile(u)
    u.hp += spec.hp - old.hp
    u.mana += spec.mana - old.mana
    flare(s, u, u.side, 'Уровень ' + h.level, '#ffdc68', 2.3)
  }
  if (h.level === 10) h.xp = 0
}
function drop(s: Simulation, p: Point, item: Item) {
  s.battle.drops.push({ ...point(p), item, id: s.battle.nextLoot++ })
}

export function reward(s: Simulation, victim: Unit, side?: Faction) {
  if (side === undefined || side === 2 || side === victim.side || victim.expires) return
  const near = s.units.filter(v => v.hp && v.side === side && v.hero && distance(v, victim) <= 12)
    .sort((a,b) => distance(a, victim) - distance(b, victim) || a.id - b.id)
  const camp = victim.side === 2 ? camps[victim.role as Monster] : undefined
  let xp = victim.hero ? 150 : victim.role === 'worker' ? 12 : 45
  if (camp) {
    const cleared = !s.units.some(v => v.hp && v.camp === victim.camp)
    xp = camp.xp + (cleared ? camp.bonus : 0)
    s.battle.monsters[side]++
    s.economy.stocks[side].gold += camp.gold
    flare(s, victim, side, '+' + camp.gold + ' золота', '#ffcf61')
    if (cleared) {
      const item = camp.loot[(s.tick + victim.id) % camp.loot.length] as Item
      const recipient = near.find(v => v.hero!.bag.length < 6)
      if (recipient) {
        recipient.hero!.bag.push(item)
        flare(s, recipient, side, items[item].name, '#a7f4ff')
      } else drop(s, victim, item)
    }
  }
  near.forEach((v,i) => award(s, v, Math.floor(xp / near.length) + Number(i < xp % near.length)))
}

export function spawnAllies(s: Simulation, u: Unit, count: number, role: 'warden' | 'wolf', seconds: number) {
  if (u.side === 2 || !spare(s, u.side, count)) return fail('Нужно свободных мест в армии · ' + count)
  for (let i = 0; i < count; i++) {
    const p = open(s, { x: u.x + (u.side ? -1.6 : 1.6), z: u.z })
    const guard = recruit({ ...p, id: s.units.length, side: u.side, role })
    guard.expires = s.tick + seconds * 20
    guard.order = { mode: 'follow', ally: u.id }
    s.units.push(guard)
    flare(s, guard, u.side, '', '#82fff0')
  }
}

export function teleport(u: Unit, p: Point) {
  u.x = p.x; u.z = p.z
  u.path = []; u.orders = []; u.order = u.focus = undefined
  u.closest = Infinity
  u.stalled = u.retries = 0
}

export function adventure(s: Simulation, side: Side, a: HeroAction): Point | undefined {
  const stock = s.economy.stocks[side]
  if (a.type === 'hireHero') {
    const active = s.units.filter(v => v.hero && v.side === side)
    if (active.some(v => v.role === a.role)) return fail('Герой уже в отряде')
    if (active.length >= 3) return fail('Можно призвать не более трёх героев')
    if (!spare(s, side)) return fail('Нужно свободное место в армии')
    if (active.length) {
      const cost = stats[a.role]
      if (stock.gold < cost.gold || stock.wood < cost.wood) return fail('Недостаточно золота или древесины')
      stock.gold -= cost.gold; stock.wood -= cost.wood
    }
    const u = recruit({ ...altar(s, side), id: s.units.length, role: a.role, side })
    u.hero = blankHero()
    u.hp = profile(u).hp; u.mana = profile(u).mana
    s.units.push(u)
    flare(s, u, side, stats[a.role].name, '#ffdb79')
    return point(u)
  }
  const u = s.units[a.hero]
  if (!u || u.side !== side || !u.hero) return fail('Выберите своего героя')
  const h = u.hero
  if (a.type === 'revive') {
    if (u.hp || h.revival) return fail('Герой жив или уже возрождается')
    if (!spare(s, side)) return fail('Освободите место для героя')
    const gold = reviveCost(h.level)
    if (stock.gold < gold) return fail('Нужно ' + gold + ' золота')
    stock.gold -= gold; h.revival = s.tick + 20 * (6 + h.level)
    return
  }
  if (!u.hp) return fail('Герой пал. Возродите его в алтаре')
  if (a.type === 'learn') {
    const rank = h.ranks[a.slot]
    if (!h.points || rank >= (a.slot === 3 ? 1 : 3) || h.level < requiredLevel(a.slot, rank)) return fail('Недостаточно очков или уровня')
    h.ranks[a.slot]++; h.points--
    return
  }
  if ((u.stun ?? 0) > s.tick) return fail('Герой оглушён')
  if (a.type === 'cast') return cast(s, u, a.slot, a.target)
  if (a.type === 'loot') {
    if (h.bag.length >= 6) return fail('Все шесть ячеек заняты')
    const loot = s.battle.drops.find(d => d.id === a.drop)
    if (!loot || distance(u, loot) > 4) return fail('Подойдите ближе к предмету')
    h.bag.push(loot.item)
    s.battle.drops.splice(s.battle.drops.indexOf(loot), 1)
    return
  }
  if (a.type === 'contract') {
    if (!atPost(s.map,u)) return fail('Подведите героя к вольному лагерю')
    if (!spare(s,side)) return fail('Нужно место в армии')
    if (stock.gold < mercenaries[a.role]) return fail('Не хватает золота')
    const p = open(s,u)
    const unit = recruit({ ...p, id:s.units.length, role:a.role, side })
    unit.order = { mode:'follow', ally:u.id }
    stock.gold -= mercenaries[a.role]
    s.units.push(unit)
    flare(s,unit,side,stats[a.role].name,'#9cf4ee')
    return p
  }
  if ((a.type === 'buy' || a.type === 'sell') && !atPost(s.map,u)) {
    if (!s.economy.buildings.some(b => b.hp && b.side === side && b.kind === 'market' && complete(b) && distance(b, u) <= 7))
      return fail('Подведите героя к своему рынку')
  }
  if (a.type === 'buy') {
    if (h.bag.length >= 6) return fail('Все шесть ячеек заняты')
    const item = items[a.item]
    if (item.tier === 4) return fail('Этот артефакт охраняет босс')
    if (stock.gold < item.gold) return fail('Не хватает золота')
    stock.gold -= item.gold; h.bag.push(a.item)
    return
  }
  const id = h.bag[a.slot]
  if (!id) return fail('Пустая ячейка')
  const { fx, value } = items[id]
  if (a.type === 'sell') stock.gold += sellPrice(id)
  else if (a.type === 'drop') drop(s, u, id)
  else if (a.type === 'give') {
    const v = s.units[a.recipient]
    if (!v?.hp || !v.hero || v.side !== side || v === u || distance(v,u) > 6) return fail('Нужен другой ваш герой неподалёку')
    if (v.hero.bag.length >= 6) return fail('У получателя нет места')
    v.hero.bag.push(id)
  } else if (a.type === 'use') {
    if (!activeItem(id)) return fail('Бонус уже действует')
    if (fx === 'life') {
      if (u.hp >= profile(u).hp) return fail('Здоровье полное')
      heal(s, u, value)
    } else if (fx === 'mana') {
      if (u.mana >= profile(u).mana) return fail('Мана полная')
      u.mana = Math.min(profile(u).mana, u.mana + value)
    } else if (fx === 'portal') teleport(u, altar(s, side))
    else if (fx === 'summon') spawnAllies(s, u, 1, 'warden', 35)
    else if (fx === 'scroll') {
      for (const v of s.units) if (v.hp && v.side === u.side && distance(v, u) <= 7) heal(s, v, value, true)
    }
    flare(s, u, side, items[id].name, '#a3f8ed')
  }
  h.bag.splice(a.slot, 1)
  normalize(u)
}

export function aura(s: Simulation, u: Unit, fx: 'armor' | 'aura' | 'weaken' | 'regen') {
  let value = 0
  for (const v of s.units) {
    if (!v.hero || !v.hp || (fx === 'weaken' ? v.side === u.side : v.side !== u.side)) continue
    const strength = power(v, fx)
    if (strength && distance(u, v) <= (fx === 'armor' ? 5 : 6)) value = Math.max(value, strength)
  }
  return value
}

function guardCamp(s: Simulation, u: Unit) {
  const home = u.anchor!
  const away = distance(u, home)
  let current = u.focus && s.units[u.focus.id]
  if (current && (!current.hp || current.veil)) {
    u.focus = current = undefined
    u.path = []
  }
  if (!u.retreat && (away > 6.5 || current && distance(current, home) > 10)) {
    u.retreat = true; u.focus = undefined; u.path = []; u.alerted = undefined
  }
  if (u.retreat) {
    if (away < 1.2) { u.retreat = false; u.path = []; u.hp = profile(u).hp }
    else if (!u.path.length) s.walk(u, home)
    return
  }
  if ((u.id + s.tick) % 5) return
  const range = (u.alerted ?? 0) >= s.tick ? 10 : 3.8
  const target = s.units.filter(v => v.hp && v.side !== 2 && !v.veil && distance(home, v) <= range)
    .sort((a,b) => distance(a,u) - distance(b,u))[0]
  if (target) {
    if (!current || !u.focus || distance(u, target) + 1 < distance(u, current)) {
      u.focus = { type: 'unit', id: target.id }; u.path = []
    }
    if (distance(u, target) <= (u.role === 'wyrm' ? 5.5 : 2.7) && (u.summonReady ?? 0) <= s.tick &&
        (u.silence ?? 0) <= s.tick && (u.stun ?? 0) <= s.tick) {
      u.summonReady = s.tick + 125
      const at = u.role === 'wyrm' ? target : u
      flare(s, at, 2, camps[u.role as Monster].skill, u.role === 'wyrm' ? '#ff804c' : '#dfa0ff', 2.7)
      for (const v of s.units) {
        if (!v.hp || v.side === 2 || distance(at, v) > 2.7) continue
        if (u.role === 'wolf') { v.poison = s.tick + 60; v.poisonBy = 2 }
        if (u.role === 'brute') { v.stun = s.tick + 13; delete v.casting }
        if (u.role === 'sentinel') v.slow = s.tick + 65
        injure(s, v, 5 + camps[u.role as Monster].tier ** 2 * 5, false, 2)
      }
    }
  } else if (!current && away > 1.2) u.retreat = true
}

export function runAdventure(s: Simulation) {
  for (const u of s.units) {
    if (u.hero?.revival && u.side !== 2 && u.hero.revival <= s.tick) {
      if (supply(s.economy, s.units, u.side).used >= supply(s.economy, s.units, u.side).limit) continue
      const hero = u.hero
      const fresh = recruit({ ...altar(s, u.side), role: u.role, side: u.side, id: u.id })
      delete hero.revival
      const v = s.units[u.id] = { ...fresh, hero }
      v.hp = profile(v).hp; v.mana = profile(v).mana
      flare(s, v, v.side, 'Возрождение', '#ffda6a', 3)
      continue
    }
    if (!u.hp) continue
    if (u.veil && u.veil <= s.tick) { delete u.veil; delete u.ambush }
    if (u.wardEnd && u.wardEnd <= s.tick) { delete u.ward; delete u.wardEnd }
    if (u.side === 2) guardCamp(s, u)
    if (s.tick % 20 === 0) {
      if (u.hero) {
        const { attr: [str,,int] } = attributesOf(u)
        const spec = profile(u)
        u.hp = Math.min(spec.hp, u.hp + Math.floor(str / 9))
        u.mana = Math.min(spec.mana, u.mana + Math.floor(int / 9))
      }
      const regen = aura(s,u,'regen')
      if (regen) u.hp = Math.min(profile(u).hp, u.hp + regen)
    }
  }
}
