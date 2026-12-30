import assert from 'node:assert/strict'
import test from 'node:test'
import { Simulation } from '../server/simulation.ts'
import { walkable } from '../server/navigation.ts'
import { distance } from '../shared/map.ts'
import { UNIT_RADIUS } from '../shared/protocol.ts'

for (const target of [{ x: 8, z: 0 }, { x: 17, z: 11 }, { x: 13, z: -11 }]) {
  test(`opposing formations reach ${target.x}, ${target.z} without collisions`, () => {
    const sim = new Simulation()
    const redTarget = { x: -target.x, z: -target.z }
    sim.command(0, { type: 'move', ids: [0, 1, 2, 3, 4, 5], target, queue: false })
    sim.command(1, { type: 'move', ids: [6, 7, 8, 9, 10, 11], target: redTarget, queue: false })
    for (let i = 0; i < 500 && sim.units.some(u => u.path.length); i++) {
      sim.step()
      for (const unit of sim.units) {
        assert.ok(walkable(unit))
        for (const other of sim.units.slice(unit.id + 1)) {
          assert.ok(distance(unit, other) >= 2 * UNIT_RADIUS - 1e-7)
        }
      }
    }
    for (const unit of sim.units) {
      assert.equal(unit.path.length, 0)
      if (unit.role !== 'worker') assert.ok(distance(unit, unit.side ? redTarget : target) < 4)
    }
  })
}

test('shift appends a destination and stop clears the entire queue', () => {
  const sim = new Simulation()
  const unit = sim.units[0]
  sim.command(0, { type: 'move', target: { x: -6, z: 0 }, ids: [0], queue: false })
  sim.command(0, { type: 'move', target: { x: 6, z: 0 }, ids: [0], queue: true })
  assert.equal(unit.orders.length, 1)
  sim.step()
  sim.command(0, { type: 'stop', ids: [0] })
  const { x, z } = unit
  for (let i = 0; i < 50; i++) sim.step()
  assert.equal(unit.orders.length, 0)
  assert.deepEqual({ x: unit.x, z: unit.z }, { x, z })
})

test('large opposing groups use local detours without passing through troops or blocked terrain', () => {
  const sim = new Simulation()
  for (let id = 18; id < 50; id++) {
    const side = id % 2 ? 1 : 0
    const p = sim.nav.nearestFree({ x: side ? 12 : -12, z: 0 }, sim.units, 1.1)
    sim.units.push({ ...sim.units[1], id, side, ...p, path: [], orders: [] })
  }
  for (const side of [0, 1] as const) {
    const ids = sim.units.filter(u => u.side === side && u.role !== 'worker').map(u => u.id)
    sim.command(side, { type: 'assault', target: { x: side ? -18 : 18, z: 0 }, ids })
  }
  for (let i = 0; i < 240; i++) {
    sim.step()
    const living = sim.units.filter(u => u.hp)
    for (const u of living) {
      assert.ok(sim.nav.walkable(u))
      for (const v of living) if (u.id < v.id) assert.ok(distance(u, v) >= 2 * UNIT_RADIUS - 1e-7)
    }
  }
  assert.ok(sim.battle.losses[0] > 0 && sim.battle.losses[1] > 0)
})
