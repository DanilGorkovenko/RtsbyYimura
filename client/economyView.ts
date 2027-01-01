import { battleLayer } from './combatView.ts'
import { complete, resources, placement, plans, radius, remaining, ticks, type Kind } from '../shared/economy.ts'
import type { Point } from '../shared/protocol.ts'
import type { Battlefield } from './scene/battlefield.ts'
import { modelWidth, picture } from './scene/settlement.ts'

export type Cursor = { x: number; y: number }
export type Preview = { kind: Kind; point?: Point }

export function buildingAt(field: Battlefield, cursor: Cursor) {
  const p = field.ground(cursor.x, cursor.y)
  return field.economy.buildings.find(b => {
    const foot = field.project(b)
    const r = radius(b) * field.pixels
    return Math.hypot(p.x - b.x, p.z - b.z) < radius(b) + 0.2 ||
      (Math.abs(cursor.x - foot.x) < r * 0.88 && cursor.y < foot.y && cursor.y > foot.y - r * 1.55)
  })
}

export function resourceAt(field: Battlefield, cursor: Cursor) {
  const {nodes} = resources(field.map.id)
  let best: typeof nodes[number] | undefined, min = Infinity
  for (const n of nodes) {
    if (!remaining(field.economy, n.id)) continue
    const p = field.project(n, n.type === 'gold' ? 1 : n.radius * 1.65)
    const d = Math.hypot(cursor.x - p.x, (cursor.y - p.y) * 0.76)
    if (d < min && d < Math.max(13, (n.radius + 0.4) * field.pixels)) { best = n; min = d }
  }
  return best
}

