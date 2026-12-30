import assert from 'node:assert/strict'
import test from 'node:test'
import { Simulation } from '../server/simulation.ts'
import { validateAction } from '../server/validate.ts'
import { powerAgainst, vitals } from '../shared/combat.ts'
import { complete, supply, ticks } from '../shared/economy.ts'
import { distance, onBridge, river } from '../shared/map.ts'
import type { Role } from '../shared/protocol.ts'
import abilities from '../shared/abilities.json' with { type: 'json' }
import stats from '../shared/units.json' with { type: 'json' }

const attack = { type: 'attack', ids: [0], enemy: { type: 'unit', id: 6 } } as const
const duel = (role: Role, foe: Role = 'worker', separation = 5) => {
  const s = new Simulation()
  for (const u of s.units) u.hp = 0
  const a = s.units[0], b = s.units[6]
  Object.assign(a, { x: -3, z: 0, role }, vitals(role))
  Object.assign(b, { x: -3 + separation, z: 0, role: foe }, vitals(foe))
  const engage = () => s.command(0, { ...attack, ids: [0] })
  return { s, a, b, engage }
}
function barracks() {
  const s = new Simulation()
  s.command(0, { type: 'build', kind: 'barracks', target: { x: -12, z: -7 }, ids: [12, 13, 14] })
  assert.throws(() => s.command(0, { type: 'train', building: 2, role: 'guard' }), /строится/)
  s.advanceTo(200)
  assert.ok(complete(s.economy.buildings[2]))
  return s
}

test('barracks process orders in sequence, refund only the last and reserve population', () => {
  const s = barracks()
  const train = (role: Role) => s.command(0, { type: 'train', building: 2, role })
  assert.throws(() => train('mage'), /здание/)
  assert.throws(() => s.command(1, { type: 'train', building: 2, role: 'guard' }), /своё/)
  train('guard')
  train('archer')
  train('guard')
  assert.throws(() => train('guard'), /дом/)
  s.advanceTo(275)
  s.command(0, { type: 'untrain', building: 2 })
  assert.deepEqual(s.economy.stocks[0], { gold: 95, wood: 105 })
  assert.equal(supply(s.economy, s.units, 0).pending, 2)
  s.advanceTo(339)
  assert.equal(s.units.length, 18)
  s.step()
  assert.equal(s.units[18].role, 'guard')
  s.advanceTo(500)
  assert.equal(s.units[19].role, 'archer')
  assert.equal(s.units[19].hp, stats.archer.hp)
  assert.equal(supply(s.economy, s.units, 0).pending, 0)
})

test('melee closes to range and a casualty releases supply and cannot receive orders', () => {
  const { s, a, b, engage } = duel('guard', 'worker', 9)
  engage()
  while (b.hp === stats.worker.hp && s.tick < 100) s.step()
  assert.ok(b.hp < stats.worker.hp)
  assert.ok(distance(a, b) <= stats.guard.reach && distance(a, b) >= 0.92)
  s.advanceTo(280)
  assert.equal(b.hp, 0)
  assert.equal(s.battle.losses[1], 1)
  assert.equal(supply(s.economy, s.units, 1).used, 0)
  assert.throws(engage, /противника/)
  assert.throws(() => s.command(1, { type: 'hold', ids: [6] }), /погиб/)
})

test('arrows travel before damage and respect attack interval after a round trip through JSON', () => {
  const { s, a, b, engage } = duel('archer')
  engage()
  s.step()
  assert.equal(s.battle.shots.length, 1)
  const { start, end } = s.battle.shots[0]
  s.advanceTo(end - 1)
  assert.equal(b.hp, stats.worker.hp)
  const restored = Simulation.restore(JSON.parse(JSON.stringify(s)))
  s.step()
  assert.ok(b.hp < stats.worker.hp)
  s.advanceTo(start + stats.archer.interval - 1)
  assert.equal(s.battle.shots.length, 0)
  s.step()
  assert.equal(a.swing, s.tick)
  restored.advanceTo(s.tick)
  assert.deepEqual(restored.snapshot(), s.snapshot())
})

test('damage depends on armor, siege hurts fortifications and universal ignores armor', () => {
  assert.ok(powerAgainst(50, 'magic', 'guard') > powerAgainst(50, 'pierce', 'guard'))
  assert.ok(powerAgainst(50, 'siege') > powerAgainst(50, 'normal'))
  assert.ok(powerAgainst(50, 'pierce', 'archer') > powerAgainst(50, 'normal', 'archer'))
  assert.equal(powerAgainst(50, 'universal', 'knight'), 50)
})

