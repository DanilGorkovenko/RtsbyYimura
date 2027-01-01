import { distance } from '../shared/map.ts'
import { complete, radius, type Structure } from '../shared/economy.ts'
import { alive, point, powerAgainst, type Effect, type Missile, type Target } from '../shared/combat.ts'
import { power as passive, profile } from '../shared/rpg.ts'
import { aura as bonusAura, reward } from './adventure.ts'
import type { Point, Faction } from '../shared/protocol.ts'
import abilities from '../shared/abilities.json' with { type: 'json' }
import stats from '../shared/units.json' with { type: 'json' }
import type { Simulation, Unit } from './simulation.ts'

type Entity = Unit | Structure
const ref = (v: Entity): Target => ({ type: 'kind' in v ? 'building' : 'unit', id: v.id })
const size = (v: Entity) => 'kind' in v ? radius(v) : 0
const flying = (v: Entity) => 'role' in v && stats[v.role].flying
export const canHit = (u: Unit, v: Entity) => u.side !== v.side && !('role' in v && v.veil) && u.role !== 'healer' && (!flying(v) || stats[u.role].air)
export function getTarget(s: Simulation, key?: Target): Entity | undefined {
  if (!key) return
  const e = key.type === 'unit' ? s.units[key.id] : s.economy.buildings.find(b => b.id === key.id)
  if (e && alive(e)) return e
}

// Independent of frame rate, array traversal order and reconnects.
function roll(tick: number, id: number, stream: number) {
  let n = Math.imul(tick + 31, 1274126177) ^ Math.imul(id + 1, 2020530973) ^ Math.imul(stream, 1597334677)
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b)
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296
}

function effect(s: Simulation, p: Point, side: Faction, kind: Effect['kind'], value = 0) {
  s.battle.effects.push({ ...point(p), tick: s.tick, side, kind, value })
}

export function heal(s: Simulation, u: Unit, amount: number, dispel = false) {
  if (!u.hp) return
  const health = Math.min(profile(u).hp - u.hp, amount)
  u.hp += health
  if (dispel) u.slow = u.poison = u.stun = u.silence = u.curse = undefined
  if (health) effect(s, u, u.side, 'heal', health)
}

export function injure(s: Simulation, v: Entity, amount: number, crit = false, source?: Faction) {
  if (!v.hp) return 0
  if ('role' in v) {
    if (v.camp !== undefined) for (const m of s.units) if (m.camp === v.camp && m.hp) m.alerted = s.tick + 120
    if (v.ward && (v.wardEnd ?? 0) > s.tick) {
      const absorb = Math.min(v.ward, amount)
      amount -= absorb; v.ward -= absorb
      if (!amount) return 0
    }
  }
  const hurt = Math.min(v.hp, amount)
  v.hp -= hurt
  if ('role' in v) v.struck = s.tick
  if (v.hp) effect(s, v, v.side, crit ? 'critical' : 'hit', hurt)
  else if ('role' in v) {
    delete v.casting
    v.down = s.tick
    v.path = []; v.orders = []
    v.order = v.focus = v.job = v.cargo = undefined
    if (v.side !== 2) s.battle.losses[v.side]++
    reward(s,v,source)
    effect(s, v, v.side, 'fall')
  } else {
    s.battle.razed[v.side]++
    effect(s, v, v.side, 'ruin')
  }
  return hurt
}

function impact(s: Simulation, shot: Missile) {
  const { role, side, aim, power, critical } = shot
  const victim = getTarget(s, aim)
  const caster = role === 'mage', heavy = role === 'siege'
  if (role === 'healer') {
    if (victim && 'role' in victim && victim.side === side) heal(s, victim, power, true)
    return
  }
  const at = heavy ? shot.to : victim || shot.to
  const targets: Entity[] = []
  if (caster || heavy) {
    effect(s, at, side, heavy ? 'rock' : 'frost')
    for (const v of [...s.units, ...s.economy.buildings]) {
      if (v.side === side || !alive(v) || (heavy && flying(v))) continue
      if (distance(v, at) <= (heavy ? abilities.siege.radius : abilities.frost.radius) + size(v)) targets.push(v)
    }
  } else if (victim) targets.push(victim)
  for (const v of targets) {
    if (!alive(v) || v.side === side) continue
    const direct = victim === v
    if ('role' in v && !heavy && !caster && roll(shot.start, v.id, 73 + shot.end) * 100 < profile(v).dodge) {
      effect(s, v, v.side, 'miss')
      continue
    }
    const amount = powerAgainst(direct ? power : power * abilities.combat.splash, role === 'tower' ? 'pierce' : stats[role].attack,
      'role' in v ? v.role : undefined, 'role' in v ? profile(v).defense + bonusAura(s,v,'armor') : undefined)
    injure(s, v, amount, direct && critical, side)
    if (!('role' in v) || !alive(v)) continue
    if (role === 'scout') { v.poison = s.tick + abilities.scout.poisonTicks; v.poisonBy = side }
    if (role === 'archer' && critical && stats[v.role].mana) v.silence = s.tick + abilities.archer.silenceTicks
    if (heavy) v.stun = s.tick + abilities.siege.stunTicks
    if ((v.stun ?? 0) > s.tick || (v.silence ?? 0) > s.tick) delete v.casting
    if (caster) { v.slow = s.tick + abilities.frost.slowTicks; v.curse = s.tick + abilities.frost.curseTicks }
  }
}