export function indicators(field: Battlefield) {
  const canvas = document.getElementById('indicators') as HTMLCanvasElement
  const ctx = canvas.getContext('2d')!
  const drawCombat = battleLayer(field, ctx)
  let previous = { ...field.economy.stocks[field.side] }
  let gains: { text: string; color: string; since: number; offset: number }[] = []
  function tag(x: number, y: number, text: string, color: string) {
    const w = ctx.measureText(text).width + 18
    x = Math.max(w / 2 + 3, Math.min(canvas.clientWidth - w / 2 - 3, x))
    ctx.fillStyle = '#091422ec'
    ctx.strokeStyle = '#ddbd7caa'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.roundRect(x - w / 2, y - 12, w, 24, 4)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = color
    ctx.fillText(text, x, y + 0.5)
  }
  function ring(x: number, y: number, r: number, color: string) {
    ctx.strokeStyle = color
    ctx.fillStyle = color + '25'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.ellipse(x, y, r, r * 0.77, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
  }
  return (now: number, hover: Cursor | undefined, building: number | undefined, plan?: Preview) => {
    const dpr = Math.min(devicePixelRatio, 2)
    const w = canvas.clientWidth, h = canvas.clientHeight
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, w, h)
    ctx.font = '700 13px "Manrope Variable", sans-serif'
    ctx.textBaseline = 'middle'
    ctx.textAlign = 'center'
    const eco = field.economy
    const scale = field.pixels
    const hovered = hover && !plan ? resourceAt(field, hover) : undefined
    for (const post of field.map.posts) {
      const p = field.project(post,4.5)
      if (p.x>0 && p.x<w && p.y>0 && p.y<h && scale>12) tag(p.x,p.y,'Вольный лагерь · Лавка','#7affeb')
    }
    for (const n of resources(field.map.id).nodes) {
      if (!remaining(eco, n.id) || (n.type !== 'gold' && hovered !== n)) continue
      const p = field.project(n, n.type === 'gold' ? 3.5 : n.radius * 4.5)
      if (p.x < 0 || p.x > w || p.y < 0 || p.y > h) continue
      const gold = n.type === 'gold'
      const label = (gold ? 'Шахта · ' : 'Дерево · ') + remaining(eco, n.id)
      if (hovered === n || gold && scale > 14) tag(p.x, p.y - 8, label, gold ? '#ffdb75' : '#bbefa2')
      if (n === hovered) {
        const foot = field.project(n)
        ring(foot.x, foot.y, n.radius * scale * 1.1, '#ffe394')
      }
    }
    for (const b of eco.buildings) {
      if (!b.hp) continue
      const selected = b.id === building
      const done = complete(b)
      const spec = plans[b.kind]
      const foot = field.project(b)
      if (selected) ring(foot.x, foot.y, (spec.radius + 0.22) * scale, '#ffe394')
      if (!selected && done && b.hp === spec.hp && !b.queue) continue
      const p = field.project(b, spec.radius * (done ? 2.42 : 1.85))
      if (p.x < 0 || p.x > w || p.y < 0 || p.y > h) continue
      const y = p.y - 10
      const ratio = done ? b.hp / spec.hp : b.built / ticks(b.kind)
      const label = done ? spec.name + (b.hp < spec.hp ? ' · ' + b.hp : '') : spec.name + ' · ' + Math.floor(ratio * 100) + '%'
      tag(p.x, y, label, b.side === 0 ? '#a5d9ff' : '#ffb6ad')
      ctx.fillStyle = '#101825'
      ctx.fillRect(p.x - 39, y + 12, 78, 6)
      ctx.fillStyle = !done ? '#f9c76e' : ratio === 1 ? '#7ce198' : '#ffab5e'
      ctx.fillRect(p.x - 38, y + 13, 76 * ratio, 4)
    }
    drawCombat(now, hover)
    for (const u of field.live) {
      if (!u.hp) continue
      if (!u.cargo && (!u.job || u.moving || u.side !== field.side)) continue
      const p = field.project(u, 2.8)
      if (u.cargo) {
        ctx.fillStyle = u.cargo.type === 'gold' ? '#ffcf3b' : '#c68743'
        ctx.strokeStyle = '#482b1b'
        ctx.lineWidth = 1.8
        ctx.beginPath()
        ctx.roundRect(p.x - 6, p.y - 9, 12, 8, 2)
        ctx.fill()
        ctx.stroke()
      } else {
        ctx.lineWidth = 2
        ctx.strokeStyle = '#fff4b6'
        ctx.beginPath()
        ctx.arc(p.x, p.y - 3, 4, now / 230, now / 230 + 4.8)
        ctx.stroke()
      }
    }
    const stock = eco.stocks[field.side]
    for (const key of ['gold', 'wood'] as const) {
      const delta = stock[key] - previous[key]
      if (delta > 0) gains.push({ text: '+' + delta, since: now, color: key === 'gold' ? '#ffdc6b' : '#c3f49a', offset: key === 'gold' ? -1 : 1 })
    }
    previous = { ...stock }
    gains = gains.filter(g => now - g.since < 1050)
    const base = field.project(eco.buildings[field.side], 3.5)
    for (const g of gains) {
      const t = (now - g.since) / 1050
      const x = base.x + g.offset * 31, y = base.y - 38 * t
      ctx.globalAlpha = Math.min(1, 2 * (1 - t))
      ctx.strokeStyle = '#111e2d'
      ctx.lineWidth = 3
      ctx.strokeText(g.text, x, y)
      ctx.fillStyle = g.color
      ctx.fillText(g.text, x, y)
    }
    ctx.globalAlpha = 1
    if (!plan?.point) return
    const { kind, point } = plan
    const error = placement(eco, field.live, field.side, kind, point)
    const p = field.project(point)
    const color = error ? '#ff7565' : '#7fffaa'
    const size = modelWidth(kind) * scale
    ring(p.x, p.y, plans[kind].radius * scale, color)
    ctx.globalAlpha = error ? 0.43 : 0.77
    ctx.drawImage(picture(kind, field.side), p.x - size / 2, p.y - size * 222 / 320, size, size)
    ctx.globalAlpha = 1
    tag(p.x, Math.max(72, p.y - size * 0.60), error || plans[kind].name + ' · Можно строить', color)
  }
}
