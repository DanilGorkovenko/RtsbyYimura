import assert from 'node:assert/strict'
import test from 'node:test'
import { Simulation } from '../server/simulation.ts'
import { validateAction } from '../server/validate.ts'
import { byNode, complete, plans, remaining, supply, ticks, upkeep, type Kind } from '../shared/economy.ts'
import { distance } from '../shared/map.ts'
import { UNIT_RADIUS } from '../shared/protocol.ts'

const ids = [12, 13, 14]
const target = { x: -12, z: -7 }
const house = { type: 'build', kind: 'house', target, ids } as const
function until(s: Simulation, ready: () => boolean, max = 600) {
  for (let t = 0; t < max && !ready(); t++) s.step()
  assert.ok(ready(), 'expected condition within ' + max + ' ticks')
}
function built(kind: Kind, point = target) {
  const s = new Simulation()
  s.command(0, { ...house, kind, target: point })
  until(s, () => complete(s.economy.buildings[2]))
  return s
}

test('gold comes from a finite mine only after delivery, and gathering repeats', () => {
  const s = new Simulation()
  const u = s.units[12]
  s.command(0, { type: 'gather', ids: [12], resource: 'gold' })
  assert.equal(u.job?.id, 2)
  until(s, () => !!u.cargo)
  assert.equal(remaining(s.economy, 2), 3490)
  assert.equal(s.economy.stocks[0].gold, 320)
  assert.deepEqual(u.cargo, { type: 'gold', count: 10 })
  s.command(0, { type: 'stop', ids: [12] })
  s.advanceTo(s.tick + 200)
  assert.equal(s.economy.stocks[0].gold, 320)
  s.command(0, { type: 'gather', ids: [12], resource: 'gold', node: 2 })
  until(s, () => s.economy.stocks[0].gold === 340)
  assert.equal(remaining(s.economy, 2), 3480)
  assert.equal(s.economy.stocks[1].gold, 320)
})

test('last load clears the tree from navigation and workers switch trees automatically', () => {
  const s = new Simulation()
  const worker = s.units[14]
  s.command(0, { type: 'gather', ids: [14], resource: 'wood' })
  const node = byNode.get(worker.job!.id)!
  s.economy.left[node.id] = 10
  assert.equal(s.nav.walkable(node), false)
  until(s, () => !!worker.cargo)
  assert.equal(remaining(s.economy, node.id), 0)
  assert.ok(s.nav.walkable(node))
  assert.equal(s.economy.stocks[0].wood, 180)
  until(s, () => s.economy.stocks[0].wood >= 200)
  assert.notEqual(worker.job?.id, node.id)
  assert.equal(byNode.get(worker.job!.id)?.type, 'wood')
  assert.throws(() => s.command(0, { type: 'gather', resource: 'wood', node: node.id, ids }), /исчерпан/)
})

test('simultaneous workers cannot overdraw the last ore and find an expansion mine', () => {
  const s = new Simulation()
  s.economy.left[2] = 10
  s.command(0, { type: 'gather', ids, resource: 'gold', node: 2 })
  until(s, () => ids.every(id => s.units[id].job?.id === 4))
  assert.equal(s.economy.stocks[0].gold, 330)
  assert.equal(remaining(s.economy, 2), 0)
  until(s, () => s.economy.stocks[0].gold >= 360)
})

test('placement and authorisation failures are atomic', () => {
  const s = new Simulation()
  const initial = JSON.stringify(s)
  assert.throws(() => s.command(0, { ...house, ids: [0] }), /рабочих/)
  assert.throws(() => s.command(1, house), /своим/)
  assert.throws(() => s.command(1, { type: 'repair', ids: [15], building: 0 }), /своё/)
  assert.throws(() => s.command(0, { type: 'gather', resource: 'wood', ids, node: 2 }))
  for (const point of [{ x: 0, z: 0 }, { x: 28, z: 19 }, s.units[0], s.economy.buildings[0], byNode.get(2)!]) {
    assert.throws(() => s.command(0, { ...house, target: point }))
  }
  assert.equal(JSON.stringify(s), initial)
  s.economy.stocks[0].wood = 34
  assert.throws(() => s.command(0, house), /ресурсов/)
  assert.deepEqual(s.economy.stocks[0], { gold: 320, wood: 34 })
  for (const order of [{ ...house, ids: [12, 12] }, { ...house, kind: 'constructor' },
    { ...house, target: { x: Infinity, z: 0 } }, { type: 'train', building: -1 },
    { type: 'gather', ids, resource: 'food' }, { type: 'trade', building: 0, sell: 'stone' }]) {
    assert.equal(validateAction(order), null)
  }
  assert.deepEqual(validateAction({ ...house, cost: 0, side: 1 }), house)
})

test('foundation blocks movement, stop pauses, resume finishes faster with a group', () => {
  const s = new Simulation()
  assert.ok(s.nav.walkable(target))
  s.command(0, { ...house, ids: [12] })
  assert.equal(s.nav.walkable(target), false)
  const b = s.economy.buildings[2]
  assert.throws(() => s.command(0, house))
  s.advanceTo(50)
  assert.ok(b.built > 0 && b.built < ticks('house'))
  const saved = b.built
  s.command(0, { type: 'stop', ids })
  s.advanceTo(200)
  assert.equal(b.built, saved)
  assert.equal(supply(s.economy, s.units, 0).limit, 12)
  s.command(0, { type: 'resume', ids, building: b.id })
  until(s, () => complete(b), 115)
  assert.equal(b.hp, plans.house.hp)
  assert.equal(supply(s.economy, s.units, 0).limit, 22)
  assert.deepEqual(s.economy.stocks[0], { gold: 260, wood: 145 })
  assert.throws(() => s.command(0, { type: 'cancel', building: b.id }))
  s.command(0, { type: 'demolish', building: b.id })
  assert.ok(s.nav.walkable(target))
  assert.equal(supply(s.economy, s.units, 0).limit, 12)
  assert.deepEqual(s.economy.stocks[0], { gold: 260, wood: 145 })
})

