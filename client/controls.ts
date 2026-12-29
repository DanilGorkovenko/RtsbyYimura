import type { Action } from '../shared/protocol.ts'
import type { Battlefield } from './scene/battlefield.ts'
import { minimap } from './minimap.ts'
import stats from '../shared/units.json'

type Pixel = { x: number; y: number }
const byId = (id: string) => document.getElementById(id)!

export function controls(field: Battlefield, ownSide: number, issue: (a: Action) => void, signal: AbortSignal) {
  const canvas = field.canvas
  const box = byId('selection')
  const cards = byId('cards')
  const keys = new Set<string>()
  const pointers = new Map<number, Pixel>()
  const groups = new Map<string, number[]>()
  let down: Pixel | undefined
  let cursor: Pixel | undefined
  let dragging = false
  const selected = field.selection
  const team = field.positions.filter(p => p.side === ownSide)
  const drawMap = minimap(byId('minimap') as HTMLCanvasElement, field, signal)

  function update() {
    for (const button of cards.querySelectorAll('button')) {
      button.setAttribute('aria-pressed', String(selected.has(Number(button.dataset.id))))
    }
    const first = team.find(p => selected.has(p.id))
    byId('squad-name').textContent = selected.size === 1 && first ? stats[first.role].name : 'Ваш отряд'
    byId('count').textContent = selected.size + ' / ' + team.length
    byId('stop').toggleAttribute('disabled', !selected.size)
  }

  function select(id: number, add: boolean, sameRole = false) {
    if (!add) selected.clear()
    if (sameRole) {
      const role = team.find(p => p.id === id)?.role
      for (const p of team) if (p.role === role) selected.add(p.id)
    } else if (add && selected.has(id)) selected.delete(id)
    else selected.add(id)
    update()
  }

  cards.replaceChildren()
  for (const p of team) {
    const b = document.createElement('button')
    b.type = 'button'
    b.dataset.id = String(p.id)
    b.title = stats[p.role].name + ' · Shift для группы'
    const img = document.createElement('img')
    img.draggable = false
    img.src = field.icons[p.role]
    img.alt = stats[p.role].name
    b.append(img)
    b.addEventListener('click', e => select(p.id, e.shiftKey, e.detail === 2), { signal })
    cards.append(b)
  }
  const all = () => { field.selectAll(); update() }
  const stop = () => { if (selected.size) issue({ type: 'stop', ids: [...selected] }) }
  const move = (x: number, y: number, queue: boolean) => {
    if (selected.size) issue({ type: 'move', ids: [...selected], target: field.ground(x, y), queue })
  }

  byId('all').addEventListener('click', all, { signal })
  byId('stop').addEventListener('click', stop, { signal })
  byId('home').addEventListener('click', () => field.home(), { signal })
  canvas.addEventListener('contextmenu', e => e.preventDefault(), { signal })
  canvas.addEventListener('wheel', e => {
    e.preventDefault()
    field.scale(Math.exp(-Math.sign(e.deltaY) * 0.13), e.clientX, e.clientY)
  }, { passive: false, signal })
  canvas.addEventListener('pointerdown', e => {
    if (e.button === 2) return move(e.clientX, e.clientY, e.shiftKey)
    if (e.button !== 0) return
    canvas.setPointerCapture(e.pointerId)
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    down = pointers.size === 1 ? { x: e.clientX, y: e.clientY } : undefined
    dragging = false
  }, { signal })
  canvas.addEventListener('pointermove', e => {
    const { clientX: x, clientY: y } = e
    if (e.pointerType === 'mouse') {
      cursor = { x, y }
      canvas.style.cursor = field.pick(x, y) ? 'pointer' : 'default'
    }
    const last = pointers.get(e.pointerId)
    if (!last) return
    pointers.set(e.pointerId, { x, y })
    if (e.pointerType === 'touch' && pointers.size === 2) {
      const other = [...pointers.entries()].find(([id]) => id !== e.pointerId)![1]
      const startDist = Math.hypot(last.x - other.x, last.y - other.y)
      if (startDist > 8) field.scale(Math.hypot(x - other.x, y - other.y) / startDist,
        (x + other.x) / 2, (y + other.y) / 2)
      return
    }
    if (!down) return
    if (Math.hypot(x - down.x, y - down.y) > 5) dragging = true
    if (!dragging) return
    if (e.pointerType === 'touch') {
      field.pan(last.x - x, last.y - y)
    } else {
      box.hidden = false
      Object.assign(box.style, {
        left: Math.min(x, down.x) + 'px', top: Math.min(y, down.y) + 'px',
        width: Math.abs(x - down.x) + 'px', height: Math.abs(y - down.y) + 'px'
      })
    }
  }, { signal })
  canvas.addEventListener('pointerup', e => {
    if (!pointers.delete(e.pointerId) || !down) return
    const { clientX: x, clientY: y } = e
    if (dragging) {
      if (e.pointerType !== 'touch') field.box(down.x, down.y, x, y, e.shiftKey)
    } else {
      const unit = field.pick(x, y)
      if (unit) select(unit.id, e.shiftKey)
      else if (e.pointerType === 'touch') move(x, y, false)
      else if (!e.shiftKey) selected.clear()
    }
    down = undefined
    box.hidden = true
    update()
  }, { signal })
  canvas.addEventListener('dblclick', e => {
    const unit = field.pick(e.clientX, e.clientY)
    if (unit) select(unit.id, e.shiftKey, true)
  }, { signal })
  canvas.addEventListener('pointerleave', () => { cursor = undefined }, { signal })
  function reset() {
    keys.clear()
    pointers.clear()
    down = cursor = undefined
    box.hidden = true
  }
  canvas.addEventListener('pointercancel', reset, { signal })
  window.addEventListener('blur', reset, { signal })
  window.addEventListener('resize', () => field.resize(), { signal })
  window.addEventListener('keydown', e => {
    if (document.querySelector('dialog[open]') || e.target instanceof HTMLInputElement) return
    if (/^Digit[1-9]$/.test(e.code)) {
      e.preventDefault()
      if (e.ctrlKey) groups.set(e.code, [...selected])
      else if (groups.has(e.code)) {
        selected.clear()
        for (const id of groups.get(e.code)!) selected.add(id)
        update()
      }
      return
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return
    keys.add(e.code)
    if (e.code === 'Space') { e.preventDefault(); field.home() }
    if (e.code === 'KeyQ') all()
    if (e.code === 'KeyX' && !e.repeat) stop()
    if (e.code === 'Escape') { selected.clear(); update() }
  }, { signal })
  window.addEventListener('keyup', e => keys.delete(e.code), { signal })
  signal.addEventListener('abort', reset)
  update()
  let previous = performance.now()
  let nextMap = 0
  return (now: number) => {
    const dt = Math.min(75, now - previous)
    previous = now
    if (now > nextMap) {
      drawMap()
      nextMap = now + 75
    }
    if (document.querySelector('dialog[open]') || !document.hasFocus()) return
    const isDown = (key: string, arrow: string) => Number(keys.has('Key' + key) || keys.has('Arrow' + arrow))
    const edge = (value: number, size: number) => value < 12 ? -1 : value > size - 12 ? 1 : 0
    const dx = isDown('D', 'Right') - isDown('A', 'Left') || (cursor ? edge(cursor.x, innerWidth) : 0)
    const dy = isDown('S', 'Down') - isDown('W', 'Up') || (cursor ? edge(cursor.y, innerHeight) : 0)
    field.pan(dx * dt * 0.61, dy * dt * 0.61)
  }
}
