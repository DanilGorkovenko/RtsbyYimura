import stats from '../../shared/units.json'
import type { Feature } from './settlement.ts'
import * as T from 'three'
import type { Point, Role, Side, Faction } from '../../shared/protocol.ts'
import { banners } from './shapes.ts'
import { makeSoldier } from './soldier.ts'

const sun = new T.Vector3(-18, 34, -13).normalize()

// Orthographic CPU fallback for browsers without WebGL. Rasterize the original
// vertex-coloured triangles once per map, then cache small frames for each pose.
export class Raster {
  readonly view = new T.Matrix4()
  readonly depth: Float32Array
  readonly width: number
  readonly height: number
  readonly data?: ImageData

  constructor(width: number, height: number, pitch: number, yaw: number, scale: number, originY = height / 2, depthOnly = false) {
    this.width = width
    this.height = height
    this.depth = new Float32Array(width * height).fill(-Infinity)
    if (!depthOnly) this.data = new ImageData(width, height)
    const c = Math.cos(yaw), s = Math.sin(yaw), a = Math.sin(pitch), b = Math.cos(pitch)
    this.view.set(
      c * scale, 0, -s * scale, width / 2,
      a * s * scale, -b * scale, a * c * scale, originY,
      b * s, a, b * c, 0,
      0, 0, 0, 1
    )
  }

  draw(root: T.Object3D, shadow?: Raster) {
    const { width, height, depth } = this
    const pixels = this.data?.data
    const light = shadow?.view.clone().multiply(this.view.clone().invert()).elements
    const p = new T.Vector3(), q = new T.Vector3(), r = new T.Vector3(), n = new T.Vector3()
    const color = new T.Color()
    root.updateMatrixWorld(true)
    root.traverse(mesh => {
      if (!(mesh instanceof T.Mesh) || (!pixels && !mesh.castShadow)) return
      const attr = mesh.geometry.attributes
      if (!attr.color || !attr.normal || mesh.geometry.index) return
      const transform = new T.Matrix4().multiplyMatrices(this.view, mesh.matrixWorld)
      const normal = new T.Matrix3().getNormalMatrix(mesh.matrixWorld)
      for (let i = 0; i < attr.position.count; i += 3) {
        p.fromBufferAttribute(attr.position, i).applyMatrix4(transform)
        q.fromBufferAttribute(attr.position, i + 1).applyMatrix4(transform)
        r.fromBufferAttribute(attr.position, i + 2).applyMatrix4(transform)
        const ax = q.x - p.x, ay = q.y - p.y, bx = r.x - p.x, by = r.y - p.y
        const area = ax * by - ay * bx
        if (Math.abs(area) < 0.001) continue
        const x0 = Math.max(0, Math.ceil(Math.min(p.x, q.x, r.x)))
        const x1 = Math.min(width - 1, Math.floor(Math.max(p.x, q.x, r.x)))
        const y0 = Math.max(0, Math.ceil(Math.min(p.y, q.y, r.y)))
        const y1 = Math.min(height - 1, Math.floor(Math.max(p.y, q.y, r.y)))
        if (pixels) {
          n.fromBufferAttribute(attr.normal, i).applyNormalMatrix(normal)
          const lum = 0.48 + n.y * 0.08 + 0.66 * Math.max(0, n.dot(sun))
          color.fromBufferAttribute(attr.color, i).multiplyScalar(lum).convertLinearToSRGB().multiplyScalar(255)
        }
        for (let y = y0; y <= y1; y++) {
          for (let x = x0; x <= x1; x++) {
            const u = ((x - p.x) * by - (y - p.y) * bx) / area
            const v = ((y - p.y) * ax - (x - p.x) * ay) / area
            if (u < -1e-6 || v < -1e-6 || u + v > 1.000001) continue
            const d = p.z + u * (q.z - p.z) + v * (r.z - p.z)
            const k = y * width + x
            if (d <= depth[k]) continue
            depth[k] = d
            if (!pixels) continue
            let shade = false
            if (light && shadow) {
              const sx = Math.round(light[0]*x + light[4]*y + light[8]*d + light[12])
              const sy = Math.round(light[1]*x + light[5]*y + light[9]*d + light[13])
              const sd = light[2]*x + light[6]*y + light[10]*d + light[14]
              shade = sx >= 0 && sx < shadow.width && shadow.depth[sy * shadow.width + sx] > sd + 0.085
            }
            pixels[4*k] = color.r * (shade ? 0.64 : 1)
            pixels[4*k+1] = color.g * (shade ? 0.72 : 1)
            pixels[4*k+2] = color.b * (shade ? 0.85 : 1)
            pixels[4*k+3] = 255
          }
        }
      }
    })
  }

  canvas() {
    const canvas = document.createElement('canvas')
    canvas.width = this.width
    canvas.height = this.height
    canvas.getContext('2d')!.putImageData(this.data!, 0, 0)
    return canvas
  }
}

type Actor = {
  group: T.Group; model: T.Group; soldier: { side: Faction; role: Role }
  ring: T.Mesh; stride: number; speed: number
}

export class SoftwareRenderer {
  private ctx: CanvasRenderingContext2D
  private view!: T.Matrix4
  private terrain!: HTMLCanvasElement
  private pixels: number
  private worldW: number
  private worldH: number
  private pitch: number
  private yaw: number
  private frames = new Map<string, HTMLCanvasElement>()