test('frost and siege splash affect nearby enemies, spare allies and apply different effects', () => {
  for (const role of ['mage', 'siege'] as const) {
    const { s, a, b, engage } = duel(role)
    const extra = s.units[7], ally = s.units[1]
    for (const u of [extra, ally]) Object.assign(u, { role: 'worker', x: b.x, z: u.side ? 1.4 : -1.4 }, vitals('worker'))
    engage()
    s.advanceTo(15)
    assert.ok(b.hp < extra.hp && extra.hp < stats.worker.hp)
    assert.equal(ally.hp, stats.worker.hp)
    if (role === 'mage') {
      assert.ok(extra.slow! > s.tick && b.curse! > s.tick)
      assert.equal(a.mana, stats.mage.mana - 8)
    } else assert.ok(extra.stun! > s.tick)
  }
})

test('a healer dispels poison and stun, a knight recovers some of its damage', () => {
  const { s, a } = duel('healer')
  const hurt = s.units[1]
  Object.assign(hurt, { role: 'guard', x: -5, z: 0, hp: 45, struck: 0, poison: 80, stun: 90 })
  s.advanceTo(15)
  assert.ok(hurt.hp > 45 && a.mana < stats.healer.mana)
  assert.equal(hurt.poison, undefined)
  assert.equal(hurt.stun, undefined)
  const pair = duel('knight', 'worker', 1.5)
  pair.a.hp = 100
  pair.engage()
  pair.s.step()
  assert.ok(pair.a.hp > 100)
})

test('a scout can fly over open water, avoids melee and poisons ground targets', () => {
  const { s, a, b, engage } = duel('guard', 'scout', 3)
  assert.throws(engage, /другой/)
  s.command(1, { type: 'attack', ids: [6], enemy: { type: 'unit', id: 0 } })
  s.advanceTo(10)
  assert.ok(a.poison! > s.tick)
  const before = a.hp
  s.advanceTo(20)
  assert.equal(a.hp, before - 3)
  Object.assign(b, { x: 6, z: 5 })
  s.command(1, { type: 'move', ids: [6], queue: false, target: { x: -6, z: 5 } })
  let crossed = false
  for (let i = 0; i < 50; i++) {
    s.step()
    if (Math.abs(b.x - river(b.z)) < 1 && !onBridge(b.z)) crossed = true
  }
  assert.ok(crossed && b.x < -5)
})

test('hold does not pursue, patrol reverses and following stops next to an ally', () => {
  const { s, a, b } = duel('guard')
  s.command(0, { type: 'hold', ids: [0] })
  s.advanceTo(30)
  assert.equal(a.x, -3)
  assert.equal(b.hp, stats.worker.hp)
  b.hp = 0
  s.command(0, { type: 'patrol', ids: [0], target: { x: -9, z: 0 } })
  s.advanceTo(61)
  assert.ok(a.x < -6)
  s.advanceTo(81)
  assert.ok(a.x > -6)
  const ally = s.units[1]
  Object.assign(ally, { x: -12, z: 0 }, vitals('guard'))
  s.command(0, { type: 'follow', ids: [0], ally: 1 })
  s.advanceTo(180)
  assert.ok(distance(a, ally) < 2.61)
})

test('tower attacks from a completed site, razing it clears navigation without ending the match', () => {
  const { s, a, b } = duel('siege')
  b.hp = 0
  a.x = 5
  const tower = { ...s.economy.buildings[1], id: 2, x: 12, z: 0, kind: 'tower' as const, hp: 45, built: ticks('tower') }
  s.economy.buildings.push(tower)
  assert.equal(s.nav.walkable(tower), false)
  s.command(0, { type: 'attack', ids: [0], enemy: { type: 'building', id: 2 } })
  s.advanceTo(6)
  assert.ok(s.battle.shots.some(m => m.role === 'tower'))
  s.advanceTo(40)
  assert.ok(a.hp < stats.siege.hp)
  assert.equal(s.economy.buildings.length, 2)
  assert.equal(s.battle.razed[1], 1)
  assert.equal(s.nav.walkable(tower), true)
  assert.equal(s.battle.winner, undefined)
})

test('server rejects invented recruits, invalid targets and commands for the opposing side', () => {
  const s = new Simulation()
  assert.equal(validateAction({ type: 'train', role: 'dragon', building: 2 }), null)
  assert.equal(validateAction({ ...attack, enemy: { type: 'unit', id: -1 } }), null)
  assert.equal(validateAction({ type: 'assault', ids: [1], target: { x: Infinity, z: 0 } }), null)
  assert.throws(() => s.command(0, { ...attack, ids: [0, 7] }), /своим/)
  assert.throws(() => s.command(0, { ...attack, ids: [1], enemy: { type: 'unit', id: 0 } }), /противника/)
})

