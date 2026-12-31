import type { Battlefield } from './scene/battlefield.ts'
import type { Cursor } from './economyView.ts'
import type { Point } from '../shared/protocol.ts'
import { profile, camps, campColor, type Monster, items, tints } from '../shared/rpg.ts'
import stats from '../shared/units.json'

const tau = Math.PI * 2
const blend = (a: number, b: number, t: number) => a + (b - a) * t

export function battleLayer(field: Battlefield, ctx: CanvasRenderingContext2D) {
  let previous = -1, then = 0
  function arc(p: Cursor, r: number, color: string) {
    ctx.beginPath()
    ctx.arc(p.x, p.y, r, 0, tau)
    ctx.fillStyle = color
    ctx.fill()
  }
  function label(p: Cursor, value: string, color: string) {
    ctx.lineWidth = 3
    ctx.strokeStyle = '#0a121dee'
    ctx.strokeText(value, p.x, p.y)
    ctx.fillStyle = color
    ctx.fillText(value, p.x, p.y)
  }
  return (now: number, cursor?: Cursor) => {
    const { tick, effects, shots } = field.battle
    if (tick !== previous) { then = now; previous = tick }
    const time = tick + Math.min(1.95, (now - then) / 50)
    const scale = field.pixels
    const enemy = cursor && field.pick(cursor.x, cursor.y, true)
    ctx.save()
    ctx.lineCap = 'round'
    for (const loot of field.battle.drops) {
      const p = field.project(loot, 0.5 + 0.12 * Math.cos(now/350))
      const item = items[loot.item]
      arc(p,12,'#241623df')
      label(p,'◆',tints[item.tier])
      label({ x:p.x, y:p.y-19 },item.name,tints[item.tier])
    }
    for (const u of field.live) {
      if (!u.hp || u.veil && u.side !== field.side) continue
      const s = profile(u)
      const height = s.flying ? 4.65 : 2.85 * s.scale
      const hovered = enemy?.id === u.id
      const wounded = u.hp < s.hp
      const p = field.project(u, height)
      if (p.x < -60 || p.y < -35 || p.x > ctx.canvas.clientWidth + 60 || p.y > ctx.canvas.clientHeight + 210) continue
      if (u.hero || u.side === 2 || u.ward || u.fury && u.fury > tick) {
        const ground = field.project(u,0.11)
        const hue = u.side === 2 ? campColor[camps[u.role as Monster].tier] : u.ward ? '#7ce8ff' : u.veil ? '#ce92fe' : '#ffe480'
        ctx.strokeStyle = hue
        ctx.lineWidth = Math.max(1.25,scale*0.058)
        ctx.beginPath()
        ctx.ellipse(ground.x,ground.y,scale*1.05,scale*0.79,0,0,tau)
        ctx.stroke()
        if (u.ward) {
          ctx.strokeStyle = '#aaf3ffbb'
          ctx.beginPath(); ctx.arc(p.x,p.y + scale*0.97,scale*1.42,0,tau); ctx.stroke()
        }
      }
      const age = time - (u.swing ?? -99)
      if (age < 8 && age >= 0 && s.reach < 3) {
        const k = age / 8
        const q = field.project(u, 1.3)
        const angle = Math.atan2(Math.cos((u.angle ?? 0) - 0.238) * 0.77, Math.sin((u.angle ?? 0) - 0.238))
        ctx.save()
        ctx.translate(q.x, q.y)
        ctx.rotate(angle)
        ctx.globalAlpha = 1 - k
        ctx.beginPath()
        ctx.arc(0, 0, scale * 1.36, -1.22 + k * 1.6, 0.44 + k)
        ctx.strokeStyle = '#fff5bb'
        ctx.lineWidth = Math.max(2, 0.12 * scale)
        ctx.stroke()
        ctx.restore()
      }
      if (!u.hero && u.side !== 2 && !hovered && !wounded && !u.casting && !u.focus && !field.selection.has(u.id)) continue
      if (u.role === 'worker' && !wounded && !hovered && !u.focus) continue
      const width = Math.min(56, Math.max(20, scale * 1.23))
      const x = Math.round(p.x - width / 2), y = Math.round(p.y - 6)
      ctx.fillStyle = '#101521'
      ctx.fillRect(x - 1, y - 1, width + 2, s.mana ? 10 : 6)
      ctx.fillStyle = u.side === field.side ? '#8cee95' : '#ff7768'
      ctx.fillRect(x, y, width * u.hp / s.hp, 4)
      if (s.mana) {
        ctx.fillStyle = '#70cafa'
        ctx.fillRect(x, y + 5, width * (u.mana ?? 0) / s.mana, 3)
      }
      if (!hovered && u.hero) label({ x: p.x, y: p.y - 14 }, s.name + ' · ' + u.hero.level, '#ffe08b')
      if (!hovered && u.side === 2) label({ x:p.x, y:p.y - 14 },s.name,campColor[camps[u.role as Monster].tier])
      const status = u.veil ? 'Тень' : (u.fury ?? 0) > tick ? 'Клич' : u.casting ? 'Призыв' : (u.stun ?? 0) > tick ? 'Оглушение' : (u.poison ?? 0) > tick ? 'Яд' :
        (u.slow ?? 0) > tick ? 'Холод' : (u.silence ?? 0) > tick ? 'Безмолвие' : ''
      if (hovered || status) label({ x: p.x, y: y - (!hovered && (u.hero || u.side === 2) ? 26 : 11) }, hovered ? s.name + ' · ' + u.hp : status, hovered ? '#ffdfab' : '#d4f3ff')
    }
    for (const shot of shots) {
      const t = Math.min(1, Math.max(0, (time - shot.start) / (shot.end - shot.start)))
      const heavy = shot.role === 'siege'
      const target = shot.aim.type === 'unit' ? field.live[shot.aim.id] : undefined
      const finish = !heavy && target?.hp ? target : shot.to
      const endH = target && stats[target.role].flying ? 3.1 : shot.aim.type === 'building' ? 1.85 : 1.3
      const startH = shot.role === 'tower' ? 3.75 : shot.role === 'scout' ? 3.05 : 1.98
      function pos(k: number) {
        const p: Point = { x: blend(shot.from.x, finish.x, k), z: blend(shot.from.z, finish.z, k) }
        return field.project(p, blend(startH, endH, k) + 4 * k * (1 - k) * (heavy ? 3.9 : 0.85))
      }
      const head = pos(t), tail = pos(t - 0.08)
      const magic = shot.role === 'mage' || shot.role === 'healer' || shot.role === 'scout'
      const color = shot.role === 'mage' ? '#6bdeff' : shot.role === 'healer' ? '#77ffba' :
        shot.role === 'scout' ? '#b5ed57' : heavy ? '#ff9442' : '#ffe599'
      ctx.save()
      ctx.translate(head.x, head.y)
      ctx.rotate(Math.atan2(head.y - tail.y, head.x - tail.x))
      ctx.scale(Math.max(0.64, Math.min(1.85, scale / 28)), Math.max(0.64, Math.min(1.85, scale / 28)))
      const trail = ctx.createLinearGradient(-34, 0, 0, 0)
      trail.addColorStop(0, color + '00')
      trail.addColorStop(1, color)
      ctx.fillStyle = trail
      ctx.fillRect(-34, -2, 34, 4)
      if (magic || heavy) {
        ctx.shadowColor = color
        ctx.shadowBlur = 11
        arc({ x: 0, y: 0 }, heavy ? 9 : 6, color)
        arc({ x: 0, y: 0 }, heavy ? 7 : 3.5, heavy ? '#413946' : '#fff')
      } else {
        ctx.fillStyle = '#45251c'
        ctx.fillRect(-21, -1.7, 21, 3.4)
        ctx.fillStyle = '#fff4ce'
        ctx.fillRect(-21, -0.75, 21, 1.5)
        ctx.beginPath()
        ctx.moveTo(5, 0); ctx.lineTo(-4, -4); ctx.lineTo(-4, 4); ctx.closePath()
        ctx.fill()
      }
      ctx.restore()
    }
    for (const e of effects) {
      const k = (time - e.tick) / 16
      if (k < 0 || k >= 1) continue
      if (e.kind === 'spell') {
        const p = field.project(e,0.4), color = e.color || '#ffe69a'
        ctx.save()
        ctx.globalAlpha = 1-k
        ctx.strokeStyle = color; ctx.lineWidth = 3
        if (e.from) {
          const a = field.project(e.from,1.8)
          ctx.beginPath(); ctx.moveTo(a.x,a.y)
          for (let i=1;i<8;i++) ctx.lineTo(blend(a.x,p.x,i/8),blend(a.y,p.y,i/8)+Math.sin(i*7.7)*6)
          ctx.lineTo(p.x,p.y); ctx.stroke()
        }
        const r = Math.max(8,scale*(e.radius ?? 1.6)*Math.sqrt(k))
        ctx.fillStyle = color+'30'
        ctx.beginPath(); ctx.ellipse(p.x,p.y,r,r*0.74,0,0,tau); ctx.fill(); ctx.stroke()
        for (let i=0;i<16;i++) {
          const a = i*tau/16+k
          arc({x:p.x+r*Math.cos(a), y:p.y+r*0.74*Math.sin(a)-k*35},3-k*2,color)
        }
        if (e.label) label({x:p.x,y:p.y-46-k*57},e.label,color)
        ctx.restore()
        continue
      }
      const fall = e.kind === 'fall', ruin = e.kind === 'ruin'
      const area = e.kind === 'rock' || e.kind === 'frost'
      const critical = e.kind === 'critical'
      const p = field.project(e, area ? 0.23 : ruin || fall ? 1.3 : 2.4)
      const color = e.kind === 'frost' ? '#93f9ff' : e.kind === 'heal' ? '#7bf599' :
        critical || area || ruin ? '#ffbf53' : e.side === field.side ? '#ff9186' : '#fff3cb'
      ctx.globalAlpha = Math.min(1, (1 - k) * 1.7)
      if (area || ruin || fall) {
        const r = scale * Math.sqrt(k) * (ruin ? 3 : fall ? 1 : 2.4)
        ctx.strokeStyle = color
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.ellipse(p.x, p.y, r, r * 0.7, 0, 0, tau)
        ctx.stroke()
        for (let j = 0; j < 10; j++) {
          const a = j * tau / 10
          arc({ x: p.x + Math.sin(a) * r, y: p.y + Math.cos(a) * r * 0.62 - Math.sin(k * Math.PI) * (j % 3) * 9 },
            (1 - k) * (ruin ? 9 : 4), j % 2 ? color : '#f6db99')
        }
      } else {
        const msg = e.kind === 'miss' ? 'Мимо' : (e.kind === 'heal' ? '+' : '−') + e.value + (critical ? '!' : '')
        label({ x: p.x + 15, y: p.y - 37 * k }, msg, color)
      }
    }
    ctx.restore()
  }
}