function fire(s: Simulation, u: Entity, v: Entity, power: number, critical: boolean) {
  const role = 'role' in u ? u.role : 'tower'
  const flight = Math.max(7, Math.ceil(distance(u, v) * (role === 'siege' ? 2.2 : 1.45)))
  s.battle.shots.push({
    role, side: u.side, from: point(u), to: point(v), aim: ref(v), start: s.tick,
    end: s.tick + flight, power, critical
  })
}

function seek(s: Simulation, u: Unit) {
  const spec = stats[u.role], healing = u.role === 'healer'
  const range = u.order?.mode === 'hold' ? spec.reach : spec.sight
  let best = Infinity, target: Entity | undefined
  for (const v of s.units) {
    if (!v.hp || (healing ? v.side !== u.side || v.hp === profile(v).hp : !canHit(u, v))) continue
    const d = distance(u, v)
    if (d > range) continue
    if (v.side === 2 && !v.focus && (v.alerted ?? 0) < s.tick && d > 3.8 &&
        !((u.order?.mode === 'assault' || u.order?.mode === 'patrol') && distance(u.order.to, v) < 4.5)) continue
    const score = healing ? v.hp / profile(v).hp * 5 + d / 5 : d + (v.role === 'worker' ? 2 : 0)
    if (score < best) { best = score; target = v }
  }
  if (!healing && (!target || u.role === 'siege')) {
    for (const b of s.economy.buildings) {
      if (!b.hp || b.side === u.side) continue
      const d = distance(u, b) - radius(b)
      if (d > range || d >= best && u.role !== 'siege') continue
      if (target && 'kind' in target && d >= best) continue
      best = d; target = b
    }
  }
  return target
}

function strike(s: Simulation, u: Unit, v: Entity) {
  const spec = profile(u)
  u.angle = Math.atan2(v.x - u.x, v.z - u.z)
  if (u.ready > s.tick) return
  if (!u.hero && spec.mana && (u.mana < abilities.caster.cost || (u.silence ?? 0) > s.tick)) return
  if (!u.hero && spec.mana) u.mana -= abilities.caster.cost
  u.ready = s.tick + spec.interval
  u.swing = s.tick
  const critical = roll(s.tick, u.id, 1) * 100 < spec.crit
  const aura = u.role !== 'healer' && s.units.some(p => p.hp && p.side === u.side && p.role === 'captain' && distance(p, u) < abilities.aura.radius)
  const base = spec.min + Math.floor(roll(s.tick, u.id, 2) * (spec.max - spec.min + 1))
  const highGround = spec.reach >= 3 && !spec.flying && u.role !== 'healer' && s.map.high(u) && !s.map.high(v) && !flying(v)
  const boost = (highGround ? 1.15 : 1) * (1 + bonusAura(s,u,'aura') / 100) * (1 - bonusAura(s,u,'weaken') / 100) *
    ((u.fury ?? 0) > s.tick ? 1.3 : 1) * (u.ambush ?? 1)
  delete u.veil; delete u.ambush
  const power = Math.round(base * boost * (aura ? abilities.aura.multiplier : 1) * (critical ? abilities.combat.critical : 1) * ((u.curse ?? 0) > s.tick ? abilities.frost.damage : 1))
  if (spec.reach >= 3) return fire(s, u, v, power, critical)
  if ('role' in v && roll(s.tick, u.id, 3) * 100 < profile(v).dodge) return effect(s, v, v.side, 'miss')
  const dealt = injure(s, v, powerAgainst(power, spec.attack, 'role' in v ? v.role : undefined, 'role' in v ? profile(v).defense + bonusAura(s,v,'armor') : undefined), critical, u.side)
  if (u.hero && 'role' in v && passive(u,'leech')) heal(s,u,Math.ceil(dealt * passive(u,'leech') / 100))
  if (u.role === 'knight' && 'role' in v) heal(s, u, Math.ceil(dealt * abilities.knight.lifesteal))
}

