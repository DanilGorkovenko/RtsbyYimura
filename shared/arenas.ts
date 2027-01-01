import definitions from './arenas.json' with { type: 'json' }
import { clamp, distance, elevation, props as original, randomSource, river, type Prop } from './map.ts'
import type { Point } from './protocol.ts'
import { camps, type Monster } from './rpg.ts'

export type MapId = keyof typeof definitions
export const mapIds = Object.keys(definitions) as MapId[]
export const validMap = (value: unknown): value is MapId =>
  typeof value === 'string' && Object.hasOwn(definitions, value)
export const mercenaries = { archer: 100, healer: 135, knight: 190 }
export type Mercenary = keyof typeof mercenaries

// Config coordinates describe the blue bank. Rotate them around the centre
// for the red bank. Only the id, not terrain geometry, goes into a checkpoint.
function layout(id: MapId) {
  const spec = definitions[id], width = spec.width / 2, depth = spec.depth / 2
  const { base, bridges } = spec
  const lanes = id === 'ash' ? [-18, 0, 18] : bridges
  const guard = (role: Monster): Point => {
    const c = camps[role]
    const [x,z] = spec.guards[c.tier] ?? [c.x,c.z]
    return {x,z}
  }
  const channel = (z: number) => {
    if (id === 'ford') return river(z)
    if (id === 'pines') return 1.45 * Math.sin(z * Math.PI / 8) ** 3 * clamp((Math.abs(Math.abs(z)-16)-4)/3,0,1)
    if (id === 'winds') return 1.55 * Math.sin(z * Math.PI / 8) * Math.cos(z * Math.PI / 14)
    if (id === 'ash') return 0.9 * Math.sin(z * Math.PI / 9)
    return (id === 'lake' ? 0.8 : 1.6) * Math.sin(z * Math.PI / 16)
  }
  const water = (z: number) => {
    const h = Math.abs(z)
    if (id === 'lake') return 2.05 + 8.1 * Math.max(0, 1 - (h/13) ** 2) ** 1.6
    if (id === 'ash') return 2.15 * clamp((h-5)/5,0,1)
    return id === 'winds' ? 1.9 + 0.32 * Math.cos(z * Math.PI / 8) : 2.2
  }
  const shore = (x:number,z:number) => Math.abs(x-channel(z)) - water(z)
  const onBridge = (z:number, margin = 0) => bridges.some(center => Math.abs(z-center) <= 2.35 - margin)
  const high = (p:Point) => id === 'ash' && Math.abs(p.x) <= 8 && Math.abs(p.z) < 4.6
  const height = (x:number,z:number) => {
    if (id === 'ford') return elevation(x,z)
    const edge = Math.max(0,Math.abs(z)-depth+3,Math.abs(x)-width+3)
    const hill = id === 'ash' ? 1.9 * clamp((12-Math.abs(x))/4,0,1) * clamp((7-Math.abs(z))/2.5,0,1) : 0
    const bank = water(z) ? clamp(shore(x,z)/3,0,1) : 1
    return (0.16 + 0.09*Math.cos(x*0.54)*Math.cos(z*0.61) + 0.05*Math.sin(x)*Math.sin(z*0.39) + hill) * bank + edge*edge*0.022
  }
  const trail = (x:number,z:number) => {
    const ax = Math.abs(x)
    if (id === 'ford') {
      const center = Math.abs(z - 0.55 * Math.sin(x * 0.42))
      const fork = Math.abs(Math.abs(z) - 11 + clamp((ax - 5) * 0.85, 0, 11))
      return Math.min(center + Math.max(0, ax - 20), fork)
    }
    const t = clamp((ax-5)/(base-9),0,1)
    let nearest = Infinity
    for (const lane of lanes) nearest = Math.min(nearest,Math.abs(z - lane * (1-t*t*(3-2*t))))
    return nearest + Math.max(0,ax-base)
  }
  return { ...spec, id, width, depth, lanes, guard, channel, water, shore, onBridge, height, high, trail }
}

function compose(id: MapId) {
  const map = layout(id)
  const props = id === 'ford' ? original : generate(map)
  const posts = props.filter(p => p.type === 'post')
  return { ...map, props, posts }
}

type Layout = ReturnType<typeof layout>
function generate(m: Layout): Prop[] {
  const rand = randomSource(m.seed), props: Prop[] = []
  function pair(type:Prop['type'],x:number,z:number,radius:number) {
    props.push({type,x,z,radius},{type,x:-x,z:-z,radius})
  }
  pair('keep',m.base,0,3.15)
  for (const [x,z] of m.mines) pair('mine',x,z,1.65)
  for (const [x,z] of m.posts) pair('post',x,z,1.5)
  if (m.id === 'pines') {
    // Each bank controls one flank. A worker can open it from home.
    for (let k = -3; k <= 3; k++) pair('pine', -3.15, -16 + k * 1.35, 0.74)
  }
  const safe = [
    ...m.guards.map(([x,z]) => ({x,z,r:3.2})),
    ...m.mines.slice(1).map(([x,z]) => ({x:x-5.7,z,r:4.2})),
    ...m.posts.map(([x,z]) => ({x,z,r:3.3}))
  ]
  function plant(x:number,z:number,r:number,type:Prop['type']) {
    if (x > -3 || Math.abs(x) > m.width-0.5 || Math.abs(z) > m.depth-0.5) return
    if (m.shore(x,z) < r+0.65 || m.trail(x,z)<r+2.35) return
    if (x>=-m.base-5 && x<=-m.base+10 && Math.abs(z)<6.4) return
    if (Math.abs(x+m.base+1)<4.3 && z > -12 && z < 0) return
    if (safe.some(p=>distance(p,{x,z})<p.r+r) || props.some(p=>distance(p,{x,z})<p.radius+r+0.05)) return
    pair(type,x,z,r)
  }
  for (const [cx,cz,spread] of m.groves) {
    for (let i=0;i<65;i++) {
      const angle=rand()*Math.PI*2, d=spread*Math.sqrt(rand()), chance=rand()
      const type = chance < (m.id==='ash'?0.34:0.13) ? 'rock' : chance < (m.id==='pines'?0.21:0.54) ? 'birch' : 'pine'
      plant(cx+Math.sin(angle)*d,cz+Math.cos(angle)*d,0.57+rand()*0.41,type)
    }
  }
  for (let i=0;i<175;i++) {
    const x = i<100 ? -m.width+rand()*3 : -4-rand()*(m.width-4)
    const z = i<100 ? m.depth*(rand()*2-1) : (m.depth-rand()*2.4)*(i%2?1:-1)
    plant(x,z,0.7+rand()*0.52,rand()<0.27?'rock':'pine')
  }
  return props
}

export type Arena = ReturnType<typeof compose>
const cache = new Map<MapId,Arena>()
export function arena(id: MapId = 'ford'): Arena {
  let map = cache.get(id)
  if (!map) { map = compose(id); cache.set(id,map) }
  return map
}
export const atPost = (map:Arena, p:Point) => map.posts.some(o=>distance(o,p)<=6)
