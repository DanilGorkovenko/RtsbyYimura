import * as T from 'three'

// Bake small static shapes into one vertex-coloured mesh per model or terrain layer.
const box = new T.BoxGeometry().toNonIndexed()
const stone = new T.DodecahedronGeometry(1)
const gem = new T.IcosahedronGeometry(1)
const cylinders = new Map<string, T.BufferGeometry>()
export type Vec = [number, number, number]
type Tint = T.ColorRepresentation

export class Shapes {
  hidden = false
  private positions: number[] = []
  private colors: number[] = []
  private transform = new T.Matrix4()
  private matrix = new T.Matrix4()
  private v = new T.Vector3()
  private color = new T.Color()

  at(x = 0, y = 0, z = 0, yaw = 0) {
    this.transform.makeRotationY(yaw).setPosition(x, y, z)
  }

  private add(geometry: T.BufferGeometry, position: Vec, size: Vec, color: Tint, rotation: Vec) {
    if (this.hidden) return
    this.matrix.makeRotationFromEuler(new T.Euler(...rotation))
      .scale(new T.Vector3(...size)).setPosition(...position).premultiply(this.transform)
    this.color.set(color)
    const attribute = geometry.getAttribute('position')
    for (let i = 0; i < attribute.count; i++) {
      this.v.fromBufferAttribute(attribute, i).applyMatrix4(this.matrix)
      this.positions.push(this.v.x, this.v.y, this.v.z)
      this.colors.push(this.color.r, this.color.g, this.color.b)
    }
  }

  box(at: Vec, size: Vec, color: Tint, rotate: Vec = [0, 0, 0]) {
    this.add(box, at, size, color, rotate)
  }

  rock(at: Vec, size: Vec, color: Tint, rotate: Vec = [0, 0, 0], rough = false) {
    this.add(rough ? gem : stone, at, size, color, rotate)
  }

  pillar(at: Vec, top: number, base: number, height: number, color: Tint, sides = 8, rotate: Vec = [0, 0, 0]) {
    const key = top / base + '/' + sides
    if (!cylinders.has(key)) {
      cylinders.set(key, new T.CylinderGeometry(top / base, 1, 1, sides).toNonIndexed())
    }
    this.add(cylinders.get(key)!, at, [base, height, base], color, rotate)
  }

  triangle(a: Vec, b: Vec, c: Vec, tint: Tint) {
    this.color.set(tint)
    for (const p of [a, b, c]) {
      this.v.set(...p).applyMatrix4(this.transform)
      this.positions.push(this.v.x, this.v.y, this.v.z)
      this.colors.push(this.color.r, this.color.g, this.color.b)
    }
  }

  mesh(material: T.Material = new T.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.88 })) {
    const geometry = new T.BufferGeometry()
    geometry.setAttribute('position', new T.Float32BufferAttribute(this.positions, 3))
    geometry.setAttribute('color', new T.Float32BufferAttribute(this.colors, 3))
    geometry.computeVertexNormals()
    const result = new T.Mesh(geometry, material)
    result.receiveShadow = true
    result.castShadow = true
    return result
  }
}

export const banners = [
  { dark: '#152f70', main: '#1762df', light: '#61caff' },
  { dark: '#801e34', main: '#df2939', light: '#ff8153' },
  { dark: '#362649', main: '#945ebb', light: '#ccfc84' }
]
export const gold = '#ffbf4e'
export const steel = '#e4e8ec'
export const iron = '#313446'
