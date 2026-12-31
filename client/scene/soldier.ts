import * as T from 'three'
import { championModel, monsterModel } from './legend.ts'
import { camps, isHero, type Monster } from '../../shared/rpg.ts'
import stats from '../../shared/units.json'
import type { Role, Side, Faction } from '../../shared/protocol.ts'
import { banners, gold, iron, Shapes, steel } from './shapes.ts'

const leather = '#582f21'
const shadow = '#191a2b'
const mail = '#7b879d'

function body(role: Role, side: Faction) {
  if (isHero(role)) return championModel(role, side)
  if (Object.hasOwn(camps,role)) return monsterModel(role as Monster)
  const m = new Shapes()
  const flag = banners[side]
  if (role === 'warden') {
    const stone = '#655d6b', veins = '#9cffff'
    m.rock([0, 1.3, 0], [0.75, 0.88, 0.56], stone)
    m.rock([0, 1.44, 0.42], [0.39, 0.44, 0.16], flag.main)
    m.rock([0, 1.44, 0.55], [0.15, 0.28, 0.09], veins, [0, 0, 0], true)
    m.rock([0, 2.06, 0.08], [0.47, 0.43, 0.41], '#928990')
    m.box([0, 2.05, 0.43], [0.53, 0.083, 0.07], veins)
    for (const sign of [-1, 1]) {
      m.rock([0.74 * sign, 1.67, -0.06], [0.44, 0.47, 0.54], flag.main)
      m.rock([0.83 * sign, 1.95, -0.09], [0.26, 0.43, 0.21], flag.light, [0, 0, -0.34 * sign], true)
      m.rock([0.88 * sign, 1.2, 0.24], [0.31, 0.23, 0.31], veins)
      m.rock([0.86 * sign, 0.93, 0.38], [0.4, 0.47, 0.43], stone)
      m.rock([0.27 * sign, 0.45, 0.08], [0.33, 0.47, 0.45], '#796e7b')
    }
    return m.mesh()
  }
  if (role === 'siege') {
    for (const sign of [-1, 1]) {
      for (const end of [-1, 1]) {
        m.pillar([sign * 0.71, 0.47, end * 0.63], 0.44, 0.44, 0.21, iron, 10, [0, 0, 1.57])
        m.pillar([sign * 0.84, 0.47, end * 0.63], 0.23, 0.23, 0.09, gold, 8, [0, 0, 1.57])
      }
      m.box([sign * 0.5, 0.68, 0], [0.3, 0.36, 2.16], '#a45a31')
      m.box([sign * 0.45, 1.05, 0.04], [0.26, 1.46, 0.28], flag.main, [0.36, 0, 0])
    }
    m.box([0, 0.63, 0], [1.55, 0.32, 0.99], leather)
    m.box([0, 1.33, -0.14], [0.23, 2.26, 0.28], gold, [-0.64, 0, 0])
    m.pillar([0, 2.12, -0.77], 0.56, 0.27, 0.52, flag.main)
    m.rock([0, 2.44, -0.77], [0.46, 0.43, 0.46], '#6a6674')
    return m.mesh()
  }
  if (role === 'scout') {
    m.rock([0, 1.24, 0], [0.42, 0.39, 0.88], flag.main)
    m.rock([0, 1.58, 0.48], [0.37, 0.43, 0.42], steel)
    m.rock([0, 1.52, 0.84], [0.22, 0.16, 0.35], gold, [0, 0, 0], true)
    for (const sign of [-1, 1]) {
      m.rock([0.21 * sign, 1.67, 0.76], [0.06, 0.06, 0.06], shadow)
      m.rock([0.68 * sign, 1.36, 0], [0.69, 0.19, 0.6], flag.main, [0, 0.26 * sign, 0.35 * sign])
      for (let j = 0; j < 4; j++) m.rock([(1.26 - 0.17 * j) * sign, 1.58 - j * 0.09, 0.07 - j * 0.24],
        [0.56, 0.09, 0.17], j === 1 ? gold : flag.light, [0, 0.57 * sign, 0.3 * sign])
      m.rock([0.2 * sign, 1.18, -0.85], [0.21, 0.09, 0.63], flag.dark, [0, -0.34 * sign, 0])
    }
    return m.mesh()
  }
  if (role === 'knight') {
    const coat = '#965538'
    m.rock([0, 1, 0], [0.51, 0.46, 1], coat)
    m.rock([0, 1.42, 0.73], [0.31, 0.54, 0.34], coat, [0.44, 0, 0])
    m.rock([0, 1.68, 1.02], [0.33, 0.26, 0.49], coat)
    m.box([0, 1.65, 1.24], [0.58, 0.37, 0.08], leather)
    for (const side of [-1, 1]) {
      m.box([0.17 * side, 1.95, 0.81], [0.1, 0.24, 0.11], coat)
      m.rock([0.41 * side, 1.24, 0], [0.15, 0.39, 0.53], flag.main)
      m.rock([0.28 * side, 1.76, 1.02], [0.06, 0.06, 0.05], shadow)
    }
    m.pillar([0, 1.67, -0.14], 0.39, 0.32, 0.72, flag.main)
    m.rock([0, 2.21, -0.13], [0.39, 0.42, 0.38], steel)
    m.box([0, 2.21, 0.22], [0.54, 0.09, 0.06], iron)
    m.rock([0, 2.6, -0.17], [0.12, 0.22, 0.42], flag.main)
    m.rock([-0.51, 1.72, 0.05], [0.35, 0.5, 0.21], gold)
    m.box([0.55, 1.74, 0.48], [0.1, 2.63, 0.12], leather, [0.79, 0, 0])
    m.pillar([0.55, 2.67, 1.41], 0, 0.16, 0.5, steel, 5, [0.79, 0, 0])
    return m.mesh()
  }
  if (role === 'healer' || role === 'mage') {
    const heal = role === 'healer', cloth = heal ? '#f8f5ce' : '#503485', crystal = heal ? '#62f7b2' : '#70e6ff'
    m.pillar([0, 0.95, 0], 0.38, 0.61, 1.29, cloth)
    m.pillar([0, 1.29, 0], 0.5, 0.39, 0.55, flag.main)
    m.pillar([0, 0.99, 0], 0.45, 0.45, 0.14, gold)
    m.rock([0, 1.83, 0], [0.49, 0.55, 0.52], cloth)
    m.rock([0, 1.79, 0.22], [0.39, 0.41, 0.39], shadow)
    for (const sign of [-1, 1]) {
      m.box([sign * 0.14, 1.86, 0.58], [0.1, 0.06, 0.05], crystal)
      m.rock([sign * 0.49, 1.32, 0.15], [0.24, 0.37, 0.24], flag.light)
      if (heal) m.box([-0.48, 1.58, 0.51], [0.12, 0.59, 0.13], crystal, [0, 0, sign * Math.PI / 2])
    }
    if (!heal) m.pillar([0, 2.44, 0], 0.01, 0.71, 0.97, cloth)
    m.box([0.7, 1.32, 0.45], [0.11, 2.42, 0.12], gold)
    m.rock([0.7, 2.59, 0.46], [0.23, 0.35, 0.23], crystal, [0, 0, 0], true)
    return m.mesh()
  }
  if (role === 'worker') {
    m.pillar([0, 1.04, 0], 0.5, 0.43, 0.91, flag.main)
    m.box([0, 1.02, 0.36], [0.63, 0.76, 0.19], '#9a5532')
    m.pillar([0, 0.78, 0], 0.49, 0.5, 0.14, leather)
    m.box([0, 0.8, 0.49], [0.2, 0.13, 0.06], gold)
    m.rock([0, 1.82, 0], [0.47, 0.52, 0.48], '#e8a36c')
    m.rock([0, 1.6, 0.27], [0.43, 0.37, 0.33], '#6b3925')
    m.pillar([0, 2.07, 0], 0.75, 0.77, 0.13, '#f5bb49', 10)
    m.pillar([0, 2.24, 0], 0.35, 0.55, 0.37, '#e69c32', 10)
    m.pillar([0, 2.16, 0], 0.52, 0.55, 0.12, flag.main, 10)
    for (const sign of [-1, 1]) {
      m.box([sign * 0.17, 1.88, 0.46], [0.09, 0.08, 0.09], shadow)
      m.rock([sign * 0.47, 1.32, 0.01], [0.27, 0.3, 0.3], flag.main)
      m.box([sign * 0.53, 1.1, 0.24], [0.29, 0.34, 0.58], '#e4ac78', [-0.31, 0, 0])
    }
    m.box([0.68, 1.26, 0.56], [0.1, 1.83, 0.12], leather, [0.11, 0, -0.28])
    m.box([0.91, 2.03, 0.67], [0.93, 0.19, 0.25], iron, [0, 0, -0.28])
    m.box([1.29, 1.89, 0.67], [0.32, 0.28, 0.27], steel, [0, 0, -0.27])
    return m.mesh()
  }
  const archer = role === 'archer'
  const leader = role === 'captain'
  const trim = leader ? gold : steel
  // Cloak, tunic and belt
  m.box([0, 1.02, -0.38], [0.92, 1.05, 0.16], flag.dark, [0.23, 0, 0])
  m.box([0, 0.57, -0.49], [0.94, 0.08, 0.17], gold, [0.23, 0, 0])
  m.pillar([0, 0.78, 0], 0.37, 0.47, 0.47, flag.main)
  m.pillar([0, 1.18, 0], 0.52, 0.38, 0.58, archer ? leather : mail)
  m.box([0, 1.17, 0.34], [0.4, 0.54, 0.17], flag.main)
  m.pillar([0, 0.92, 0], 0.43, 0.44, 0.15, leather)
  m.box([0, 0.94, 0.44], [0.21, 0.16, 0.12], gold)
  m.rock([0, 1.46, 0], [0.59, 0.22, 0.54], flag.main)
  m.rock([0, 1.38, 0.53], [0.105, 0.13, 0.09], gold)
  for (const sign of [-1, 1]) {
    m.box([sign * 0.51, 1.19, 0.09], [0.27, 0.54, 0.31], iron, [-0.45, 0, sign * 0.08])
    m.rock([sign * 0.51, 1.42, 0], [0.32, 0.26, 0.39], archer ? flag.dark : trim)
    m.rock([sign * 0.51, 1.49, 0], [0.31, 0.24, 0.38], flag.main)
    m.rock([sign * 0.54, 1.07, 0.34], [0.195, 0.21, 0.21], leather)
  }
  if (archer) {
    m.rock([0, 1.89, -0.1], [0.58, 0.59, 0.59], flag.main)
    m.rock([0, 1.84, 0.2], [0.46, 0.49, 0.33], flag.dark)
    m.rock([0, 1.81, 0.25], [0.39, 0.42, 0.32], shadow)
    m.rock([0, 1.64, 0.35], [0.39, 0.25, 0.28], flag.main)
    for (const sign of [-1, 1]) {
      m.box([sign * 0.14, 1.9, 0.54], [0.096, 0.046, 0.06], '#fff8c0')
      m.box([-0.61, 1.14 + sign * 0.3, 0.51], [0.086, 0.68, 0.097], gold, [-sign * 0.35, 0, 0])
      m.box([-0.61, 1.14 + sign * 0.76, 0.25], [0.072, 0.5, 0.085], leather, [-sign * 0.73, 0, 0])
    }
    m.box([-0.61, 1.14, 0.06], [0.026, 1.88, 0.023], '#e0d1a3')
    m.pillar([0.33, 1.53, -0.41], 0.21, 0.15, 1.35, leather, 6, [0, 0, -0.45])
    for (let i = 0; i < 3; i++) {
      m.box([0.59 + i * 0.11, 2.24 + i * 0.04, -0.41], [0.08, 0.46, 0.08], steel, [0, 0, -0.5])
    }
  } else {
    m.pillar([0, 1.84, 0], 0.5, 0.4, 0.71, iron, 10)
    m.rock([0, 2.1, 0], [0.565, 0.4, 0.57], steel)
    m.pillar([0, 2.05, 0], 0.53, 0.57, 0.125, trim, 10)
    m.pillar([0, 1.71, 0], 0.498, 0.405, 0.31, steel, 10)
    m.box([0, 1.9, 0.495], [0.09, 0.32, 0.1], trim)
    for (const s of [-1, 1]) {
      m.box([s * 0.43, 1.88, 0.16], [0.13, 0.49, 0.27], trim, [0, s * 0.5, 0])
      m.box([s * 0.18, 1.73, 0.43], [0.046, 0.18, 0.065], iron)
    }
    if (leader) {
      m.pillar([0, 2.38, 0], 0.16, 0.22, 0.25, gold)
      m.rock([0, 2.62, -0.18], [0.145, 0.27, 0.51], flag.main, [0.26, 0, 0])
      m.rock([0, 2.47, -0.62], [0.13, 0.49, 0.2], flag.light, [0.45, 0, 0])
    } else {
      m.rock([0, 2.35, -0.06], [0.111, 0.21, 0.46], flag.main)
    }
    // Kite shield and sword
    m.at(-0.57, 1.05, 0.52, -0.47)
    m.rock([0, 0, 0], [0.55, 0.73, 0.16], trim)
    m.rock([0, 0, 0.07], [0.47, 0.64, 0.16], flag.main)
    m.box([0, 0, 0.22], [0.27, 0.27, 0.08], gold, [0, 0, Math.PI / 4])
    m.at()
    m.box([0.61, 1.18, 0.4], [0.1, 0.69, 0.1], leather, [0.42, 0, -0.25])
    m.box([0.66, 1.3, 0.49], [0.48, 0.103, 0.16], gold, [0.42, 0, -0.25])
    m.box([0.8, 1.8, 0.73], [0.163, 1.04, 0.09], '#e7f6ff', [0.42, 0, -0.25])
    m.pillar([0.96, 2.38, 1], 0, 0.12, 0.31, steel, 4, [0.42, 0, -0.25])
  }
  return m.mesh()
}

