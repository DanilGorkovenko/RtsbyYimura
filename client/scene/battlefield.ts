import { alive, newBattle, type Battle } from '../../shared/combat.ts'
import { initialEconomy, type Economy } from '../../shared/economy.ts'
import { Settlement } from './settlement.ts'
import * as T from 'three'
import type { Arena } from '../../shared/arenas.ts'
import { clamp } from '../../shared/map.ts'
import { type Point, type Position, type Side, type Soldier } from '../../shared/protocol.ts'
import stats from '../../shared/units.json'
import { landscape, groundY, woodland } from './landscape.ts'
import { makeSoldier, portraits } from './soldier.ts'
import { banners } from './shapes.ts'
import { SoftwareRenderer } from './software.ts'
import { TerrainCache } from './terrainCache.ts'

function addActor(map:Arena, scene: T.Scene, soldier: Soldier, local: Side) {
  const model = makeSoldier(soldier.role, soldier.side)
  model.rotation.y = soldier.side ? -0.48 : 0.98
  model.scale.setScalar(stats[soldier.role].scale)
  const group = new T.Group()
  group.position.set(soldier.x, groundY(map, soldier.x, soldier.z), soldier.z)
  const shadow = new T.Mesh(new T.CircleGeometry(0.86, 24),
    new T.MeshBasicMaterial({ color: '#242036', transparent: true, opacity: 0.29, depthWrite: false }))
  shadow.rotation.x = -Math.PI / 2
  shadow.position.set(0.15, 0.058, 0.145)
  const ring = new T.Mesh(new T.RingGeometry(0.83, 0.93, 40),
    new T.MeshBasicMaterial({ color: '#ffed8a', transparent: true, depthWrite: false }))
  ring.rotation.x = -Math.PI / 2
  ring.position.y = 0.12
  ring.visible = false
  group.add(model, shadow, ring)
  const team = new T.Mesh(new T.RingGeometry(0.708, 0.8, 32),
    new T.MeshBasicMaterial({ color: banners[soldier.side].main, transparent: true, depthWrite: false }))
  team.rotation.x = -Math.PI / 2
  team.position.y = 0.12
  group.add(team)
  scene.add(group)
  return {
    model, ring, team, group, soldier, own: soldier.side === local,
    start: { x: soldier.x, z: soldier.z }, target: { ...soldier, moving: false } as Position,
    heading: model.rotation.y, stride: 0, speed: 0
  }
}

export class Battlefield {
  economy: Economy
  readonly map: Arena
  battle = newBattle()
  live: Position[] = []
  private settlement = new Settlement()
  private cleared = ''
  readonly side: Side
  private renderer?: T.WebGLRenderer
  private software?: SoftwareRenderer
  private scene = new T.Scene()
  private terrain = new T.Scene()
  private cache = new TerrainCache(this.scene)
  private camera = new T.OrthographicCamera(-20, 20, 12, -12, 0.2, 160)
  private water: (seconds: number) => void
  private marker = new T.Mesh(new T.RingGeometry(0.89, 1, 48),
    new T.MeshBasicMaterial({ color: '#ffed76', transparent: true, depthTest: false }))
  private markerTime = -10
  private temp = new T.Vector3()
  private snapshotAt = 0
  private span = 100
  private lastFrame = 0
  private zoom = 1
  private center: Point = { x: 0, z: 0 }
  private actors: ReturnType<typeof addActor>[]
  private view = { width: 0, height: 0 }
  readonly icons: ReturnType<typeof portraits>
  readonly canvas: HTMLCanvasElement
  private readonly angle = Math.PI * 0.281
  private readonly yaw = 0.238
  readonly selection = new Set<number>()

