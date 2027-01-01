import {drawChart} from './atlas.ts'
import {arena, type MapId} from '../shared/arenas.ts'
import type { Lobby, LobbyCommand, Side } from '../shared/protocol.ts'

export function lobbyPanel(send: (action: LobbyCommand) => void) {
  const get = (id: string) => document.getElementById(id)!
  const launch = get('launch') as HTMLButtonElement, ready = get('ready') as HTMLButtonElement
  let marked = false, drawn: MapId | undefined
  launch.onclick = () => { launch.disabled = true; send({ type: 'launch' }) }
  ready.onclick = () => { ready.disabled = true; send({ type: 'ready', ready: !marked }) }
  return (side: Side, state: Lobby, paused: boolean, id: MapId) => {
    if (drawn !== id) {
      const map = arena(id)
      drawChart(get('chart') as HTMLCanvasElement, map)
      get('lobby-map-title').textContent = map.name
      get('lobby-map-info').textContent = (map.width*2)+' × '+(map.depth*2)+' · Мосты '+map.bridges.length+' · Шахты '+map.mines.length*2
      get('lobby-tip').textContent = map.tip
      drawn = id
    }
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
