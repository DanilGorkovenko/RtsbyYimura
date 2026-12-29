import { HALF_WIDTH, HALF_DEPTH, WATER_WIDTH, onBridge, props, river, distance, clamp } from '../shared/map.ts'
import { UNIT_RADIUS, type Point } from '../shared/protocol.ts'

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
const nearby = cells.map(({ x, z }) => props.filter(
  p => Math.abs(p.x - x) < p.radius + 1 && Math.abs(p.z - z) < p.radius + 1
))

function cellOf(p: Point) {
  return Math.round((p.x + HALF_WIDTH) / CELL) + WIDTH * Math.round((p.z + HALF_DEPTH) / CELL)
}

export function walkable(p: Point, margin = 0) {
  const radius = UNIT_RADIUS + margin
  if (Math.abs(p.x) > HALF_WIDTH - radius || Math.abs(p.z) > HALF_DEPTH - radius) return false
  if (!onBridge(p.z, radius) && Math.abs(p.x - river(p.z)) < WATER_WIDTH + radius) return false
  return !nearby[cellOf(p)].some(o => (o.x - p.x) ** 2 + (o.z - p.z) ** 2 < (o.radius + radius) ** 2)
}

const free = cells.map(p => walkable(p, 0.055))
const edges = cells.map((p, i) => {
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
})

function clearSegment(a: Point, b: Point) {
  const steps = Math.ceil(distance(a, b) / 0.18)
  for (let i = 1; i <= steps; i++) {
    const t = i / steps
    if (!walkable({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }, 0.015)) return false
  }
  return true
}

export function nearestFree(point: Point, reserved: Point[] = [], gap = MIN_GAP): Point {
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
        if (d < best && reserved.every(other => distance(p, other) >= gap)) {
          closest = p
          best = d
        }
      }
    }
    if (closest) return closest
  }
  throw new Error('No free cells on map')
}

// Reuse the A* workspace across synchronous searches in all rooms.
const costs = new Float64Array(COUNT)
const parent = new Int32Array(COUNT)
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

export function route(from: Point, goal: Point, avoid: (Point & { path: Point[] })[] = []): Point[] {
  // Opposite traffic keeps to opposite halves of a bridge before the groups meet.
  const crossing = from.x * goal.x < 0 && Math.abs(from.x) > 4 && Math.abs(goal.x) > 4
  if (!crossing && !avoid.length && clearSegment(from, goal)) return [goal]
  const start = cellOf(nearestFree(from))
  const end = cellOf(goal)
  costs.fill(Infinity)
  occupied.fill(0)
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
      if (!Number.isFinite(occupied[next])) continue
      const { x, z } = cells[next]
      const laneOffset = (z - Math.round(z / 11) * 11) * Math.sign(goal.x)
      const traffic = crossing && Math.abs(x) < 4.5 && laneOffset < 0.95 ? 1.1 : 0
      const cost = costs[current] + distance(cells[current], cells[next]) + occupied[next] + traffic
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