// Explicit attacks pursue their target. Patrols and attack-moves return to their
// saved route when their current target dies or gets away.
export function fight(s: Simulation, u: Unit) {
  const spec = stats[u.role], order = u.order
  if (u.side === 2 && (!u.focus || u.retreat)) return
  if (!order && !u.focus && (u.path.length || u.role === 'worker')) return
  let v = getTarget(s, order?.mode === 'attack' ? order.enemy : u.focus)
  if (v && 'role' in v && v.veil && v.side !== u.side) v = undefined
  if (order?.mode === 'attack' && !v) {
    s.finishOrder(u)
    return
  }
  if (v && u.side !== 2 && order?.mode !== 'attack' && (distance(u, v) > size(v) + (order?.mode === 'hold' ? spec.reach : spec.sight + 2)
    || u.role === 'healer' && 'role' in v && v.hp >= profile(v).hp)) v = undefined
  if (!v && u.focus) {
    u.focus = undefined
    u.path = []
    if (u.orders.length && (!order || order.mode === 'hold')) return s.finishOrder(u)
  }
  if (!v && u.side !== 2 && !u.veil && (s.tick + u.id) % 5 === 0) v = seek(s, u)
  if (v) {
    if (!u.focus || u.focus.type !== ref(v).type || u.focus.id !== v.id) {
      u.focus = ref(v)
      u.path = []; u.retries = u.stalled = 0
    }
    const reach = size(v) + spec.reach
    if (distance(u, v) <= reach) {
      u.path = []
      strike(s, u, v)
    } else if (order?.mode !== 'hold') {
      if (u.path.length && (s.tick + u.id) % 7 === 0 && distance(u.path.at(-1)!, v) > reach + 0.25) u.path = []
      s.approach(u, v, size(v) + Math.min(1.45, spec.reach - 1.28), true)
    }
    return
  }
  if (order?.mode === 'follow') {
    const leader = s.units[order.ally]
    if (!leader?.hp) return s.finishOrder(u)
    if (distance(leader, u) < 2.6) u.path = []
    else {
      if ((s.tick + u.id) % 12 === 0) u.path = []
      s.approach(u, leader, 0.78, true)
    }
  } else if (order?.mode === 'assault' || order?.mode === 'patrol') {
    if (distance(u, order.to) < 1.25) {
      if (order.mode === 'assault' || u.orders.length) return s.finishOrder(u)
      const from = order.from
      order.from = order.to; order.to = from
      u.path = []
    }
    if (!u.path.length && (s.tick + u.id) % 5 === 0) s.walk(u, order.to)
  }
}

export function startCombatTick(s: Simulation) {
  const fight = s.battle
  fight.tick = s.tick
  if (fight.effects.length) fight.effects = fight.effects.filter(e => s.tick - e.tick < 16)
  for (const u of s.units) if (u.hp && u.expires !== undefined && s.tick >= u.expires) {
    u.hp = 0
    u.down = s.tick
    u.path = []; u.orders = []
    u.order = u.focus = undefined
    effect(s, u, u.side, 'frost')
  }
  if (fight.shots.length) {
    for (const shot of fight.shots) if (shot.end <= s.tick) impact(s, shot)
    fight.shots = fight.shots.filter(shot => shot.end > s.tick)
  }
  for (const b of s.economy.buildings) {
    if (b.kind !== 'tower' || !b.hp || !complete(b) || (b.ready ?? 0) > s.tick || (s.tick + b.id) % 4) continue
    let best = abilities.tower.range, victim: Unit | undefined
    for (const u of s.units) {
      if (!u.hp || u.veil || u.side === b.side || u.side === 2 && !u.focus) continue
      const d = distance(u, b)
      if (d <= best) { best = d; victim = u }
    }
    if (victim) { fire(s, b, victim, abilities.tower.damage, false); b.ready = s.tick + abilities.tower.interval }
  }
  if (s.tick % 20 === 0) for (const u of s.units) {
    if (!u.hp) continue
    const spec = profile(u)
    if (spec.mana) u.mana = Math.min(spec.mana, u.mana + abilities.caster.regen)
    if ((u.poison ?? 0) >= s.tick) injure(s, u, abilities.scout.damage, false, u.poisonBy as Faction | undefined)
    else if (u.hp < spec.hp && s.tick - u.struck > abilities.combat.regenDelayTicks) u.hp = Math.min(spec.hp, u.hp + abilities.combat.regen)
  }
}

export function endCombatTick(s: Simulation) {
  const [a, b] = s.economy.buildings
  if (a.hp === 0 || b.hp === 0) {
    s.battle.winner = a.hp === b.hp ? 'draw' : a.hp ? 0 : 1
    return
  }
  for (const building of s.economy.buildings.slice(2)) if (!building.hp) s.removeBuilding(building)
}
