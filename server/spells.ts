import { distance } from '../shared/map.ts'
import type { Point } from '../shared/protocol.ts'
import { alive, point, powerAgainst } from '../shared/combat.ts'
import { profile, skill } from '../shared/rpg.ts'
import { supply } from '../shared/economy.ts'
import { heal, injure } from './combat.ts'
import { flare, spawnAllies, teleport } from './adventure.ts'
import { recruit, type Simulation, type Unit } from './simulation.ts'

export function cast(s: Simulation, u: Unit, slot: number, target?: Point): Point | undefined {
  const h = u.hero!, spec = skill(u.role, slot), rank = h.ranks[slot]
  if (!rank || !spec.cool) throw Error('Сначала изучите активное умение')
  if ((u.silence ?? 0) > s.tick) throw Error('На героя наложено безмолвие')
  if (h.cooldowns[slot] > s.tick) throw Error('Умение восстанавливается')
  if (u.mana < spec.mana) throw Error('Недостаточно маны')
  const { fx, color, range } = spec
  const n = Math.round(spec.value * (1 + (rank - 1) * 0.48))
  const near = s.units.filter(v => v.hp && distance(u,v) <= range)
  const friends = near.filter(v => v.side === u.side).sort((a,b) => a.hp / profile(a).hp - b.hp / profile(b).hp)
  const enemies = near.filter(v => v.side !== u.side && !v.veil)
  const marked = u.focus?.type === 'unit' ? u.focus.id : -1
  enemies.sort((a,b) => Number(b.id === marked) - Number(a.id === marked) || distance(a,u) - distance(b,u))
  const first = enemies[0]
  const shield = (v: Unit, hp: number) => { v.ward = Math.max(v.ward ?? 0, hp); v.wardEnd = s.tick + 180 }
  const hit = (v: Unit, value = n) => injure(s,v,fx === 'shot' ? value : powerAgainst(value, 'magic', v.role, profile(v).defense),false,u.side)
  let at: Point = u, radius = 1.6
  if (fx === 'blink') {
    if (!target || distance(u,target) > range + rank - 1) throw Error('Укажите точку в пределах дальности скачка')
    const place = s.nav.nearestFree(target, s.units.filter(alive), 1.1)
    if (distance(place, target) > 1.75 || distance(place,u) > range + rank - 0.5) throw Error('Выберите свободный участок')
    flare(s,u,u.side,'',color)
    teleport(u,place)
  } else if (fx === 'summon' || fx === 'pack') {
    spawnAllies(s,u,fx === 'pack' ? 3 : 1,fx === 'pack' ? 'wolf' : 'warden',fx === 'pack' ? 40 : 35 + (rank - 1) * 10)
  } else if (fx === 'cloak') {
    u.veil = s.tick + 20 * n; u.ambush = 1 + 0.55 * rank
    u.order = u.focus = undefined; u.path = []; u.orders = []
  } else if (fx === 'shield') shield(u, n)
  else if (fx === 'guard') { at = friends[0]; shield(friends[0],n) }
  else if (fx === 'heal') {
    if (friends[0].hp >= profile(friends[0]).hp) throw Error('Нет раненых в радиусе действия')
    at = friends[0]; heal(s,friends[0],n,true)
  } else if (['mend','sanctum','rally','fury'].includes(fx)) {
    radius = range
    for (const v of friends) {
      if (fx !== 'fury') heal(s,v,n,true)
      if (fx === 'fury' || fx === 'rally') v.fury = s.tick + 20 * (fx === 'fury' ? n : 10)
      if (fx === 'sanctum') shield(v,n)
    }
  } else if (fx === 'resurrect') {
    if (u.side === 2) throw Error('Недоступно')
    const food = supply(s.economy,s.units,u.side)
    const corpses = s.units.filter(v => v.side === u.side && !v.hp && v.down && !v.hero && !v.expires &&
      v.role !== 'worker' && distance(u,v) <= range).sort((a,b) => b.down! - a.down!)
      .slice(0, Math.min(n,Math.max(0, food.limit - food.used - food.pending)))
    if (!corpses.length) throw Error('Нужны павшие бойцы рядом и место в армии')
    for (const v of corpses) {
      const p = s.nav.nearestFree(v,s.units.filter(alive),1.2)
      s.units[v.id] = recruit({ ...p, id: v.id, role: v.role, side: u.side })
      flare(s,p,u.side,'',color)
    }
    radius = range
  } else {
    if (!first) throw Error('Нет врага в радиусе ' + range)
    at = first
    if (['stun','spin','mute'].includes(fx)) {
      at = u; radius = range
      for (const v of enemies) {
        if (fx === 'stun') { v.stun = s.tick + 30; delete v.casting }
        if (fx === 'mute') { v.silence = s.tick + 80; delete v.casting }
        const dealt = hit(v)
        if (fx === 'spin') heal(s,u,Math.ceil(dealt * 0.25))
      }
    } else if (fx === 'fire' || fx === 'net' || fx === 'blizzard') {
      radius = fx === 'blizzard' ? 4.75 : 2.8
      for (const v of s.units) if (v.hp && v.side !== u.side && distance(first,v) <= radius) {
        if (fx !== 'fire') v.slow = s.tick + (fx === 'net' ? 72 : 120)
        if (fx === 'net') v.curse = s.tick + 72
        hit(v)
      }
    } else if (fx === 'wave') {
      const d = distance(first,u) || 1, dx = (first.x - u.x) / d, dz = (first.z - u.z) / d
      at = { x: u.x + dx * range, z: u.z + dz * range }
      for (const v of enemies) if ((v.x-u.x)*dx + (v.z-u.z)*dz >= 0 && Math.abs((v.x-u.x)*dz - (v.z-u.z)*dx) < 1.6) hit(v)
    } else if (fx === 'chain' || fx === 'volley') {
      let last = u
      for (const v of enemies.slice(0, fx === 'chain' ? 3 : 5)) {
        flare(s,v,u.side,'',color,1,last)
        if (fx === 'volley') { v.silence = s.tick + 25; delete v.casting }
        else last = v
        hit(v)
      }
    } else {
      if (fx === 'poison') { first.poison = s.tick + 120; first.poisonBy = u.side }
      if (fx === 'root') { first.stun = s.tick + 28 + 6 * rank; delete first.casting }
      hit(first, fx === 'execute' && first.hp < profile(first).hp * 0.5 ? 2*n : n)
    }
  }
  if (fx !== 'cloak') { delete u.veil; delete u.ambush }
  u.mana -= spec.mana
  h.cooldowns[slot] = s.tick + spec.cool * 20
  u.swing = s.tick
  flare(s,at,u.side,spec.name,color,radius,at === u ? undefined : u)
  return point(at)
}
