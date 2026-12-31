import { distance } from '../shared/map.ts'
import { profile, skill } from '../shared/rpg.ts'
import type { Simulation } from './simulation.ts'

// Only the training garrison has this guard. No commands run for a second
// player in an online room. Learn one rank per level through the normal rules.
export function trainDefender(s: Simulation) {
  s.command(1, { type: 'hireHero', role: 'bastion' })
  const hero = s.units.at(-1)!.id
  const plan = [1, 0, 1, 2, 1, 3, 0, 2, 0, 2]
  return () => {
    const u = s.units[hero], h = u.hero!
    if (!u.hp || s.battle.winner !== undefined) return
    while (h.points) s.command(1, { type: 'learn', hero, slot: plan[h.level - h.points] })
    if ((u.stun ?? 0) > s.tick || (u.silence ?? 0) > s.tick) return
    const targets = s.units.filter(v => v.hp && v.side === 0 && !v.veil && distance(u, v) <= 7)
    if (!targets.length) return
    const nearby = s.units.filter(v => v.hp && v.side === 1 && distance(u, v) <= 7)
    const use = (slot: number) => {
      if (!h.ranks[slot] || h.cooldowns[slot] > s.tick || u.mana < skill(u.role, slot).mana) return false
      s.command(1, { type: 'cast', hero, slot })
      return true
    }
    if (nearby.some(v => v.hp < 0.5 * profile(v).hp) && use(3)) return
    if (targets.some(v => distance(u, v) <= skill(u.role, 1).range) && use(1)) return
    if (u.hp < 0.8 * profile(u).hp && !u.ward) use(0)
  }
}