  constructor(canvas: HTMLCanvasElement, roster: Soldier[], side: Side, map: Arena) {
    this.map = map
    this.economy = initialEconomy(map.id)
    this.canvas = canvas
    this.side = side
    this.terrain.background = new T.Color('#99c8b9')
    const sky = new T.HemisphereLight('#fffbef', '#b0b6cd', 1.6)
    this.terrain.add(sky)
    const sun = new T.DirectionalLight('#ffebc3', 1.96)
    sun.position.set(-18, 34, -13)
    this.scene.add(sky.clone(), sun.clone())
    sun.castShadow = true
    sun.shadow.mapSize.set(2048, 2048)
    const edge = map.width+6
    Object.assign(sun.shadow.camera, { left: -edge, right: edge, top: edge, bottom: -edge, near: 0.1, far: 115 })
    sun.shadow.normalBias = 0.055
    sun.shadow.bias = -0.00035
    sun.shadow.radius = 2
    sun.shadow.camera.updateProjectionMatrix()
    this.terrain.add(sun)
    this.water = landscape(map,this.terrain, this.scene)
    const context = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' })
    if (context) {
      this.renderer = new T.WebGLRenderer({ canvas, context, antialias: true, alpha: false, powerPreference: 'high-performance' })
      this.icons = portraits(this.renderer, side)
      this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.7))
      this.renderer.shadowMap.enabled = true
      this.renderer.shadowMap.type = T.PCFShadowMap
      this.renderer.shadowMap.autoUpdate = false
      this.renderer.shadowMap.needsUpdate = true
    } else {
      this.software = new SoftwareRenderer(canvas, this.terrain, this.angle, this.yaw,map.width,map.depth)
      this.icons = this.software.portraits(side)
    }
    this.actors = roster.map(unit => addActor(this.map, this.scene, unit, side))
    this.marker.rotation.x = -Math.PI / 2
    this.scene.add(this.marker)
    this.live = roster.map(u => ({ ...u, moving: false }))
    this.settlement.update(this.scene, this.economy, !!this.software)
    // The red mine is below its keep. Leave it clear of the command deck.
    const tall = canvas.clientWidth < canvas.clientHeight
    const startX = map.base - (tall ? 4 : side ? 10 : 7)
    this.center.x = side ? startX : -startX
    this.center.z = side ? 3.5 : -1.2
    this.resize()
    this.selectAll()
  }

  resize() {
    const { clientWidth: width, clientHeight: height } = this.canvas
    if (!width || !height) return
    if (this.renderer) this.renderer.setSize(width, height, false)
    else {
      const dpr = Math.min(devicePixelRatio, 1.5)
      this.canvas.width = Math.round(width * dpr)
      this.canvas.height = Math.round(height * dpr)
    }
    this.view = { width, height }
    this.updateCamera()
  }

  private updateCamera() {
    const aspect = this.view.width / this.view.height
    const h = clamp(39 / aspect, 21, 29) / this.zoom
    const w = aspect * h
    const radius = h / Math.sin(this.angle) / 2
    const xLimit = Math.max(0, this.map.width + 2 - w / 2)
    const zLimit = Math.max(0, this.map.depth + 1 - radius)
    this.center.x = clamp(this.center.x, -xLimit, xLimit)
    this.center.z = clamp(this.center.z, -zLimit, zLimit)
    const { x, z } = this.center
    Object.assign(this.camera, { left: -w / 2, right: w / 2, top: h / 2, bottom: -h / 2 })
    const offset = 55 * Math.cos(this.angle)
    this.camera.position.set(x + offset * Math.sin(this.yaw), 55 * Math.sin(this.angle), z + offset * Math.cos(this.yaw))
    this.camera.lookAt(x, 0, z)
    this.camera.updateProjectionMatrix()
    this.camera.updateMatrixWorld()
  }

  get bounds() {
    return { ...this.center, rx: this.camera.right, rz: this.camera.top / Math.sin(this.angle), yaw: this.yaw }
  }

  pan(dx: number, dz: number) {
    if (!dx && !dz) return
    const sx = dx * this.camera.right * 2 / this.view.width
    const sz = dz * this.camera.top * 2 / this.view.height / Math.sin(this.angle)
    this.center.x += sx * Math.cos(this.yaw) + sz * Math.sin(this.yaw)
    this.center.z += sz * Math.cos(this.yaw) - sx * Math.sin(this.yaw)
    this.updateCamera()
  }

  focus(p: Point) {
    this.center = { x: p.x, z: p.z }
    this.updateCamera()
  }

  home() {
    const selected = this.actors.filter(u => this.selection.has(u.soldier.id))
    const squad = selected.length ? selected : this.actors.filter(u => u.own && u.group.visible)
    if (!squad.length) return
    this.focus({
      x: squad.reduce((sum, u) => sum + u.group.position.x, 0) / squad.length,
      z: squad.reduce((sum, u) => sum + u.group.position.z, 0) / squad.length
    })
  }

  scale(factor: number, x = this.view.width / 2, y = this.view.height / 2) {
    const from = this.ground(x, y)
    this.zoom = clamp(this.zoom * factor, 0.68, 2.28)
    this.updateCamera()
    const to = this.ground(x, y)
    this.focus({ x: this.center.x + from.x - to.x, z: this.center.z + from.z - to.z })
  }

  ground(px: number, py: number) {
    const { x, z, rx, rz } = this.bounds
    const sx = (2 * px / this.view.width - 1) * rx
    const sz = (2 * py / this.view.height - 1) * rz
    let gx = x, gz = z, offset = 0
    for (let i = 0; i < 4; i++) {
      gx = clamp(x + sx * Math.cos(this.yaw) + (sz + offset) * Math.sin(this.yaw), -this.map.width, this.map.width)
      gz = clamp(z - sx * Math.sin(this.yaw) + (sz + offset) * Math.cos(this.yaw), -this.map.depth, this.map.depth)
      offset = groundY(this.map,gx, gz) / Math.tan(this.angle)
    }
    return { x: gx, z: gz }
  }

  get positions() {
    return this.actors.filter(u => u.group.visible).map(u => ({ ...u.soldier, x: u.group.position.x, z: u.group.position.z }))
  }

  get pixels() { return this.view.width / (2 * this.camera.right) }

  project(p: Point, up = 0) {
    this.temp.set(p.x, groundY(this.map,p.x, p.z) + up, p.z).project(this.camera)
    return { x: (1 + this.temp.x) * this.view.width / 2, y: (1 - this.temp.y) * this.view.height / 2 }
  }

  private projected(actor: typeof this.actors[number]) {
    this.temp.copy(actor.group.position)
    this.temp.y += actor.soldier.role === 'scout' ? 3.03 : 1.24
    this.temp.project(this.camera)
    return { x: (1 + this.temp.x) * this.view.width / 2, y: (1 - this.temp.y) * this.view.height / 2 }
  }

  pick(x: number, y: number, enemy = false) {
    let best = Math.max(17, this.view.width / this.camera.right * 0.54)
    let found: Soldier | undefined
    for (const actor of this.actors) {
      if (actor.own === enemy || !actor.group.visible) continue
      const p = this.projected(actor)
      const d = Math.hypot(x - p.x, (y - p.y) * 0.78)
      if (d < best) {
        best = d
        found = actor.soldier
      }
    }
    return found
  }

  box(x: number, y: number, endX: number, endY: number, add: boolean) {
    if (!add) this.selection.clear()
    for (const actor of this.actors) {
      const p = this.projected(actor)
      if (actor.own && actor.group.visible && (x - p.x) * (endX - p.x) <= 0 && (y - p.y) * (endY - p.y) <= 0) {
        this.selection.add(actor.soldier.id)
      }
    }
  }

  selectAll() {
    for (const actor of this.actors) if (actor.own && actor.soldier.role !== 'worker') this.selection.add(actor.soldier.id)
  }

  mark(point: Point) {
    this.marker.position.set(point.x, groundY(this.map,point.x, point.z) + 0.14, point.z)
    this.markerTime = performance.now()
  }

  sync(units: Position[], economy: Economy, battle: Battle, immediate = false) {
    this.battle = battle
    this.economy = economy
    this.live = units
    this.settlement.update(this.scene, economy, !!this.software)
    const removed = Object.keys(economy.left).map(Number).filter(id => economy.left[id] === 0)
    for (const b of economy.buildings.slice(0, 2)) if (!b.hp) removed.push(1 - b.id)
    if (this.cleared !== removed.join(',')) {
      this.cleared = removed.join(',')
      const previous = this.terrain.getObjectByName('woodland') as T.Mesh<T.BufferGeometry, T.Material>
      this.terrain.remove(previous)
      previous.geometry.dispose()
      previous.material.dispose()
      this.terrain.add(woodland(this.map,new Set(removed)))
      this.cache.invalidate()
      if (this.renderer) this.renderer.shadowMap.needsUpdate = true
      this.software?.refresh(this.terrain)
    }
    const now = performance.now()
    this.span = clamp(now - this.snapshotAt, 70, 145)
    this.snapshotAt = now
    // A server update may retract a locally predicted hire or give its id to the other team.
    while (this.actors.length > units.length) this.removeActor(this.actors.length - 1)
    for (const unit of units) {
      const old = this.actors[unit.id]
      if (old && (old.soldier.side !== unit.side || old.soldier.role !== unit.role)) {
        this.removeActor(unit.id)
        this.actors.splice(unit.id, 0, addActor(this.map, this.scene, unit, this.side))
      }
      const u = this.actors[unit.id] ?? (this.actors[unit.id] = addActor(this.map, this.scene, unit, this.side))
      u.group.visible = alive(unit) && (u.own || !unit.veil)
      if (!u.group.visible) this.selection.delete(unit.id)
      if (immediate) u.group.position.set(unit.x, groundY(this.map,unit.x, unit.z), unit.z)
      u.start.x = immediate ? unit.x : u.target.x
      u.start.z = immediate ? unit.z : u.target.z
      u.target = unit
      const dx = unit.x - u.start.x
      const dz = unit.z - u.start.z
      if (Math.hypot(dx, dz) > 0.01) u.heading = Math.atan2(dx, dz)
      else if (unit.angle !== undefined && unit.focus) u.heading = unit.angle
    }
  }

  private removeActor(id: number) {
    const [actor] = this.actors.splice(id, 1)
    this.selection.delete(id)
    this.scene.remove(actor.group)
    actor.group.traverse(obj => {
      if (obj instanceof T.Mesh) {
        obj.geometry.dispose()
        obj.material.dispose()
      }
    })
  }

  draw(now: number, paused: boolean) {
    const dt = clamp((now - this.lastFrame) / 1000, 0, 0.1)
    this.lastFrame = now
    const t = clamp((now - this.snapshotAt) / this.span, 0, 1)
    this.water(now / 1000)
    for (const u of this.actors) {
      if (!u.group.visible) continue
      const { start, target, model, soldier } = u
      const x = start.x + (target.x - start.x) * t
      const z = start.z + (target.z - start.z) * t
      u.group.position.set(x, groundY(this.map,x, z), z)
      u.speed = T.MathUtils.damp(u.speed, !paused && target.moving ? 1 : 0, 12, dt)
      u.stride += 13 * dt * u.speed
      const turn = u.heading - model.rotation.y
      model.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * Math.min(1, 12 * dt)
      const [body, left, right] = model.children
      body.position.y = Math.abs(Math.sin(u.stride)) * 0.095 * u.speed + Math.sin(now / 525 + soldier.id) * 0.022
      body.rotation.z = Math.sin(u.stride) * 0.065 * u.speed
      const busy = target.job && !target.moving && !paused && !target.cargo
      body.rotation.x = busy ? 0.22 + Math.sin(now / 102 + soldier.id) * 0.29 : 0
      if (busy) body.rotation.z = Math.sin(now / 102 + soldier.id) * 0.26
      const age = this.battle.tick - (target.swing ?? -100)
      if (age >= 0 && age < 9) {
        const swing = Math.sin(Math.PI * (age + t) / 10)
        body.rotation.x = (stats[soldier.role].reach < 3 ? 0.53 : -0.27) * swing
        body.rotation.z = -0.22 * swing
        body.position.z = 0.23 * swing
      } else body.position.z = 0
      if (soldier.role === 'scout') model.position.y = 1.8 + Math.sin(now / 290) * 0.14
      left.rotation.x = Math.sin(u.stride) * 0.66 * u.speed
      right.rotation.x = -left.rotation.x
      u.ring.visible = this.selection.has(soldier.id)
    }
    const age = (now - this.markerTime) / 850
    this.marker.visible = age < 1
    if (this.marker.visible) {
      this.marker.scale.setScalar(0.45 + age * 1.1)
      this.marker.material.opacity = 1 - age
    }
    if (this.renderer) {
      this.cache.update(this.renderer, this.terrain, this.camera)
      this.renderer.render(this.scene, this.camera)
    } else this.software!.draw(this.center, this.camera.right, this.actors, this.settlement.features, this.marker)
  }

  dispose() {
    this.cache.dispose()
    this.scene.add(this.terrain)
    this.scene.traverse(object => {
      if (object instanceof T.Mesh) {
        object.geometry.dispose()
        object.material.dispose()
        if (object instanceof T.InstancedMesh) object.dispose()
      } else if (object instanceof T.DirectionalLight) object.shadow.dispose()
    })
    this.renderer?.dispose()
    this.software?.dispose()
  }
}
