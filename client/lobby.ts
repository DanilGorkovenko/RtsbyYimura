import { camps, campColor } from '../shared/rpg.ts'
import { BRIDGES, props, river } from '../shared/map.ts'
import type { Lobby, LobbyCommand, Side } from '../shared/protocol.ts'

// Preview the real terrain without constructing a renderer or starting a match.
function chart(canvas: HTMLCanvasElement) {
  const c = canvas.getContext('2d')!
  c.translate(300, 190)
  const meadow = c.createRadialGradient(0, 0, 5, 0, 0, 360)
  meadow.addColorStop(0, '#8a9859')
  meadow.addColorStop(1, '#2e6145')
  c.fillStyle = meadow
  c.fillRect(-300, -190, 600, 380)
  c.lineCap = 'round'
  for (const z of BRIDGES) {
    c.strokeStyle = '#c1a361'
    c.lineWidth = 9
    c.beginPath()
    c.moveTo(-180, 0); c.bezierCurveTo(-100, 0, -98, z * 10, -40, z * 10)
    c.lineTo(40, z * 10); c.bezierCurveTo(98, z * 10, 100, 0, 180, 0)
    c.stroke()
  }
  for (const [w, color] of [[56, '#ccb673'], [47, '#225674'], [39, '#367f99']] as const) {
    c.beginPath(); c.strokeStyle = color; c.lineWidth = w
    for (let z = -200; z <= 200; z++) c.lineTo(river(z / 10) * 10, z)
    c.stroke()
  }
  for (const z of BRIDGES) {
    c.fillStyle = '#533b2e'; c.fillRect(-46, z * 10 - 18, 92, 36)
    c.fillStyle = '#e4bb79'
    for (let i = 0; i < 10; i++) c.fillRect(-44 + i * 9, z * 10 - 14, 7, 28)
  }
  for (const p of props) {
    c.save(); c.translate(p.x * 10, p.z * 10)
    if (p.type === 'keep') {
      c.strokeStyle = '#ffdc97'; c.lineWidth = 3; c.fillStyle = p.x < 0 ? '#214ad4' : '#bb292e'
      c.beginPath(); c.arc(0, 0, 24, 0, Math.PI * 2); c.fill(); c.stroke()
      c.fillStyle = '#ffefca'; c.fillRect(-12, -6, 24, 17)
      for (let j = -12; j < 12; j += 9) c.fillRect(j, -12, 6, 8)
      c.fillStyle = '#292532'; c.fillRect(-3, 3, 6, 8)
    } else if (p.type === 'mine') {
      c.rotate(Math.PI / 4); c.fillStyle = '#694719'; c.fillRect(-10, -10, 20, 20)
      c.fillStyle = '#ffdb59'; c.fillRect(-7, -7, 14, 14)
    } else {
      c.fillStyle = p.type === 'rock' ? '#626e60' : '#224735'
      c.beginPath(); c.arc(0, 2, p.radius * 12, 0, Math.PI * 2); c.fill()
      c.fillStyle = p.type === 'rock' ? '#8f9789' : p.type === 'pine' ? '#356032' : '#668645'
      c.beginPath(); c.arc(-1, -3, p.radius * 9, 0, Math.PI * 2); c.fill()
    }
    c.restore()
  }
  for (const { x, z, tier } of Object.values(camps)) for (const sign of [-1, 1]) {
    c.beginPath()
    c.arc(x * sign * 10, z * sign * 10, tier === 3 ? 9 : 7, 0, 2 * Math.PI)
    c.fillStyle = campColor[tier]; c.fill()
    c.lineWidth = 3; c.strokeStyle = '#25312b'; c.stroke()
  }
}

export function lobbyPanel(send: (action: LobbyCommand) => void) {
  const get = (id: string) => document.getElementById(id)!
  const launch = get('launch') as HTMLButtonElement, ready = get('ready') as HTMLButtonElement
  let marked = false, drawn = false
  launch.onclick = () => { launch.disabled = true; send({ type: 'launch' }) }
  ready.onclick = () => { ready.disabled = true; send({ type: 'ready', ready: !marked }) }
  return (side: Side, state: Lobby, paused: boolean) => {
    if (!drawn) { chart(get('chart') as HTMLCanvasElement); drawn = true }
    marked = state.ready
    const full = state.players === 2
    get('host-role').textContent = side === 0 ? 'Создатель · Вы' : 'Создатель'
    get('guest-role').textContent = !full ? 'Свободное место' : side ? 'Гость · Вы' : 'Гость'
    get('guest-state').textContent = !full ? 'Ожидание' : marked ? 'Готов' : 'В лобби'
    get('guest-state').classList.toggle('marked', marked)
    get('party-count').textContent = state.players + ' / 2'
    get('lobby-note').textContent = paused ? 'Ждём восстановления связи' :
      !full ? 'Пригласите второго игрока по ссылке или коду.' :
      side ? marked ? 'Вы готовы. Ждём старта матча.' : 'Подтвердите готовность к матчу.' :
      marked ? 'Соперник готов. Можно начинать!' : 'Ждём готовности второго игрока.'
    ready.hidden = !side
    launch.hidden = !!side
    ready.disabled = paused || !full
    ready.textContent = marked ? 'Отменить готовность' : 'Готов'
    launch.disabled = paused || !full || !marked
    get('invite').hidden = get('lan-note').hidden = !!side
  }
}
