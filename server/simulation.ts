import stats from '../shared/units.json' with { type: 'json' }
import { distance, startingUnits } from '../shared/map.ts'
import { STEP_MS, UNIT_RADIUS, type Action, type Point, type Side, type Soldier } from '../shared/protocol.ts'
import { navigation, type Navigation } from './navigation.ts'
import {
  byNode, complete, initialEconomy, nodes, placement, plans, radius, remaining, snapped, supply, ticks,
  type Cargo, type Job, type Resource, type Structure
} from '../shared/economy.ts'

type Unit = Soldier & {
  job?: Job
  cargo?: Cargo
  path: Point[]
  orders: Point[]
  stalled: number
  retries: number
  closest: number
}
const clearance = UNIT_RADIUS * 2
const steering = [0, 0.42, -0.42, 0.82, -0.82, 1.2, -1.2, 1.57, -1.57]
  .map(angle => ({ cos: Math.cos(angle), sin: Math.sin(angle) }))

function advance(unit: Unit, units: Unit[], nav: Navigation) {
  const { nearestFree, route, walkable } = nav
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
    unit.path = route(unit, nearestFree(unit.orders.shift()!))
    unit.closest = Infinity
    unit.retries = 0
  }
}

function recruit(unit: Soldier): Unit {
  return { ...unit, path: [], orders: [], stalled: 0, retries: 0, closest: Infinity }
}

function stand(u: Unit) {
  u.path = []
  u.orders = []
  u.closest = Infinity
  u.stalled = u.retries = 0
}

function assign(u: Unit, job?: Job) {
  stand(u)
  u.job = job
}

