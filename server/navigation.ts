import { radius as footprint, type Economy } from '../shared/economy.ts'
import {arena, type MapId} from '../shared/arenas.ts'
import { distance, clamp } from '../shared/map.ts'
import { UNIT_RADIUS, type Point } from '../shared/protocol.ts'

function gridFor(mapId: MapId) {
  const { width:HALF_WIDTH, depth:HALF_DEPTH, props, water, shore, onBridge, lanes } = arena(mapId)
  const CELL = 0.5
  const WIDTH = 2 * HALF_WIDTH / CELL + 1
  const HEIGHT = 2 * HALF_DEPTH / CELL + 1
  const COUNT = WIDTH * HEIGHT
  const MIN_GAP = UNIT_RADIUS * 2
  const cells: Point[] = Array.from({ length: COUNT }, (_, index) => ({
    x: (index % WIDTH) * CELL - HALF_WIDTH,
    z: Math.floor(index / WIDTH) * CELL - HALF_DEPTH
  }))

  // A bucket covers a whole square of terrain, including its edges.
  const allObjects = props.map((p, id) => ({ ...p, id }))
  const nearby: (typeof allObjects)[] = Array.from({length:COUNT},()=>[])
  for (const obj of allObjects) {
    const span = Math.ceil((obj.radius + 1) / CELL), mid = cellOf(obj)
    for (let i=-span; i<=span; i++) for (let j=-span; j<=span; j++) {
      const k = mid + i*WIDTH + j, p = cells[k]
      if (p && Math.abs(p.x-obj.x) < obj.radius+1 && Math.abs(p.z-obj.z) < obj.radius+1) nearby[k].push(obj)
    }
  }

  function cellOf(p: Point) {
    return Math.round((p.x + HALF_WIDTH) / CELL) + WIDTH * Math.round((p.z + HALF_DEPTH) / CELL)
  }

  // Reuse the A* workspace across synchronous searches in all rooms.
  const costs = new Float64Array(COUNT)
  const parent = new Int32Array(COUNT)
  const visited = new Uint8Array(COUNT)
  const occupied = new Float32Array(COUNT)
  const queue: { index: number; priority: number }[] = []

  function push(index: number, priority: number) {
    let i = queue.length
    while (i > 0) {
      const parent = (i - 1) >> 1
      if (queue[parent].priority <= priority) break
      queue[i] = queue[parent]
      i = parent
    }
    queue[i] = { index, priority }
  }

  function pop() {
    const first = queue[0]
    const last = queue.pop()!
    if (queue.length) {
      let i = 0
      while (i * 2 + 1 < queue.length) {
        let child = i * 2 + 1
        if (queue[child + 1]?.priority < queue[child].priority) child++
        if (last.priority <= queue[child].priority) break
        queue[i] = queue[child]
        i = child
      }
      queue[i] = last
    }
    return first.index
  }

  type Grid = { free: boolean[]; edges: number[][] }

  // A grid belongs to one arrangement of obstacles. Existing games never share
  // mutable map state. Rebuild only the affected cells and their immediate edges.
  function prepare(removed: number[], extra: (Point & { radius: number })[], base?: Grid) {
    const buckets = nearby.slice()
    const changed = new Set<number>()
    function refresh(p: Point & { radius: number }, id: number) {
      const center = cellOf(p)
      const span = Math.ceil((p.radius + 1.8) / CELL)
      for (let z = -span; z <= span; z++) {
        for (let x = -span; x <= span; x++) {
          const i = center + z * WIDTH + x
          if (!buckets[i]) continue
          changed.add(i)
          buckets[i] = id >= 0 ? buckets[i].filter(o => o.id !== id)
            : [...buckets[i], { ...p, id, type: 'rock' }]
        }
      }
    }
    for (const id of removed) refresh(props[id], id)
    for (const p of extra) refresh(p, -1)
    function walkable(p: Point, margin = 0) {
      const radius = UNIT_RADIUS + margin
      if (Math.abs(p.x) > HALF_WIDTH - radius || Math.abs(p.z) > HALF_DEPTH - radius) return false
      if (!onBridge(p.z, radius) && (water(p.z) || water(p.z-radius) || water(p.z+radius)) && shore(p.x,p.z) < radius) return false
      return !buckets[cellOf(p)].some(o => (o.x - p.x) ** 2 + (o.z - p.z) ** 2 < (o.radius + radius) ** 2)
    }

    const free = base ? base.free.slice() : cells.map(p => walkable(p, 0.055))
    for (const i of changed) free[i] = walkable(cells[i], 0.055)
    function neighbors(p: Point, i: number) {
      if (!free[i]) return []
      const adjacent = []
      for (const dz of [-WIDTH, 0, WIDTH]) {
        for (const dx of [-1, 0, 1]) {
          if (!(dx || dz) || !free[i + dx] || !free[i + dz] || !free[i + dx + dz]) continue
          const next = i + dx + dz
          if (clearSegment(p, cells[next])) adjacent.push(next)
        }
      }
      return adjacent
    }
    const edges = base ? base.edges.slice() : cells.map(neighbors)
    for (const i of changed) edges[i] = neighbors(cells[i], i)

    function clearSegment(a: Point, b: Point) {
      const steps = Math.ceil(distance(a, b) / 0.18)
      for (let i = 1; i <= steps; i++) {
        const t = i / steps
        if (!walkable({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }, 0.015)) return false
      }
      return true
    }

    function nearestFree(point: Point, reserved: Point[] = [], gap = MIN_GAP): Point {
      const cx = Math.round(clamp(point.x + HALF_WIDTH, 0, 2 * HALF_WIDTH) / CELL)
      const cz = Math.round(clamp(point.z + HALF_DEPTH, 0, 2 * HALF_DEPTH) / CELL)
      for (let ring = 0; ring < WIDTH; ring++) {
        let closest: Point | undefined
        let best = Infinity
        for (let z = Math.max(0, cz - ring); z <= Math.min(HEIGHT - 1, cz + ring); z++) {
          for (let x = Math.max(0, cx - ring); x <= Math.min(WIDTH - 1, cx + ring); x++) {
            if (Math.max(Math.abs(x - cx), Math.abs(z - cz)) !== ring) continue
            const i = x + z * WIDTH
            if (!free[i] || !edges[i].length) continue
            const p = cells[i]
            const d = distance(p, point)
            if (d < best && reserved.every(other => Math.abs(p.x - other.x) >= gap ||
              Math.abs(p.z - other.z) >= gap || distance(p, other) >= gap)) {
              closest = p
              best = d
            }
          }
        }
        if (closest) return closest
      }
      throw new Error('No free cells on map')
    }

    function route(from: Point, goal: Point, avoid: (Point & { path: Point[] })[] = [], budget = Infinity): Point[] {
      // Opposite traffic keeps to opposite halves of a bridge before the groups meet.
      const crossing = from.x * goal.x < 0 && Math.abs(from.x) > 4 && Math.abs(goal.x) > 4
      if (!crossing && !avoid.length && clearSegment(from, goal)) return [goal]
      const start = cellOf(nearestFree(from))
      const end = cellOf(goal)
      costs.fill(Infinity)
      occupied.fill(0)
      visited.fill(0)
      for (const unit of avoid) {
        const center = cellOf(unit)
        for (let z = -3; z <= 3; z++) {
          for (let x = -3; x <= 3; x++) {
            const i = center + z * WIDTH + x
            if (!free[i]) continue
            const d = distance(cells[i], unit)
            if (d < MIN_GAP + 0.4) {
              const penalty = d < MIN_GAP + 0.04 ? (unit.path.length ? 5 : Infinity) : 0.5
              occupied[i] = Math.max(occupied[i], penalty)
            }
          }
        }
      }
      queue.length = 0
      costs[start] = 0
      push(start, 0)
      let closest = start
      while (queue.length) {
        const current = pop()
        // With a consistent heuristic the first pop settles the vertex. Later
        // heap entries for the same cell must not expand the neighborhood again.
        if (visited[current]) continue
        if (--budget < 0) break
        visited[current] = 1
        if (distance(cells[current], goal) < distance(cells[closest], goal)) closest = current
        if (current === end) {
          const path = [goal]
          for (let i = end; i !== start; i = parent[i]) path.push(cells[parent[i]])
          path.reverse()
          if (avoid.length) return distance(from, path[0]) < 0.3 ? path.slice(1) : path
          const smooth: Point[] = []
          let anchor = from
          for (let i = 1; i < path.length; i++) {
            const atEntrance = crossing && Math.abs(path[i - 1].x) === 4.5 && Math.abs(anchor.x) >= 4.5
            if (atEntrance || !clearSegment(anchor, path[i])) {
              anchor = path[i - 1]
              smooth.push(anchor)
            }
          }
          smooth.push(goal)
          return smooth
        }
        for (const next of edges[current]) {
          if (visited[next] || !Number.isFinite(occupied[next])) continue
          const { x, z } = cells[next]
          const lane = lanes.reduce((a,b)=>Math.abs(z-a) <= Math.abs(z-b) ? a:b)
          const laneOffset = (z - lane) * Math.sign(goal.x)
          const traffic = crossing && Math.abs(x) < 4.5 && laneOffset < 0.95 ? 1.1 : 0
          const delta = Math.abs(current - next)
          const cost = costs[current] + (delta === 1 || delta === WIDTH ? CELL : Math.SQRT2 * CELL) + occupied[next] + traffic
          if (cost >= costs[next]) continue
          parent[next] = current
          costs[next] = cost
          push(next, cost + distance(cells[next], goal))
        }
      }
      // A tightly packed group can block a corridor. Approach its nearest reachable edge.
      const approach: Point[] = []
      for (let i = closest; i !== start; i = parent[i]) approach.push(cells[i])
      return approach.reverse()
    }
    // Congestion usually clears within a few steps. Reconnect a short detour
    // to the first clear segment ahead instead of searching the whole map.
    function detour(from: Point, path: Point[], others: (Point & { path: Point[] })[]) {
      const near = others.filter(p => Math.abs(p.x - from.x) < 8 && Math.abs(p.z - from.z) < 8)
      let i = 0
      while (i < path.length - 1 && distance(from, path[i]) < 3) i++
      const chosen = path[i], d = distance(from, chosen)
      const far = d > 4
      const aim = far ? { x: from.x + (chosen.x - from.x) * 4 / d, z: from.z + (chosen.z - from.z) * 4 / d } : chosen
      const goal = nearestFree(aim, near.filter(p => !p.path.length))
      const local = route(from, goal, near, 96)
      const last = local.at(-1)
      if (!last) return path
      const resume = far || !clearSegment(last, path[i + 1] ?? chosen) ? i : i + 1
      if (resume < path.length && !clearSegment(last, path[resume])) return path
      return local.concat(path.slice(resume))
    }
    return { free, edges, walkable, nearestFree, route, detour }
  }

  const original = prepare([], [])
  type Navigation = typeof original
  const cache = new Map<string, Navigation>()
  function withObstacles(eco: Economy) {
    const removed = Object.keys(eco.left).map(Number).filter(i => eco.left[i] === 0)
    const extra = eco.buildings.filter(b => b.id >= 2).map(b => ({ x: b.x, z: b.z, radius: footprint(b) }))
    if (!removed.length && !extra.length) return original
    const key = JSON.stringify([removed, extra])
    let grid = cache.get(key)
    if (!grid) {
      grid = prepare(removed, extra, original)
      if (cache.size >= 3) cache.delete(cache.keys().next().value!)
      cache.set(key, grid)
    }
    return grid
  }
  return { original, withObstacles }
}

const layouts = new Map<MapId, ReturnType<typeof gridFor>>()
function layout(id: MapId = 'ford') {
  let grid = layouts.get(id)
  if (!grid) { grid = gridFor(id); layouts.set(id, grid) }
  return grid
}
export type Navigation = ReturnType<typeof gridFor>['original']
export function navigation(eco: Economy) { return layout(eco.mapId).withObstacles(eco) }
export const walkable: Navigation['walkable'] = (...args) => layout().original.walkable(...args)
export const nearestFree: Navigation['nearestFree'] = (...args) => layout().original.nearestFree(...args)
export const route: Navigation['route'] = (...args) => layout().original.route(...args)
