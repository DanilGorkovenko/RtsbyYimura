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