test('cancellation restores three quarters once, clears orders and frees the plot', () => {
  const s = new Simulation()
  s.command(0, house)
  s.advanceTo(50)
  assert.throws(() => s.command(1, { type: 'cancel', building: 2 }))
  s.command(0, { type: 'cancel', building: 2 })
  assert.deepEqual(s.economy.stocks[0], { gold: 305, wood: 171 })
  assert.ok(ids.every(id => !s.units[id].job))
  assert.ok(s.nav.walkable(target))
  assert.throws(() => s.command(0, { type: 'cancel', building: 2 }))
  s.command(0, house)
  assert.equal(s.economy.buildings[2].id, 3)
})

test('repairs stop at full health and consume only available wood', () => {
  const s = new Simulation()
  const order = { type: 'repair', ids, building: 0 } as const
  s.command(0, order)
  s.advanceTo(200)
  assert.equal(s.economy.buildings[0].hp, 1000)
  assert.equal(s.economy.stocks[0].wood, 167)
  assert.throws(() => s.command(0, order), /порядке/)
  assert.throws(() => s.command(0, { type: 'demolish', building: 0 }))
  s.economy.stocks[1].wood = 2
  s.command(1, { ...order, ids: [15, 16, 17], building: 1 })
  s.advanceTo(400)
  assert.equal(s.economy.buildings[1].hp, 790)
  assert.equal(s.economy.stocks[1].wood, 0)
})

test('queue reserves supply, refunds cancellations, recruits with unique ids and respects upkeep', () => {
  const s = new Simulation()
  const order = { type: 'train', building: 0 } as const
  for (let i = 0; i < 3; i++) s.command(0, order)
  assert.throws(() => s.command(0, order), /дом/)
  s.command(0, { type: 'untrain', building: 0 })
  assert.equal(s.economy.stocks[0].gold, 230)
  assert.deepEqual(supply(s.economy, s.units, 0), { used: 9, pending: 2, limit: 12, rate: 100 })
  s.advanceTo(139)
  assert.equal(s.units.length, 18)
  s.advanceTo(280)
  assert.equal(s.units.length, 20)
  for (const u of s.units.slice(18)) {
    assert.equal(u.role, 'worker')
    assert.equal(s.units[u.id], u)
    assert.equal(u.side, 0)
    assert.ok(s.units.every(v => v === u || distance(u, v) >= 2 * UNIT_RADIUS))
  }
  assert.deepEqual([50, 51, 80, 81, 100].map(upkeep), [100, 70, 70, 40, 40])
  s.command(0, { type: 'gather', ids: [18, 19], resource: 'gold' })
  until(s, () => s.economy.stocks[0].gold >= 250)
})

test('the mill accepts timber with a bonus and the market exchanges both ways', () => {
  const s = built('mill', { x: -20.5, z: 6 })
  const before = s.economy.stocks[0].wood
  s.command(0, { type: 'gather', ids: [12], node: 17, resource: 'wood' })
  until(s, () => s.economy.stocks[0].wood > before)
  assert.equal(s.economy.stocks[0].wood, before + 13)
  const m = built('market')
  const trade = { type: 'trade', building: 2, sell: 'gold' } as const
  assert.throws(() => m.command(1, trade))
  m.command(0, trade)
  assert.deepEqual(m.economy.stocks[0], { gold: 190, wood: 165 })
  m.command(0, { ...trade, sell: 'wood' })
  assert.deepEqual(m.economy.stocks[0], { gold: 225, wood: 115 })
})

test('second keep hires and forge speeds up repair and construction', () => {
  const k = built('keep')
  assert.equal(supply(k.economy, k.units, 0).limit, 24)
  k.command(0, { type: 'train', building: 2 })
  k.advanceTo(k.tick + 140)
  assert.ok(distance(k.units[18], target) < 6)
  const s = built('forge')
  s.command(0, { type: 'repair', ids: [12], building: 0 })
  until(s, () => s.economy.buildings[0].hp > 750)
  s.advanceTo(s.tick + 8)
  assert.equal(s.economy.buildings[0].hp, 790)
  s.command(0, { ...house, ids: [13], target: { x: -8, z: -10 } })
  until(s, () => s.economy.buildings[3].built > 0)
  assert.equal(s.economy.buildings[3].built, 1.5)
})

test('active construction, cargo, training and repairs survive a JSON checkpoint', () => {
  const s = new Simulation()
  s.command(0, { ...house, ids: [14] })
  s.command(0, { type: 'train', building: 0 })
  s.command(0, { type: 'gather', ids: [12], resource: 'gold' })
  s.command(0, { type: 'gather', ids: [13], resource: 'wood' })
  s.command(1, { type: 'repair', ids: [16], building: 1 })
  until(s, () => !!s.units[12].cargo)
  const copy = Simulation.restore(JSON.parse(JSON.stringify(s)))
  s.advanceTo(1700)
  copy.advanceTo(1700)
  assert.deepEqual(copy.snapshot(), s.snapshot())
  assert.ok(complete(copy.economy.buildings[2]))
  assert.equal(copy.economy.buildings[1].hp, 1000)
})
