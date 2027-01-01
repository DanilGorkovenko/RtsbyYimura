import test from 'node:test'
import assert from 'node:assert/strict'
import {arena, atPost, mapIds, mercenaries, validMap} from '../shared/arenas.ts'
import { distance } from '../shared/map.ts'
import { placement, supply } from '../shared/economy.ts'
import { Simulation } from '../server/simulation.ts'
import { validateAction } from '../server/validate.ts'
import type { Point } from '../shared/protocol.ts'

test('four distinct layouts plus the original quick test, no arbitrary client map data', () => {
  assert.equal(mapIds.length,5)
  for(const bad of [undefined, {}, 'constructor', 'toString', '__proto__', 'bad-id']) assert.equal(validMap(bad),false)
  assert.equal(new Set(mapIds.map(id=>JSON.stringify(arena(id).props))).size,5)
  const legacy = JSON.parse(JSON.stringify(new Simulation(true)))
  delete legacy.economy.mapId
  assert.equal(Simulation.restore(legacy).map.id,'ford')
  const order = {type:'move',target:{x:45,z:3},queue:false,ids:[0]}
  assert.ok(validateAction(order,'winds'))
  assert.equal(validateAction(order,'ford'),null)
  assert.equal(validateAction(order,'ash'),null)
  assert.equal(validateAction({type:'contract',role:'wyrm',hero:12}),null)
})

for(const id of mapIds) {
  test(id + ' • symmetric starts, accessible camps, posts, mines, enemy base and expansions', () => {
    const s = new Simulation(true,id), map=s.map
    assert.equal(map.id,id)
    assert.equal(s.units.filter(v=>v.side===2).length,14)
    assert.ok(s.units.every(v=>s.nav.walkable(v)))
    assert.equal(s.resources.nodes.filter(n=>n.type==='gold').length,map.mines.length*2)
    for(const p of map.props) assert.ok(map.props.some(q=>q.type===p.type && q.x===-p.x && q.z===-p.z))
    const points: Point[] = [...map.props.filter(p=>p.type==='mine'||p.type==='post'),...s.units.slice(18)]
    for(const side of [0,1] as const) {
      const start=s.units[1+6*side]
      for(const p of [...points, s.units[7-6*side]]) {
        const end=s.nav.nearestFree(p), path=s.nav.route(start,end)
        assert.ok(path.length && distance(path.at(-1)!,end)<0.1,'cannot reach '+JSON.stringify(end))
      }
      if(id !== 'ford') for(const [x,z] of map.mines.slice(1)) {
        const sign=side?-1:1, p={x:(x-5.7)*sign,z:z*sign}
        assert.equal(placement(s.economy,[],side,'keep',p),'')
      }
    }
  })
  if(id==='ford') continue
  test(id + ' • both teams harvest and clear the nearby wolves',()=>{
    const s=new Simulation(true,id)
    for(const side of [0,1] as const){
      const workers=side?[17,16]:[12,13]
      s.command(side,{type:'gather',ids:[workers[0]],resource:'gold'})
      s.command(side,{type:'gather',ids:[workers[1]],resource:'wood'})
      s.command(side,{type:'hireHero',role:'tempest'})
      const ids=[0,1,2,3,4,5].map(n=>n+side*6).concat(s.units.at(-1)!.id)
      s.command(side,{type:'assault',ids,target:s.units[18+2*side].anchor!})
    }
    s.advanceTo(340)
    assert.deepEqual(s.battle.monsters,[2,2])
    assert.deepEqual(s.battle.xp,[195,195])
    for(const stock of s.economy.stocks) assert.ok(stock.gold>380 && stock.wood>180)
  })
  test(id + ' • field trade and recruitment need an owned hero, spare population and gold',()=>{
    const s=new Simulation(true,id)
    s.command(0,{type:'hireHero',role:'tempest'})
    const u=s.units.at(-1)!, hero=u.id
    const hire = {type:'contract',role:'archer',hero} as const
    assert.throws(()=>s.command(0,hire),/лагерю/)
    s.command(0,{type:'move',ids:[hero],target:s.map.posts[0],queue:false})
    s.advanceTo(220)
    assert.ok(atPost(s.map,u))
    assert.throws(()=>s.command(1,hire),/своего/)
    s.command(0,{type:'buy',item:'life',hero})
    assert.deepEqual(u.hero!.bag,['life'])
    s.command(0,hire)
    assert.equal(s.economy.stocks[0].gold,320-40-mercenaries.archer)
    assert.equal(s.units.at(-1)?.role,'archer')
    assert.deepEqual(s.units.at(-1)?.order,{mode:'follow',ally:hero})
    assert.throws(()=>s.command(0,{...hire,role:'knight'}),/золота/)
    s.command(0,hire)
    assert.equal(supply(s.economy,s.units,0).used,12)
    assert.throws(()=>s.command(0,hire),/армии/)
  })
}

test('a worker from either bank can open one flank without affecting other rooms', () => {
  const shortcut = (s: Simulation, z: number) => {
    const goal = { x: 7, z }
    const path = s.nav.route({ x: -7, z }, goal)
    return path.length > 0 && distance(path.at(-1)!, goal) < 0.1 && path.every(p => Math.abs(p.z - z) < 4)
  }
  for (const side of [0, 1] as const) {
    const s = new Simulation(true, 'pines'), z = side ? 16 : -16
    const tree = s.resources.nodes.find(n => n.z === z && n.type === 'wood' && Math.abs(n.x) < 4)!
    assert.ok(tree)
    assert.ok(!shortcut(s, z))
    s.command(side, { type: 'gather', resource: 'wood', node: tree.id, ids: [side ? 17 : 12] })
    s.advanceTo(4100)
    assert.equal(s.economy.left[tree.id], 0)
    assert.ok(shortcut(s, z))
    assert.ok(!shortcut(s, -z))
    assert.ok(shortcut(Simulation.restore(JSON.parse(JSON.stringify(s))), z))
    assert.ok(!shortcut(new Simulation(true, 'pines'), z))
  }
})

test('the lake blocks the centre and the plateau gives ranged attacks a downhill bonus', () => {
  assert.ok(!new Simulation(true, 'lake').nav.walkable({ x: 0, z: 0 }))
  assert.ok(new Simulation(true, 'ash').nav.walkable({ x: 0, z: 0 }))
  function arrow(x: number, target: number) {
    const s = new Simulation(false, 'ash')
    Object.assign(s.units[3], { x, z: 0 })
    Object.assign(s.units[6], { x: target, z: 0 })
    s.command(0, { type: 'attack', ids: [3], enemy: { type: 'unit', id: 6 } })
    s.step()
    return s.battle.shots.find(shot => shot.role === 'archer')!.power
  }
  const normal = arrow(-11, -16), downhill = arrow(-6, -11)
  assert.equal(arrow(-2, -7), normal)
  assert.equal(arrow(-11, -6), normal)
  assert.ok(Math.abs(downhill - normal * 1.15) <= 1)
})
