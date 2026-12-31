import assert from 'node:assert/strict'
import test from 'node:test'
import { award, aura } from '../server/adventure.ts'
import { injure } from '../server/combat.ts'
import { Simulation } from '../server/simulation.ts'
import { trainDefender } from '../server/training.ts'
import { validateAction } from '../server/validate.ts'
import { supply, ticks } from '../shared/economy.ts'
import { distance } from '../shared/map.ts'
import { champions, heroes, items, power, profile, reviveCost, sellPrice, skill, type Champion } from '../shared/rpg.ts'
import type { Side } from '../shared/protocol.ts'

function hire(s: Simulation, role: Champion = 'tempest', side: Side = 0) {
  s.command(side, { type: 'hireHero', role })
  return s.units.at(-1)!
}

test('altar grants one free hero per team and enforces unique roles, costs and limits', () => {
  const s = new Simulation()
  const stock = s.economy.stocks[0]
  const u = hire(s)
  assert.deepEqual(stock, { gold: 320, wood: 180 })
  assert.throws(() => hire(s), /уже/)
  assert.throws(() => s.command(1, { type: 'learn', hero: u.id, slot: 1 }), /своего/)
  assert.throws(() => s.command(0, { type: 'learn', hero: 1, slot: 1 }), /героя/)
  hire(s, 'bastion')
  assert.deepEqual(stock, { gold: 160, wood: 130 })
  hire(s, 'ranger')
  assert.equal(supply(s.economy, s.units, 0).used, 12)
  assert.throws(() => hire(s, 'blade'), /трёх/)
  assert.equal(hire(s, 'tempest', 1).side, 1)
  assert.deepEqual(s.economy.stocks[1], { gold: 320, wood: 180 })
})

test('invalid roles, slots, items and targets are rejected at the network boundary', () => {
  for (const packet of [
    { type: 'hireHero', role: 'wolf' }, { type: 'hireHero', role: 'constructor' },
    { type: 'cast', hero: 18, slot: 4 }, { type: 'use', hero: 18, slot: 6 },
    { type: 'buy', hero: 18, item: '__proto__' }, { type: 'give', hero: 18, slot: 0, recipient: -1 },
    { type: 'cast', hero: 18, slot: 2, target: { x: 0, z: Infinity } }
  ]) assert.equal(validateAction(packet), null)
})

test('level gates, three ranks, one ultimate and a hard cap at ten', () => {
  const s = new Simulation(), u = hire(s), h = u.hero!
  const first = profile(u)
  const learn = (slot: number) => s.command(0, { type: 'learn', slot, hero: u.id })
  assert.throws(() => learn(3))
  learn(0)
  award(s,u,100)
  assert.throws(() => learn(0))
  award(s,u,140 + 180 + 220)
  assert.equal(h.level, 5)
  assert.throws(() => learn(3))
  learn(0); learn(0)
  assert.throws(() => learn(0))
  award(s,u,260)
  learn(3)
  assert.throws(() => learn(3))
  award(s,u,9999)
  assert.equal(h.level, 10)
  assert.equal(h.xp, 0)
  for (const slot of [1,2,1,2,1,2]) learn(slot)
  assert.deepEqual(h.ranks,[3,3,3,1])
  assert.equal(h.points, 0)
  const last = profile(u)
  assert.ok(last.hp > first.hp && last.mana > first.mana && last.defense > first.defense)
  assert.ok(last.interval < first.interval && last.min > first.min)
})