  constructor(canvas: HTMLCanvasElement, terrain: T.Scene, pitch: number, yaw: number, width:number, depth:number) {
    this.worldW = 2 * width + 24
    this.worldH = 2 * depth + 22
    this.pixels = Math.floor(2688 / this.worldW)
    this.ctx = canvas.getContext('2d', { alpha: false })!
    this.pitch = pitch
    this.yaw = yaw
    this.refresh(terrain)
  }

  refresh(terrain: T.Scene) {
    const { pitch, yaw } = this
    const shadow = new Raster(2048, 2048, Math.asin(sun.y), Math.atan2(sun.x, sun.z), 1850/this.worldW, 1024, true)
    shadow.draw(terrain)
    const map = new Raster(this.worldW*this.pixels, this.worldH*this.pixels, pitch, yaw, this.pixels)
    map.draw(terrain, shadow)
    this.view = map.view
    this.terrain = map.canvas()
  }

  portraits(side: Side) {
    const results = {} as Record<Role, string>
    for (const role of Object.keys(stats) as Role[]) {
      const image = new Raster(112, 112, 0.21, -0.3, 56, 147)
      image.draw(makeSoldier(role, side))
      const icon = image.canvas()
      const ctx = icon.getContext('2d')!
      ctx.globalCompositeOperation = 'destination-over'
      ctx.fillStyle = banners[side].dark
      ctx.fillRect(0, 0, 112, 112)
      results[role] = icon.toDataURL()
    }
    return results
  }

  private sprite(actor: Actor) {
    const { model, soldier } = actor
    const heading = Math.round(model.rotation.y / Math.PI * 8)
    const stride = Math.round(Math.sin(actor.stride) * actor.speed * 2)
    const swing = Math.round(model.children[0].rotation.x * 6)
    const key = [soldier.role, soldier.side, (heading % 16 + 16) % 16, stride, swing].join('.')
    let frame = this.frames.get(key)
    if (!frame) {
      const pose = model.clone()
      pose.position.y = 0
      pose.rotation.y = heading * Math.PI / 8
      const image = new Raster(144, 176, this.pitch, this.yaw, 40, 124)
      image.draw(pose)
      frame = image.canvas()
      if (this.frames.size >= 128) this.frames.delete(this.frames.keys().next().value!)
      this.frames.set(key, frame)
    }
    return frame
  }

  draw(center: Point, rx: number, actors: Actor[], features: Feature[], marker: T.Mesh<T.RingGeometry, T.MeshBasicMaterial>) {
    const ctx = this.ctx
    const { width, height } = ctx.canvas
    const scale = width / (2 * rx)
    const ratio = scale / this.pixels
    const c = new T.Vector3(center.x, 0, center.z).applyMatrix4(this.view)
    const left = width / 2 - c.x * ratio, top = height / 2 - c.y * ratio
    ctx.fillStyle = '#528356'
    ctx.fillRect(0, 0, width, height)
    ctx.drawImage(this.terrain, left, top, this.terrain.width * ratio, this.terrain.height * ratio)
    const oval = (x: number, y: number, radius: number) => {
      ctx.beginPath()
      ctx.ellipse(x, y, radius * scale, Math.sin(this.pitch) * radius * scale, 0, 0, Math.PI * 2)
    }
    for (const f of features) {
      const p = f.mesh.position.clone().applyMatrix4(this.view)
      const x = left + p.x * ratio, y = top + p.y * ratio
      const size = f.width * scale
      oval(x + scale * 0.24, y, f.width * 0.315)
      ctx.fillStyle = '#32273759'
      ctx.fill()
      ctx.drawImage(f.image, x - size / 2, y - size * 222 / 320, size, size)
    }
    const units = actors.filter(a => a.group.visible).map(a => ({ a, pos: a.group.position.clone().applyMatrix4(this.view) }))
    units.sort((a, b) => a.pos.z - b.pos.z)
    for (const { a, pos } of units) {
      const x = left + pos.x * ratio, y = top + pos.y * ratio
      if (x < -scale * 2 || y < -scale || x > width + scale * 2 || y > height + scale * 4) continue
      oval(x + scale * 0.13, y, 0.85)
      ctx.fillStyle = '#15112860'
      ctx.fill()
      ctx.lineWidth = Math.max(1.5, scale * 0.105)
      oval(x, y, 0.76)
      ctx.strokeStyle = banners[a.soldier.side].main
      ctx.stroke()
      if (a.ring.visible) {
        oval(x, y, 0.9)
        ctx.strokeStyle = '#ffed8a'
        ctx.stroke()
      }
      ctx.drawImage(this.sprite(a), x - scale * 1.8, y - scale * (3.1 + a.model.position.y * Math.cos(this.pitch)), 3.6 * scale, 4.4 * scale)
    }
    if (marker.visible) {
      const p = marker.position.clone().applyMatrix4(this.view)
      oval(left + p.x * ratio, top + p.y * ratio, marker.scale.x)
      ctx.globalAlpha = marker.material.opacity
      ctx.strokeStyle = '#ffed76'
      ctx.stroke()
      ctx.globalAlpha = 1
    }
  }

  dispose() {
    this.terrain.width = 0
    this.frames.clear()
  }
}
