import { adventure, initCamps, runAdventure } from './adventure.ts'
import { canHit, endCombatTick, fight, getTarget, startCombatTick } from './combat.ts'
import { alive, newBattle, point, troops, vitals, type Order, type Vitals } from '../shared/combat.ts'
import abilities from '../shared/abilities.json' with { type: 'json' }
import stats from '../shared/units.json' with { type: 'json' }
import {arena, type MapId} from '../shared/arenas.ts'
import { distance, startingUnits } from '../shared/map.ts'
import { STEP_MS, UNIT_RADIUS, type Action, type Point, type Side, type Soldier } from '../shared/protocol.ts'
import { navigation, type Navigation } from './navigation.ts'
import {
  resources, complete, initialEconomy, placement, plans, radius, remaining, snapped, supply, ticks,
  type Cargo, type Job, type Resource, type Structure
} from '../shared/economy.ts'

export type Unit = Soldier & Vitals & {
  job?: Job
  cargo?: Cargo
  path: Point[]
  orders: (Point & { next?: Order })[]
  stalled: number
  retries: number
  closest: number
}
const clearance = UNIT_RADIUS * 2
const steering = [0, 0.42, -0.42, 0.82, -0.82, 1.2, -1.2, 1.57, -1.57]
  .map(angle => ({ cos: Math.cos(angle), sin: Math.sin(angle) }))

function advance(unit: Unit, units: Unit[], nav: Navigation, tick: number) {
  const { nearestFree, route, walkable } = nav
  const next = unit.path[0]
  if (!next) return
  const d = distance(unit, next)
  const step = Math.min(d, stats[unit.role].speed * STEP_MS / 1000 * ((unit.slow ?? 0) > tick ? abilities.frost.speed : 1))
  const dx = (next.x - unit.x) * step / (d || 1)
  const dz = (next.z - unit.z) * step / (d || 1)
  const airborne = stats[unit.role].flying
  const close = units.filter(other => other !== unit && other.hp && airborne === stats[other.role].flying &&
    Math.abs(unit.x - other.x) < clearance + step + 0.1 && Math.abs(unit.z - other.z) < clearance + step + 0.1)
  unit.closest = Math.min(unit.closest, d)
  for (const angle of steering) {
    const candidate = {
      x: unit.x + dx * angle.cos - dz * angle.sin,
      z: unit.z + dz * angle.cos + dx * angle.sin
    }
    if ((!airborne && !walkable(candidate)) || close.some(other => distance(candidate, other) < clearance)) continue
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
    const others = units.filter(other => other !== unit && other.hp && stats[other.role].flying === airborne)
    unit.closest = Infinity
    unit.retries++
    if (unit.retries > 20) unit.path = []
    else if (airborne) unit.path = [unit.path.at(-1)!]
    else if (others.length > 32 && unit.retries !== 15) unit.path = nav.detour(unit, unit.path, others)
    else unit.path = route(unit, nearestFree(unit.path.at(-1)!, others.filter(other => !other.path.length)), others)
    unit.stalled = 0
  }
}

export function recruit(unit: Soldier): Unit {
  return { ...unit, ...vitals(unit.role), path: [], orders: [], stalled: 0, retries: 0, closest: Infinity }
}

function stand(u: Unit) {
  u.path = []
  u.orders = []
  u.closest = Infinity
  u.stalled = u.retries = 0
}

function assign(u: Unit, job?: Job) {
  stand(u)
  delete u.casting
  u.job = job
  u.focus = u.order = undefined
}