test('simultaneous destruction is a draw, even if a miner is returning to the last keep', () => {
  const s = new Simulation()
  s.command(0, { type: 'gather', ids: [12], resource: 'gold' })
  s.units[12].cargo = { type: 'gold', count: 10 }
  for (const side of [0, 1] as const) {
    const target = s.economy.buildings[1 - side]
    s.battle.shots.push({ role: 'archer', side, from: { x: 0, z: 0 }, to: target, aim: { type: 'building', id: target.id },
      start: -6, end: 1, power: 3000, critical: false })
  }
  s.step()
  assert.equal(s.battle.winner, 'draw')
  assert.deepEqual(s.battle.razed, [1, 1])
})

test('a real opening with three reinforcements wins a siege and freezes the world at victory', () => {
  const s = barracks()
  for (let i = 0; i < 3; i++) s.command(0, { type: 'train', building: 2, role: 'archer' })
  s.advanceTo(720)
  s.command(0, { type: 'assault', ids: [0, 1, 2, 3, 4, 5, 18, 19, 20], target: { x: 18, z: 0 } })
  s.advanceTo(880)
  const remote = Simulation.restore(JSON.parse(JSON.stringify(s)))
  s.advanceTo(2450)
  remote.advanceTo(2450)
  assert.equal(s.battle.winner, 0)
  assert.equal(s.economy.buildings[1].hp, 0)
  assert.ok(s.battle.losses[1] >= 6)
  const done = JSON.stringify(s.snapshot())
  assert.equal(JSON.stringify(remote.snapshot()), done)
  assert.throws(() => s.command(1, { type: 'train', building: 1 }), /завершён/)
  s.step()
  assert.equal(JSON.stringify(s.snapshot()), done)
})

test('a mage reserves one slot, channels, summons a controllable unit and releases its place on expiry', () => {
  const { s, a, b } = duel('mage')
  b.hp = 0
  const cast = { type: 'summon' as const, ids: [0] }
  assert.deepEqual(validateAction(cast), cast)
  s.command(0, cast)
  assert.equal(supply(s.economy, s.units, 0).pending, 1)
  s.advanceTo(19)
  const reloaded = Simulation.restore(JSON.parse(JSON.stringify(s)))
  s.step()
  reloaded.step()
  assert.deepEqual(s.snapshot(), reloaded.snapshot())
  const w = s.units[18]
  assert.equal(w.role, 'warden')
  assert.equal(w.order?.mode, 'follow')
  assert.equal(a.mana, stats.mage.mana - abilities.summon.cost)
  assert.equal(supply(s.economy, s.units, 0).used, 2)
  assert.throws(() => s.command(0, cast), /чародей/)
  s.command(0, { type: 'hold', ids: [w.id] })
  s.advanceTo(w.expires!)
  assert.equal(w.hp, 0)
  assert.equal(s.battle.losses[0], 0)
  assert.equal(supply(s.economy, s.units, 0).used, 1)
})

test('a critical arrow interrupts an active summon, freeing reserved supply and preserving mana', () => {
  const { s, a } = duel('mage')
  s.command(0, { type: 'summon', ids: [0] })
  s.battle.shots.push({ role: 'archer', side: 1, power: 15, critical: true, start: 0, end: 8, from: { x: 2, z: 0 },
    to: { x: a.x, z: a.z }, aim: { type: 'unit', id: 0 } })
  s.advanceTo(20)
  assert.ok(a.silence! > s.tick)
  assert.equal(a.casting, undefined)
  assert.equal(supply(s.economy, s.units, 0).pending, 0)
  assert.equal(s.units.length, 18)
  assert.equal(a.mana, stats.mage.mana)
})

test('academy, workshop and barracks train each available role from their own queue', () => {
  for (const [kind, roles] of [
    ['academy', ['healer', 'mage']], ['workshop', ['scout', 'siege']], ['barracks', ['knight', 'captain']]
  ] as const) {
    const s = new Simulation()
    s.command(0, { type: 'build', ids: [12, 13, 14], kind, target: { x: -12, z: -7 } })
    s.command(0, { type: 'gather', ids: [13, 14], resource: 'gold' })
    s.command(0, { type: 'gather', ids: [12], resource: 'wood' })
    s.advanceTo(1200)
    s.command(0, { type: 'resume', ids: [12, 13, 14], building: 2 })
    s.advanceTo(1500)
    for (const role of roles) s.command(0, { type: 'train', role, building: 2 })
    assert.throws(() => s.command(0, { type: 'train', role: 'warden', building: 2 }), /здание/)
    s.advanceTo(2300)
    assert.deepEqual(s.units.slice(18).map(u => u.role), roles)
  }
})