test('each of the 32 unique skills activates or applies a passive at the correct rank', () => {
  const unique = new Set<string>()
  for (const role of champions) for (let slot = 0; slot < 4; slot++) {
    const s = new Simulation(), u = hire(s,role), hero = u.id
    const spec = skill(role,slot)
    unique.add(heroes[role].skills[slot])
    award(s,u,5000)
    s.command(0, { type:'learn', hero, slot })
    const enemy = s.units[6], ally = s.units[1]
    Object.assign(enemy, { x: u.x + 1.5, z: u.z })
    Object.assign(ally, { x: u.x - 1.5, z: u.z, hp: 0, down: 1 })
    u.hp -= 45
    const cast = () => s.command(0, { type:'cast', slot, hero, target:{ x:-11, z:5 } })
    if (!spec.cool) {
      assert.equal(power(u,spec.fx),spec.value)
      assert.throws(cast)
      continue
    }
    const mana = u.mana, hp = enemy.hp, before = u.hp
    cast()
    assert.equal(u.mana, mana - spec.mana, spec.name)
    assert.equal(u.hero!.cooldowns[slot], spec.cool * 20)
    assert.throws(cast, /восстанавливается/)
    assert.equal(u.mana, mana - spec.mana)
    if (spec.fx === 'blink') assert.ok(distance(u,{x:-11,z:5}) < 1.75)
    else if (spec.fx === 'pack' || spec.fx === 'summon') assert.equal(s.units.length,19 + (spec.fx === 'pack'?3:1))
    else if (spec.fx === 'resurrect') assert.ok(s.units[1].hp)
    else if (spec.fx === 'shield' || spec.fx === 'guard') assert.equal(u.ward, spec.value)
    else if (spec.fx === 'cloak') assert.ok(u.veil)
    else if (spec.fx === 'fury') assert.ok(u.fury)
    else if (['sanctum','mend','heal','rally'].includes(spec.fx)) assert.ok(u.hp > before)
    else assert.ok(enemy.hp < hp, spec.name)
  }
  assert.equal(unique.size, 32)
})

test('casting needs a target, range, mana and a conscious, unsilenced caster', () => {
  const s = new Simulation(), u = hire(s), hero = u.id
  const fire = () => s.command(0, { type:'cast', hero, slot:0 })
  assert.throws(fire, /изучите/)
  s.command(0, { type:'learn', hero, slot:0 })
  assert.throws(fire, /врага/)
  u.stun = 10
  assert.throws(fire, /оглушён/)
  u.stun = 0; u.silence = 5
  assert.throws(fire, /безмолвие/)
  u.silence = 0; u.mana = 0
  assert.throws(fire, /маны/)
  assert.equal(u.hero!.cooldowns[0],0)
})

test('training guardian saves mana until a player approaches and then stuns the attacker', () => {
  const s = new Simulation(true), defend = trainDefender(s)
  const u = s.units.at(-1)!, v = s.units[1]
  defend()
  assert.equal(u.hero!.ranks[1],1)
  assert.equal(u.mana,profile(u).mana)
  Object.assign(v,{x:u.x - 2,z:u.z})
  defend()
  assert.ok(v.stun && u.mana < profile(u).mana)
  award(s,u,5000)
  u.hp = 10
  defend()
  assert.ok(u.ward)
  assert.deepEqual(u.hero!.ranks,[3,3,3,1])
  assert.ok(aura(s,u,'armor') > 0)
})

test('mirrored camps have walkable positions, and a green hunt does not pull the red camp', () => {
  for (const side of [0,1] as const) {
    const s = new Simulation(true), u = hire(s,'tempest',side)
    const guards = s.units.filter(v => v.side === 2)
    assert.equal(new Set(guards.map(v => v.camp)).size,8)
    assert.equal(guards.length,14)
    for (const g of guards) {
      assert.ok(s.nav.walkable(g))
      assert.ok(guards.some(v => v.role === g.role && v.x === -g.x && v.z === -g.z))
    }
    const ids = [0,1,2,3,4,5].map(n => n+6*side).concat(u.id)
    const target = guards.find(v => v.camp === side)!.anchor!
    s.command(side,{type:'assault', ids, target})
    s.advanceTo(500)
    assert.equal(s.battle.monsters[side],2)
    assert.equal(s.battle.losses[side],0)
    assert.equal(s.economy.stocks[side].gold,380)
    assert.equal(u.hero!.level,2)
    assert.equal(u.hero!.xp,95)
    assert.equal(u.hero!.bag.length,1)
    assert.ok(guards.every(g => !g.focus && (g.camp === side || g.hp === profile(g).hp)))
  }
})

test('guards attack, use poison, abandon pursuit and recover at home', () => {
  const s = new Simulation(true), wolf = s.units[18], v = s.units[12]
  Object.assign(v, {x:wolf.x, z:wolf.z + 1.6})
  s.advanceTo(5)
  assert.ok(v.poison)
  assert.ok(wolf.focus)
  wolf.hp -= 10
  Object.assign(v, {x:0,z:0})
  Object.assign(wolf, {x:-12,z:-7})
  s.advanceTo(200)
  assert.ok(distance(wolf,wolf.anchor!) < 1.2)
  assert.equal(wolf.hp,profile(wolf).hp)
  assert.ok(!wolf.focus && !wolf.retreat)
})

