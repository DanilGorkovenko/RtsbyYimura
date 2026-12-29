import stats from '../shared/units.json' with { type: 'json' }
import { distance, startingUnits } from '../shared/map.ts'
import { STEP_MS, UNIT_RADIUS, type Action, type Point, type Side, type Soldier } from '../shared/protocol.ts'
import { nearestFree, route, walkable } from './navigation.ts'

type Unit = Soldier & {
  path: Point[]
  orders: Point[]
  stalled: number
  retries: number
  closest: number
}
const clearance = UNIT_RADIUS * 2
const steering = [0, 0.42, -0.42, 0.82, -0.82, 1.2, -1.2, 1.57, -1.57]
  .map(angle => ({ cos: Math.cos(angle), sin: Math.sin(angle) }))

function advance(unit: Unit, units: Unit[]) {
  const next = unit.path[0]
  if (!next) return
  const d = distance(unit, next)
  const step = Math.min(d, stats[unit.role].speed * STEP_MS / 1000)
  const dx = (next.x - unit.x) * step / (d || 1)
  const dz = (next.z - unit.z) * step / (d || 1)
  const close = units.filter(other => other !== unit && distance(unit, other) < clearance + step + 0.1)
  unit.closest = Math.min(unit.closest, d)
  for (const angle of steering) {
    const candidate = {
      x: unit.x + dx * angle.cos - dz * angle.sin,
      z: unit.z + dz * angle.cos + dx * angle.sin
    }
    if (!walkable(candidate) || close.some(other => distance(candidate, other) < clearance)) continue
    unit.x = candidate.x
    unit.z = candidate.z
    break
  }
  if (distance(unit, next) < 0.045) {
    unit.path.shift()
    unit.closest = Infinity
    unit.stalled = 0
  } else if (distance(unit, next) < unit.closest - 0.025) {
    unit.closest = distance(unit, next)
    unit.stalled = 0
  } else {
    unit.stalled++
  }
  if (unit.stalled >= 5) {
    const others = units.filter(other => other !== unit)
    const goal = nearestFree(unit.path.at(-1)!, others.filter(other => !other.path.length))
    unit.closest = Infinity
    unit.retries++
    unit.path = unit.retries > 20 ? [] : route(unit, goal, others)
    unit.stalled = 0
  }
  if (!unit.path.length && unit.orders.length) {
    unit.path = route(unit, unit.orders.shift()!)
    unit.closest = Infinity
    unit.retries = 0
  }
}

export class Simulation {
  tick = 0
  units: Unit[] = startingUnits().map(unit => ({
    ...unit, path: [], orders: [], stalled: 0, retries: 0, closest: Infinity
  }))

  // Checkpoints come from authoritative storage, never from a player.
  static restore(checkpoint: Checkpoint) {
    const world = new Simulation()
    world.tick = checkpoint.tick
    world.units = checkpoint.units
    // JSON serializes the "no waypoint yet" sentinel Infinity as null.
    for (const u of world.units) if (u.closest == null) u.closest = Infinity
    return world
  }

  advanceTo(tick: number) {
    while (this.tick < tick) {
      if (this.units.every(u => !u.path.length)) {
        this.tick = tick
        break
      }
      this.step()
    }
  }

  snapshot() {
    return {
      type: 'snapshot' as const, tick: this.tick,
      units: this.units.map(({ id, x, z, path }) => ({ id, x, z, moving: path.length > 0 }))
    }
  }

  command(side: Side, action: Action) {
    const squad = this.units.filter(unit => action.ids.includes(unit.id))
    if (!squad.length || squad.length !== action.ids.length || squad.some(u => u.side !== side)) {
      throw new Error('Можно отдавать приказы только своим бойцам')
    }
    if (action.type === 'stop') {
      for (const unit of squad) {
        unit.path = []
        unit.orders = []
        unit.stalled = 0
      }
      return
    }
    if (action.queue && squad.some(unit => unit.orders.length >= 12)) {
      throw new Error('Очередь заполнена')
    }
    const target = nearestFree(action.target)
    const reserved = this.units.filter(u => !squad.includes(u)).map(u => u.orders.at(-1) ?? u.path.at(-1) ?? u)
    const columns = Math.min(3, squad.length)
    const rows = Math.ceil(squad.length / columns)
    const facing = target.x >= squad.reduce((sum, u) => sum + u.x, 0) / squad.length ? 1 : -1
    squad.sort((a, b) => Number(a.role === 'archer') - Number(b.role === 'archer') || a.z - b.z)
    squad.forEach((unit, i) => {
      const row = Math.floor(i / columns)
      const inRow = Math.min(columns, squad.length - row * columns)
      const goal = nearestFree({
        x: target.x + ((rows - 1) / 2 - row) * facing * 1.9,
        z: target.z + (i % columns - (inRow - 1) / 2) * 2
      }, reserved, 1.35)
      reserved.push(goal)
      if (action.queue && unit.path.length) {
        unit.orders.push(goal)
      } else {
        unit.path = route(unit, goal)
        unit.closest = Infinity
        unit.retries = 0
        unit.stalled = 0
        unit.orders = []
      }
    })
    return target
  }

  step() {
    this.tick++
    for (const unit of this.units) advance(unit, this.units)
  }
}

export type Checkpoint = Pick<Simulation, 'tick' | 'units'>
