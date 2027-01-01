import { campColor, camps, type Monster } from '../shared/rpg.ts'
import { complete, radius } from '../shared/economy.ts'
import type { Battlefield } from './scene/battlefield.ts'

export function minimap(canvas: HTMLCanvasElement, field: Battlefield, signal: AbortSignal) {
  const {width:HALF_WIDTH,depth:HALF_DEPTH,props,bridges:BRIDGES,channel:river,palette,water} = field.map
  const unit = 6
  const w = HALF_WIDTH * 2 * unit, h = HALF_DEPTH * 2 * unit
  const xPixel = (x:number)=>(x+HALF_WIDTH)*unit
  const zPixel = (z:number)=>(z+HALF_DEPTH)*unit
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!
  const terrain = document.createElement('canvas')
  terrain.width = w
  terrain.height = h
  const bg = terrain.getContext('2d')!
  let stamp = ''
  function refreshTerrain() {
    const cleared = Object.keys(field.economy.left).filter(k => !field.economy.left[Number(k)])
    const next = 'map:' + cleared.join()
    if (stamp === next) return
    stamp = next
    bg.fillStyle = field.map.id==='ford'?'#7e904e':palette[1]
    bg.fillRect(0, 0, w, h)
    for (let i = 0; i < h; i++) {
      const z = i/unit-HALF_DEPTH, r=water(z)*unit
      bg.fillStyle = palette[4]
      if(r) bg.fillRect(xPixel(river(z))-r,i,2*r,1)
      else { bg.fillStyle='#a66448'; bg.fillRect(w/2-8*unit,i,16*unit,1) }
    }
    bg.fillStyle = '#cfad70'
    for (const z of BRIDGES) bg.fillRect(w / 2 - 29, zPixel(z) - 9, 58, 18)
    for (const [id, p] of props.entries()) {
      if (p.type === 'keep' || field.economy.left[id] === 0) continue
      bg.fillStyle = p.type === 'rock' ? '#696858' : palette[5]
      if (p.type==='post') {
        const x=xPixel(p.x), z=zPixel(p.z)
        bg.beginPath(); bg.moveTo(x,z-13); bg.lineTo(x+11,z+8); bg.lineTo(x-11,z+8); bg.closePath()
        bg.fillStyle='#78fff0'; bg.fill(); bg.strokeStyle='#003541'; bg.lineWidth=3; bg.stroke()
      } else if (p.type === 'mine') {
        bg.save()
        bg.translate(xPixel(p.x), zPixel(p.z))
        bg.rotate(Math.PI / 4)
        bg.fillStyle = '#ffda54'
        bg.strokeStyle = '#61431d'
        bg.lineWidth = 2
        bg.fillRect(-7, -7, 14, 14)
        bg.strokeRect(-7, -7, 14, 14)
        bg.restore()
      } else {
        bg.beginPath()
        bg.arc(xPixel(p.x), zPixel(p.z), p.radius * unit * 1.24, 0, 2 * Math.PI)
        bg.fill()
      }
    }
  }
  function aim(event: PointerEvent) {
    const rect = canvas.getBoundingClientRect()
    field.focus({
      x: ((event.clientX - rect.left) / rect.width * 2 - 1) * HALF_WIDTH,
      z: ((event.clientY - rect.top) / rect.height * 2 - 1) * HALF_DEPTH
    })
  }
  canvas.addEventListener('pointerdown', event => {
    canvas.setPointerCapture(event.pointerId)
    aim(event)
  }, { signal })
  canvas.addEventListener('pointermove', event => {
    if (canvas.hasPointerCapture(event.pointerId)) aim(event)
  }, { signal })
  return () => {
    refreshTerrain()
    ctx.drawImage(terrain, 0, 0)
    for (const b of field.economy.buildings) {
      if (!b.hp) continue
      const r = radius(b) * unit * 0.85
      const x = xPixel(b.x), z = zPixel(b.z)
      ctx.fillStyle = b.side ? '#c4393a' : '#2465cc'
      ctx.strokeStyle = complete(b) ? '#fff2b5' : '#feaa45'
      ctx.lineWidth = 2
      ctx.fillRect(x-r, z-r, 2*r, 2*r)
      ctx.strokeRect(x-r, z-r, 2*r, 2*r)
    }
    for (const item of field.battle.drops) {
      ctx.fillStyle = '#ffec95'
      ctx.fillRect(xPixel(item.x)-4,zPixel(item.z)-4,8,8)
    }
    for (const p of field.positions) {
      const who = field.live[p.id]
      if (who.side === 2 || who.hero) {
        const x = xPixel(p.x), z = zPixel(p.z)
        ctx.fillStyle = who.side === 2 ? campColor[camps[p.role as Monster].tier] : '#ffdf87'
        ctx.beginPath(); ctx.arc(x,z,who.hero ? 9 : 6,0,Math.PI*2); ctx.fill()
        ctx.lineWidth=1.4; ctx.strokeStyle = '#251c1a'; ctx.stroke()
        if (!who.hero) continue
      }
      ctx.fillStyle = p.side ? '#ff4147' : '#399bff'
      ctx.strokeStyle = field.selection.has(p.id) ? '#fff9ac' : '#251c1a'
      ctx.lineWidth = 1.8
      ctx.beginPath()
      ctx.arc(xPixel(p.x), zPixel(p.z), field.live[p.id]?.role === 'worker' ? 3.6 : 5, 0, 2 * Math.PI)
      ctx.fill()
      ctx.stroke()
    }
    const { x, z, rx, rz, yaw } = field.bounds
    ctx.save()
    ctx.translate(xPixel(x), zPixel(z))
    ctx.rotate(-yaw)
    ctx.strokeStyle = '#fff6cf'
    ctx.lineWidth = 2.4
    ctx.strokeRect(-rx * unit, -rz * unit, rx * 2 * unit, rz * 2 * unit)
    ctx.restore()
  }
}