test('boss reward is unique per kill and a full bag leaves a recoverable drop', () => {
  const s = new Simulation(true), u = hire(s), boss = s.units.find(v => v.role === 'wyrm')!
  u.hero!.bag = ['life','life','mana','stone','portal','sword']
  Object.assign(u,boss.anchor)
  injure(s,boss,boss.hp,false,0)
  injure(s,boss,100,false,0)
  assert.equal(s.battle.monsters[0],1)
  assert.equal(s.battle.xp[0],760)
  assert.equal(s.economy.stocks[0].gold,510)
  assert.equal(s.battle.drops[0].item,'crown')
  const loot = { type:'loot', hero:u.id, drop:s.battle.drops[0].id } as const
  assert.throws(() => s.command(0,loot), /шесть/)
  u.hp -= 30
  s.command(0,{ type:'use', hero:u.id, slot:0 })
  assert.equal(u.hp,profile(u).hp)
  const base = profile(u)
  s.command(0,loot)
  assert.ok(profile(u).hp > base.hp && profile(u).mana > base.mana)
  assert.throws(() => s.command(0,loot))
  assert.equal(s.battle.drops.length,0)
})

test('hero inventory checks ownership, proximity, local market and transfer of stat bonuses', () => {
  const s = new Simulation(), u = hire(s), v = hire(s,'blade'), enemy = hire(s,'ranger',1)
  const hero = u.id, stock = s.economy.stocks[0]
  const buy = {type:'buy', hero, item:'sword'} as const
  const give = {type:'give', hero, slot:0, recipient:v.id} as const
  const base = profile(u).min, second = profile(v).min
  assert.throws(() => s.command(0,buy), /рынку/)
  s.economy.buildings.push({ ...s.economy.buildings[0], kind:'market', id:2, built:ticks('market'), x:-12, z:8 })
  assert.throws(() => s.command(0,{ ...buy, item:'crown' }), /босс/)
  s.command(0,buy)
  assert.equal(profile(u).min - base, items.sword.value)
  assert.throws(() => s.command(0,{ ...give, recipient:enemy.id }))
  s.command(0,give)
  assert.equal(profile(u).min, base)
  assert.equal(profile(v).min - second, items.sword.value)
  s.command(0,{ type:'drop', hero:v.id, slot:0 })
  const drop = s.battle.drops[0].id
  assert.throws(() => s.command(1,{ type:'loot', hero:enemy.id, drop }))
  s.command(0,{ type:'loot', hero, drop })
  s.command(0,{ type:'sell', hero, slot:0 })
  assert.equal(stock.gold,160 - items.sword.gold + sellPrice('sword'))
  assert.equal(profile(u).min, base)
  assert.equal(profile(v).min, second)
})

test('revival reserves population and restores experience, levels, talents and items', () => {
  const s = new Simulation(), u = hire(s), hero = u.id, h = u.hero!
  s.command(0,{ type:'learn', hero, slot:0 })
  h.bag.push('sun')
  award(s,u,133)
  const saved = structuredClone(h)
  injure(s,u,u.hp,false,1)
  assert.throws(() => s.command(0,{type:'use', hero, slot:0}), /пал/)
  s.command(0,{type:'revive',hero})
  assert.throws(() => s.command(0,{type:'revive',hero}))
  assert.equal(s.economy.stocks[0].gold,320-reviveCost(2))
  assert.equal(supply(s.economy,s.units,0).pending,1)
  const when = h.revival!
  s.advanceTo(when - 1)
  assert.equal(s.units[hero].hp,0)
  const resumed = Simulation.restore(JSON.parse(JSON.stringify(s)))
  resumed.advanceTo(when)
  const v = resumed.units[hero]
  assert.deepEqual(v.hero,saved)
  assert.equal(v.hp,profile(v).hp)
  assert.equal(v.mana,profile(v).mana)
  assert.equal(supply(resumed.economy,resumed.units,0).pending,0)
})