export function makeSoldier(role: Role, side: Faction) {
  const root = new T.Group()
  const trunk = body(role, side)
  const leg = new Shapes()
  if (role === 'knight') {
    leg.box([0, -0.31, 0.58], [0.22, 0.74, 0.22], '#743d25')
    leg.box([0, -0.31, -0.58], [0.22, 0.74, 0.22], '#743d25')
  } else {
    leg.box([0, -0.24, 0], [0.29, 0.55, 0.3], iron)
    leg.box([0, -0.51, 0.048], [0.307, 0.26, 0.43], '#35222a')
    leg.box([0, -0.38, 0], [0.32, 0.09, 0.33], role === 'captain' ? gold : leather)
  }
  const left = leg.mesh()
  const right = left.clone()
  left.position.set(-0.211, 0.66, 0)
  right.position.set(0.211, 0.66, 0)
  if (role === 'scout' || role === 'siege' || Object.hasOwn(camps,role)) left.scale.setScalar(0), right.scale.setScalar(0)
  root.add(trunk, left, right)
  root.traverse(obj => { obj.castShadow = false })
  return root
}

export function portraits(renderer: T.WebGLRenderer, side: Side) {
  const scene = new T.Scene()
  scene.background = new T.Color(banners[side].dark)
  const sun = new T.DirectionalLight('#fff0c9', 2.4)
  sun.position.set(2, 4, 3)
  scene.add(sun, new T.HemisphereLight('#edf4ff', '#dbc1be', 2))
  const camera = new T.OrthographicCamera(-0.99, 0.99, 0.99, -0.99, 0.1, 20)
  camera.position.set(-1.9, 2.95, 6)
  camera.lookAt(0, 1.67, 0)
  const results = {} as Record<Role, string>
  renderer.setSize(112, 112, false)
  for (const role of Object.keys(stats) as Role[]) {
    const model = makeSoldier(role, side)
    scene.add(model)
    renderer.render(scene, camera)
    results[role] = renderer.domElement.toDataURL()
    scene.remove(model)
    model.traverse(o => {
      if (o instanceof T.Mesh) {
        o.geometry.dispose()
        o.material.dispose()
      }
    })
  }
  return results
}