export class Simulation {
  tick = 0
  units = startingUnits().map(recruit)
  economy = initialEconomy()
  #grid?: Navigation
  get nav() { return this.#grid ??= navigation(this.economy) }

  // Checkpoints come from authoritative storage, never from a player.
  static restore(checkpoint: Checkpoint) {
    const world = new Simulation()
    world.tick = checkpoint.tick
    world.units = checkpoint.units
    world.economy = checkpoint.economy ?? initialEconomy()
    if (!checkpoint.economy) world.units.push(...startingUnits().slice(12).map(recruit))
    // JSON serializes the "no waypoint yet" sentinel Infinity as null.
    for (const u of world.units) if (u.closest == null) u.closest = Infinity
    return world
  }

  advanceTo(tick: number) {
    while (this.tick < tick) {
      if (this.units.every(u => !u.path.length && !u.job) && this.economy.buildings.every(b => !b.queue)) {
        this.tick = tick
        break
      }
      this.step()
    }
  }

  snapshot() {
    return {
      type: 'snapshot' as const, tick: this.tick,
      economy: this.economy,
      units: this.units.map(({ id, x, z, role, side, job, cargo, path }) => ({
        id, x, z, role, side, job, cargo, moving: path.length > 0
      }))
    }
  }

  command(side: Side, action: Action): Point | undefined {
    if (!('ids' in action)) {
      this.manage(side, action)
      return
    }
    const squad = this.units.filter(unit => action.ids.includes(unit.id))
    if (!squad.length || squad.length !== action.ids.length || squad.some(u => u.side !== side)) {
      throw new Error('Можно отдавать приказы только своим бойцам')
    }
    if (action.type === 'stop') {
      for (const unit of squad) assign(unit)
      return
    }
    if (action.type !== 'move') {
      if (squad.some(u => u.role !== 'worker')) throw new Error('Выберите рабочих')
      const eco = this.economy
      if (action.type === 'gather') {
        const choices = squad.map(u => action.node === undefined ? this.closestResource(u, action.resource) : byNode.get(action.node))
        if (choices.some(n => !n || n.type !== action.resource || !remaining(eco, n.id))) throw new Error('Источник исчерпан')
        squad.forEach((u, i) => assign(u, { task: 'gather', id: choices[i]!.id, elapsed: 0 }))
        return { x: choices[0]!.x, z: choices[0]!.z }
      }
      if (action.type === 'build') {
        const point = snapped(action.target)
        const error = placement(eco, this.units, side, action.kind, point)
        if (error) throw new Error(error)
        const spec = plans[action.kind]
        const b: Structure = { ...point, kind: action.kind, side, id: eco.nextBuilding++,
          built: 0, hp: 1, queue: 0, training: 0 }
        eco.stocks[side].gold -= spec.gold
        eco.stocks[side].wood -= spec.wood
        eco.buildings.push(b)
        this.#grid = undefined
        for (const u of squad) assign(u, { task: 'build', id: b.id, elapsed: 0 })
        // Units en route across the new foundation need fresh waypoints.
        for (const u of this.units) {
          if (u.path.length) u.path = this.nav.route(u, this.nav.nearestFree(u.path.at(-1)!))
        }
        return point
      }
      const b = this.owned(side, action.building)
      if (action.type === 'resume' && complete(b)) throw new Error('Здание уже готово')
      if (action.type === 'repair') {
        if (!complete(b)) throw new Error('Сначала завершите постройку')
        if (b.hp >= plans[b.kind].hp) throw new Error('Здание уже в порядке')
        if (!eco.stocks[side].wood) throw new Error('Нужна древесина для ремонта')
      }
      for (const u of squad) assign(u, { task: action.type === 'resume' ? 'build' : 'repair', id: b.id, elapsed: 0 })
      return { x: b.x, z: b.z }
    }
    const { nearestFree, route } = this.nav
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
      unit.job = undefined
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

  private owned(side: Side, id: number) {
    const building = this.economy.buildings.find(b => b.id === id && b.side === side)
    if (!building) throw new Error('Выберите своё здание')
    return building
  }

  private manage(side: Side, action: Exclude<Action, { ids: number[] }>) {
    const eco = this.economy
    const b = this.owned(side, action.building)
    const spec = plans[b.kind]
    const stock = eco.stocks[side]
    if (action.type === 'cancel' || action.type === 'demolish') {
      if (b.id < 2) throw new Error('Начальную крепость нельзя снести')
      if (action.type === 'cancel' && complete(b)) throw new Error('Строительство завершено')
      if (action.type === 'demolish' && !complete(b)) throw new Error('Здание ещё строится')
      if (b.queue) throw new Error('Сначала отмените наём')
      if (!complete(b)) {
        stock.gold += Math.floor(spec.gold * 0.75)
        stock.wood += Math.floor(spec.wood * 0.75)
      }
      eco.buildings.splice(eco.buildings.indexOf(b), 1)
      for (const u of this.units) {
        if (u.job && u.job.task !== 'gather' && u.job.id === b.id) assign(u)
        if (u.job?.task === 'gather' && u.cargo) stand(u)
      }
      this.#grid = undefined
      return
    }
    if (!complete(b)) throw new Error('Здание ещё строится')
    if (action.type === 'trade') {
      if (b.kind !== 'market') throw new Error('Нужен рынок')
      if (stock[action.sell] < 50) throw new Error('Недостаточно ресурсов для обмена')
      stock[action.sell] -= 50
      stock[action.sell === 'gold' ? 'wood' : 'gold'] += 35
      return
    }
    if (b.kind !== 'keep') throw new Error('Рабочих нанимают в крепости')
    if (action.type === 'train') {
      const { used, limit, pending } = supply(eco, this.units, side)
      if (used + pending >= limit) throw new Error(limit < 100 ? 'Постройте ещё один дом' : 'Достигнут предел населения')
      if (b.queue >= 5) throw new Error('Очередь найма заполнена')
      if (stock.gold < stats.worker.gold) throw new Error('Не хватает золота')
      stock.gold -= stats.worker.gold
      b.queue++
    } else if (action.type === 'untrain') {
      if (!b.queue) throw new Error('Очередь пуста')
      stock.gold += stats.worker.gold
      if (!--b.queue) b.training = 0
    }
  }

  private closestResource(unit: Unit, type: Resource) {
    let best: typeof nodes[number] | undefined
    let min = Infinity
    for (const n of nodes) {
      if (n.type !== type || !remaining(this.economy, n.id)) continue
      const d = distance(n, unit)
      if (d < min) { best = n; min = d }
    }
    return best
  }

  private approach(u: Unit, point: Point, size: number) {
    if (distance(u, point) <= size + 1.28) {
      if (u.path.length) stand(u)
      return true
    }
    if (u.path.length || (u.retries && (this.tick + u.id) % 20)) return false
    const angle = Math.atan2(u.z - point.z, u.x - point.x)
    const reserved = this.units.filter(v => v !== u).map(v => v.path.at(-1) ?? v)
    let goal: Point | undefined
    for (const turn of [0, 0.55, -0.55, 1.1, -1.1, 1.7, -1.7, 2.4, -2.4, Math.PI]) {
      const p = this.nav.nearestFree({
        x: point.x + Math.cos(angle + turn) * (size + 0.86),
        z: point.z + Math.sin(angle + turn) * (size + 0.86)
      }, reserved, 1.02)
      if (distance(point, p) <= size + 1.2) { goal = p; break }
    }
    if (!goal) { u.retries = 1; return false }
    u.path = this.nav.route(u, goal)
    u.retries = u.path.length ? 0 : 1
    u.closest = Infinity
    return false
  }

  private gather(u: Unit, job: Job) {
    const eco = this.economy
    if (u.cargo) {
      const kind = u.cargo.type
      const drop = eco.buildings.filter(b => b.side === u.side && complete(b) &&
        (b.kind === 'keep' || (kind === 'wood' && b.kind === 'mill')))
        .sort((a, b) => (distance(a, u) - radius(a)) - (distance(b, u) - radius(b)))[0]
      if (!this.approach(u, drop, radius(drop))) return
      const bonus = kind === 'gold' ? supply(eco, this.units, u.side).rate : drop.kind === 'mill' ? 130 : 100
      eco.stocks[u.side][kind] += Math.floor(u.cargo.count * bonus / 100)
      u.cargo = undefined
      job.elapsed = 0
      return
    }
    const node = byNode.get(job.id)!
    const left = remaining(eco, node.id)
    if (!left) {
      const replacement = this.closestResource(u, node.type)
      assign(u, replacement && { task: 'gather', id: replacement.id, elapsed: 0 })
      return
    }
    if (!this.approach(u, node, node.radius)) return
    if (++job.elapsed < (node.type === 'wood' ? 52 : 44)) return
    const count = Math.min(10, left)
    u.cargo = { type: node.type, count }
    job.elapsed = 0
    eco.left[node.id] = left - count
    if (!eco.left[node.id]) this.#grid = undefined
  }

  private work(u: Unit, job: Job) {
    if (job.task === 'gather') return this.gather(u, job)
    const eco = this.economy
    const b = eco.buildings.find(b => b.id === job.id)
    if (!b || (job.task === 'build' ? complete(b) : b.hp >= plans[b.kind].hp)) return assign(u)
    if (!this.approach(u, b, radius(b))) return
    const rate = eco.buildings.some(v => v.side === u.side && v.kind === 'forge' && complete(v)) ? 1.5 : 1
    if (job.task === 'build') {
      const total = ticks(b.kind)
      b.built = Math.min(total, b.built + rate)
      b.hp = Math.max(1, Math.floor(b.built * plans[b.kind].hp / total))
    } else {
      const stock = eco.stocks[u.side]
      if (!stock.wood) return assign(u)
      job.elapsed += rate
      if (job.elapsed >= 12) {
        job.elapsed -= 12
        stock.wood--
        b.hp = Math.min(plans[b.kind].hp, b.hp + 20)
      }
    }
    if (b.hp === plans[b.kind].hp) {
      for (const v of this.units) if (v.job?.task === job.task && v.job.id === b.id) assign(v)
    }
  }

  step() {
    this.tick++
    for (const b of this.economy.buildings) {
      if (!b.queue || ++b.training < stats.worker.seconds * 1000 / STEP_MS) continue
      const { used, limit } = supply(this.economy, this.units, b.side)
      if (used >= limit) { b.training--; continue }
      const p = this.nav.nearestFree({ x: b.x + (b.side ? -3.9 : 3.9), z: b.z }, this.units, 1.1)
      this.units.push(recruit({ id: this.units.length, role: 'worker', side: b.side, ...p }))
      b.queue--
      b.training = 0
    }
    for (const u of this.units) {
      if (u.job) this.work(u, u.job)
      if (u.path.length) advance(u, this.units, this.nav)
    }
  }
}

export type Checkpoint = Pick<Simulation, 'tick' | 'units' | 'economy'>