export class Simulation {
  tick = 0
  units: Unit[]
  economy: ReturnType<typeof initialEconomy>
  get map() { return arena(this.economy.mapId) }
  get resources() { return resources(this.economy.mapId) }
  battle = newBattle()
  #grid?: Navigation
  get nav() { return this.#grid ??= navigation(this.economy) }

  constructor(withCamps = false, mapId: MapId = 'ford') {
    this.economy = initialEconomy(mapId)
    this.units = startingUnits(this.map.base).map(recruit)
    if (withCamps) initCamps(this)
  }

  // Checkpoints come from authoritative storage, never from a player.
  static restore(checkpoint: Checkpoint) {
    const world = new Simulation(false, checkpoint.economy?.mapId)
    world.tick = checkpoint.tick
    world.units = checkpoint.units
    world.battle = { ...newBattle(), ...checkpoint.battle }
    world.battle.tick = checkpoint.tick
    for (const u of world.units) if (u.hp === undefined) Object.assign(u, vitals(u.role))
    world.economy = checkpoint.economy ?? initialEconomy()
    world.economy.mapId ??= 'ford'
    if (!checkpoint.economy) world.units.push(...startingUnits().slice(12).map(recruit))
    // JSON serializes the "no waypoint yet" sentinel Infinity as null.
    for (const u of world.units) if (u.closest == null) u.closest = Infinity
    return world
  }

  advanceTo(tick: number) {
    while (this.tick < tick && this.battle.winner === undefined) this.step()
  }

  snapshot() {
    return {
      type: 'snapshot' as const, tick: this.tick, battle: this.battle,
      economy: this.economy,
      units: this.units.map(({ path, orders, stalled, retries, closest, ...unit }) => ({
        ...unit, order: unit.order, focus: unit.focus, job: unit.job, cargo: unit.cargo, moving: path.length > 0
      }))
    }
  }

  walk(u: Unit, dest: Point) {
    u.path = stats[u.role].flying ? [point(dest)] : this.nav.route(u, this.nav.nearestFree(dest))
    u.closest = Infinity
    u.retries = u.stalled = 0
  }

  finishOrder(u: Unit) {
    const next = u.orders.shift()
    u.order = next?.next
    u.focus = undefined
    u.path = []
    u.closest = Infinity
    u.retries = u.stalled = 0
    if (next && !next.next) this.walk(u, next)
  }

  private direct(u: Unit, dest: Point, queue: boolean, order?: Order) {
    if (queue && (u.order && u.order.mode !== 'hold' || u.path.length && !u.job || u.focus)) {
      u.orders.push({ ...point(dest), next: order })
      return
    }
    assign(u)
    u.order = order
    if (!order || order.mode === 'patrol' || order.mode === 'assault') this.walk(u, dest)
  }

  command(side: Side, action: Action): Point | undefined {
    if (this.battle.winner !== undefined) throw new Error('Матч завершён')
    if (action.type === 'hireHero' || 'hero' in action) return adventure(this, side, action)
    if (!('ids' in action)) {
      this.manage(side, action)
      return
    }
    let squad = this.units.filter(unit => action.ids.includes(unit.id))
    if (!squad.length || squad.length !== action.ids.length || squad.some(u => u.side !== side)) {
      throw new Error('Можно отдавать приказы только своим бойцам')
    }
    squad = squad.filter(alive)
    if (!squad.length) throw new Error('Отряд погиб')
    if ('queue' in action && action.queue && squad.some(u => u.orders.length >= 12)) throw new Error('Очередь заполнена')
    if (action.type === 'stop' || action.type === 'hold') {
      for (const u of squad) {
        assign(u)
        if (action.type === 'hold') u.order = { mode: 'hold' }
      }
      return
    }
    if (action.type === 'summon') {
      const mage = squad.find(u => u.role === 'mage' && !u.casting && u.mana >= abilities.summon.cost &&
        (u.stun ?? 0) <= this.tick && (u.silence ?? 0) <= this.tick && (u.summonReady ?? 0) <= this.tick)
      if (!mage) throw new Error('Для призыва нужен готовый чародей с ' + abilities.summon.cost + ' маны')
      const food = supply(this.economy, this.units, side)
      if (food.used + food.pending >= food.limit) throw new Error('Стражу нужно свободное место в армии')
      mage.casting = this.tick + abilities.summon.castSeconds * 1000 / STEP_MS
      return
    }
    if (action.type === 'attack') {
      const v = getTarget(this, action.enemy)
      if (!v || v.side === side) throw new Error('Укажите живого противника')
      const capable = squad.filter(u => canHit(u, v))
      if (!capable.length) throw new Error('По этой цели нужен другой отряд')
      for (const u of capable) this.direct(u, v, !!action.queue, { mode: 'attack', enemy: action.enemy })
      for (const u of squad) if (u.role === 'healer') this.direct(u, capable[0], !!action.queue, { mode: 'follow', ally: capable[0].id })
      return point(v)
    }
    if (action.type === 'follow') {
      const v = this.units[action.ally]
      if (!v?.hp || v.side !== side || squad.every(u => u.id === v.id)) throw new Error('Укажите другого союзника')
      for (const u of squad) if (u !== v) this.direct(u, v, !!action.queue, { mode: 'follow', ally: v.id })
      return point(v)
    }
    if (action.type === 'gather' || action.type === 'build' || action.type === 'repair' || action.type === 'resume') {
      if (squad.some(u => u.role !== 'worker')) throw new Error('Выберите рабочих')
      const eco = this.economy
      if (action.type === 'gather') {
        const choices = squad.map(u => action.node === undefined ? this.closestResource(u, action.resource) : this.resources.byNode.get(action.node))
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
          if (u.path.length && !stats[u.role].flying) this.walk(u, u.path.at(-1)!)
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
    if (!('target' in action)) throw new Error('Некорректная команда')
    const { nearestFree } = this.nav
    const target = squad.every(u => stats[u.role].flying) ? point(action.target) : nearestFree(action.target)
    const reserved = this.units.filter(u => u.hp && !squad.includes(u)).map(u => u.orders.at(-1) ?? u.path.at(-1) ?? u)
    const columns = Math.min(squad.length, Math.max(3, Math.ceil(Math.sqrt(squad.length))))
    const rows = Math.ceil(squad.length / columns)
    const dx = target.x - squad.reduce((sum, u) => sum + u.x, 0) / squad.length
    const dz = target.z - squad.reduce((sum, u) => sum + u.z, 0) / squad.length
    const vertical = Math.abs(dz) > Math.abs(dx) && Math.abs(dx) < 7
    const facing = (vertical ? dz : dx) >= 0 ? 1 : -1
    const line = (u: Unit) => stats[u.role].mana ? 2 : stats[u.role].reach > 3 ? 1 : 0
    squad.sort((a, b) => line(a) - line(b) || (vertical ? a.x - b.x : a.z - b.z))
    squad.forEach((u, i) => {
      const row = Math.floor(i / columns)
      const inRow = Math.min(columns, squad.length - row * columns)
      const depth = ((rows - 1) / 2 - row) * facing * 1.9
      const across = (i % columns - (inRow - 1) / 2) * 2
      const goal = stats[u.role].flying && squad.length === 1 ? target : nearestFree({
        x: target.x + (vertical ? across : depth),
        z: target.z + (vertical ? depth : across)
      }, reserved, 1.35)
      reserved.push(goal)
      this.direct(u, goal, !!action.queue, action.type === 'move' ? undefined :
        { mode: action.type, to: goal, from: point(u) })
    })
    return target
  }

  removeBuilding(b: Structure) {
    this.economy.buildings.splice(this.economy.buildings.indexOf(b), 1)
    for (const u of this.units) {
      if (u.job && u.job.task !== 'gather' && u.job.id === b.id) assign(u)
      if (u.job?.task === 'gather' && u.cargo) stand(u)
    }
    this.#grid = undefined
  }

  private owned(side: Side, id: number) {
    const building = this.economy.buildings.find(b => b.id === id && b.side === side)
    if (!building) throw new Error('Выберите своё здание')
    return building
  }

  private manage(side: Side, action: Exclude<Action, { ids: number[] } | { hero: number } | { type: 'hireHero' }>) {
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
      this.removeBuilding(b)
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
    if (!troops[b.kind]) throw new Error('Здесь нельзя нанимать отряды')
    const recruits = b.recruits ?? Array(b.queue).fill('worker')
    if (action.type === 'train') {
      const role = action.role ?? 'worker'
      if (!troops[b.kind]!.includes(role)) throw new Error('Выберите подходящее здание для найма')
      const unit = stats[role]
      const { used, limit, pending } = supply(eco, this.units, side)
      if (used + pending >= limit) throw new Error(limit < 100 ? 'Постройте ещё один дом' : 'Достигнут предел населения')
      if (b.queue >= 5) throw new Error('Очередь найма заполнена')
      if (stock.gold < unit.gold || stock.wood < unit.wood) throw new Error('Не хватает ресурсов для найма')
      stock.gold -= unit.gold
      stock.wood -= unit.wood
      recruits.push(role)
      b.queue++
    } else if (action.type === 'untrain') {
      if (!b.queue) throw new Error('Очередь пуста')
      const unit = stats[recruits.pop()! as keyof typeof stats]
      stock.gold += unit.gold
      stock.wood += unit.wood
      if (!--b.queue) b.training = 0
    }
    b.recruits = recruits
  }

  private closestResource(unit: Unit, type: Resource) {
    const { nodes } = this.resources
    let best: typeof nodes[number] | undefined
    let min = Infinity
    for (const n of nodes) {
      if (n.type !== type || !remaining(this.economy, n.id)) continue
      const d = distance(n, unit)
      if (d < min) { best = n; min = d }
    }
    return best
  }

  approach(u: Unit, point: Point, size: number, combat = false) {
    if (distance(u, point) <= size + 1.28) {
      if (u.path.length) stand(u)
      return true
    }
    if (u.path.length || (u.retries && (this.tick + u.id) % 20)) return false
    if (stats[u.role].flying) {
      this.walk(u, point)
      return false
    }
    const angle = Math.atan2(u.z - point.z, u.x - point.x)
    const reserved = this.units.filter(v => v.hp && v !== u && !stats[v.role].flying).map(v => v.path.at(-1) ?? v)
    let goal: Point | undefined
    for (const turn of [0, 0.55, -0.55, 1.1, -1.1, 1.7, -1.7, 2.4, -2.4, Math.PI]) {
      const p = this.nav.nearestFree({
        x: point.x + Math.cos(angle + turn) * (size + 0.86),
        z: point.z + Math.sin(angle + turn) * (size + 0.86)
      }, reserved, 1.02)
      if (distance(point, p) <= size + 1.2) { goal = p; break }
    }
    if (!goal && combat) goal = this.nav.nearestFree(point, reserved)
    if (!goal) { u.retries = 1; return false }
    u.path = this.nav.route(u, goal)
    u.retries = u.path.length ? 0 : 1
    u.closest = Infinity
    return false
  }

  private gather(u: Unit, job: Job) {
    if (u.side === 2) return
    const eco = this.economy
    if (u.cargo) {
      const kind = u.cargo.type
      const drop = eco.buildings.filter(b => b.side === u.side && b.hp && complete(b) &&
        (b.kind === 'keep' || (kind === 'wood' && b.kind === 'mill')))
        .sort((a, b) => (distance(a, u) - radius(a)) - (distance(b, u) - radius(b)))[0]
      if (!drop || !this.approach(u, drop, radius(drop))) return
      const bonus = kind === 'gold' ? supply(eco, this.units, u.side).rate : drop.kind === 'mill' ? 130 : 100
      eco.stocks[u.side][kind] += Math.floor(u.cargo.count * bonus / 100)
      u.cargo = undefined
      job.elapsed = 0
      return
    }
    const node = this.resources.byNode.get(job.id)!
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
    if (u.side === 2) return
    if (job.task === 'gather') return this.gather(u, job)
    const eco = this.economy
    const b = eco.buildings.find(b => b.id === job.id)
    if (!b || !b.hp || (job.task === 'build' ? complete(b) : b.hp >= plans[b.kind].hp)) return assign(u)
    if (!this.approach(u, b, radius(b))) return
    const rate = eco.buildings.some(v => v.side === u.side && v.kind === 'forge' && complete(v)) ? 1.5 : 1
    if (job.task === 'build') {
      const total = ticks(b.kind)
      const progressHP = () => Math.max(1, Math.floor(b.built * plans[b.kind].hp / total))
      const before = progressHP()
      b.built = Math.min(total, b.built + rate)
      b.hp += progressHP() - before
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
    if (job.task === 'build' ? complete(b) : b.hp === plans[b.kind].hp) {
      for (const v of this.units) if (v.job?.task === job.task && v.job.id === b.id) assign(v)
    }
  }

  private summon(mage: Unit) {
    if (mage.side === 2) return
    delete mage.casting
    const { used, limit } = supply(this.economy, this.units, mage.side)
    if (used >= limit) return
    const p = this.nav.nearestFree({ x: mage.x + (mage.side ? -1.5 : 1.5), z: mage.z }, this.units.filter(alive), 1.2)
    const guardian = recruit({ ...p, side: mage.side, role: 'warden', id: this.units.length })
    mage.mana -= abilities.summon.cost
    mage.summonReady = this.tick + abilities.summon.cooldown * 1000 / STEP_MS
    guardian.expires = this.tick + abilities.summon.duration * 1000 / STEP_MS
    guardian.order = { mode: 'follow', ally: mage.id }
    this.units.push(guardian)
    this.battle.effects.push({ ...point(p), tick: this.tick, side: mage.side, kind: 'frost', value: 0 })
  }

  step() {
    if (this.battle.winner !== undefined) return
    this.tick++
    startCombatTick(this)
    runAdventure(this)
    for (const b of this.economy.buildings) {
      const role = b.recruits?.[0] ?? 'worker'
      if (!b.hp || !b.queue || ++b.training < stats[role].seconds * 1000 / STEP_MS) continue
      const { used, limit } = supply(this.economy, this.units, b.side)
      if (used >= limit) { b.training--; continue }
      const p = this.nav.nearestFree({ x: b.x + (b.side ? -1 : 1) * (radius(b) + 0.75), z: b.z }, this.units.filter(alive), 1.1)
      this.units.push(recruit({ id: this.units.length, role, side: b.side, ...p }))
      b.recruits?.shift()
      b.queue--
      b.training = 0
    }
    // Rotate the first mover so that each side can act first on successive ticks.
    const n = this.units.length
    for (let i = 0; i < n; i++) {
      const u = this.units[this.tick % 2 ? i : n - 1 - i]
      if (!u.hp || (u.stun ?? 0) > this.tick) continue
      if (u.casting) {
        if (this.tick >= u.casting) this.summon(u)
        continue
      }
      if (u.job) this.work(u, u.job)
      else fight(this, u)
      if (u.path.length) {
        advance(u, this.units, this.nav, this.tick)
        if (!u.path.length && !u.job && !u.order && !u.orders.length && !u.focus && u.side !== 2 && u.role !== 'worker') u.order = { mode: 'hold' }
      }
      if (!u.path.length && !u.job && !u.focus && !u.order && u.orders.length) this.finishOrder(u)
    }
    endCombatTick(this)
  }
}

export type Checkpoint = Pick<Simulation, 'tick' | 'units' | 'economy' | 'battle'>
