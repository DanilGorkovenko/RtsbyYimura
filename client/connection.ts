import type { MapId } from '../shared/arenas.ts'
import { ROOM_FORMAT, type ClientMessage, type ServerMessage } from '../shared/protocol.ts'

export function roomCode(input: string) {
  let code = input.trim()
  if (code.includes('#')) code = code.slice(code.lastIndexOf('#') + 1)
  code = code.toUpperCase()
  return ROOM_FORMAT.test(code) ? code : ''
}

export function session(code: string, token?: string) {
  const key = 'dawn:' + code
  try {
    if (token === '') sessionStorage.removeItem(key)
    else if (token) sessionStorage.setItem(key, token)
    return sessionStorage.getItem(key) || undefined
  } catch {
    return undefined
  }
}

export type ConnectionEvents = {
  message: (data: ServerMessage) => void
  reconnect: () => void
  end: (message: string) => void
}

export class Connection {
  private socket?: WebSocket
  private code = ''
  private token?: string
  private retry?: number
  private deadline = 0
  private mapId: MapId = 'ford'
  private events: ConnectionEvents

  constructor(events: ConnectionEvents) {
    this.events = events
  }

  start(code = '', mapId: MapId = 'ford') {
    this.mapId = mapId
    this.code = code
    this.token = code ? session(code) : undefined
    this.deadline = Date.now() + 12_000
    this.open()
  }

  send(message: ClientMessage) {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message))
  }

  private open() {
    const ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws')
    this.socket = ws
    const timeout = window.setTimeout(() => ws.close(), 7500)
    ws.onopen = () => {
      if (this.socket !== ws) return
      this.send(this.code ? { type: 'join', room: this.code, token: this.token } : { type: 'create', mapId: this.mapId })
    }
    ws.onmessage = event => {
      if (this.socket !== ws) return
      const data: ServerMessage = JSON.parse(event.data)
      if (data.type === 'closed') return this.end(data.message)
      if (data.type === 'welcome') {
        clearTimeout(timeout)
        this.deadline = 0
        this.code = data.room
        this.token = data.token
        session(this.code, this.token)
        history.replaceState(null, '', '#' + this.code)
      }
      this.events.message(data)
    }
    ws.onclose = () => {
      clearTimeout(timeout)
      if (this.socket !== ws) return
      if (!this.deadline) this.deadline = Date.now() + 90_000
      if (Date.now() >= this.deadline) return this.end('Связь с сервером потеряна.')
      this.events.reconnect()
      this.retry = window.setTimeout(() => this.open(), 1300)
    }
  }

  end(message = '') {
    clearTimeout(this.retry)
    const socket = this.socket
    this.socket = undefined
    if (!message && socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'leave' }))
    socket?.close()
    if (this.code) session(this.code, '')
    history.replaceState(null, '', location.pathname)
    this.events.end(message)
  }
}
