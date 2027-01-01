import type { MapId } from '../shared/arenas.ts'
import { Simulation } from '../server/simulation.ts'
import { STEP_MS, type Action, type Phase, type LobbyCommand } from '../shared/protocol.ts'
import type { OnlineReply } from '../shared/online.ts'
import { session, type ConnectionEvents } from './connection.ts'

function randomKey() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join('')
}

async function post(data: object, keepalive = false) {
  const response = await fetch('/api/room', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
    cache: 'no-store', signal: AbortSignal.timeout(6500), keepalive
  })
  if (!response.ok) throw Error('Room service unavailable')
  return await response.json() as OnlineReply
}

type Order = (Action | LobbyCommand) & { seq: number }

export class OnlineConnection {
  private mapId: MapId = 'ford'
  private events: ConnectionEvents
  private active?: { key: string; instance: string; room: string }
  private timer?: number
  private renderTimer?: number
  private sending = false
  private pending: Order[] = []
  private seq = 0
  private revision = 0
  private phase?: Phase
  private world?: Simulation
  private clock = 0
  private tick = 0
  private deadline = 0
  private resume = false
  private final = false

  constructor(events: ConnectionEvents) {
    this.events = events
  }

  start(room = '', mapId: MapId = 'ford') {
    this.mapId = mapId
    const saved = room ? session(room) : undefined
    this.final = false
    this.resume = !!saved
    this.active = { key: saved || randomKey(), instance: randomKey(), room }
    this.seq = this.revision = 0
    this.deadline = Date.now() + (saved ? 90_000 : 16_000)
    this.renderTimer = window.setInterval(() => this.render(), 100)
    void this.exchange()
  }

  send(action: Action | LobbyCommand) {
    const lobby = action.type === 'launch' || action.type === 'ready'
    if (!this.active || this.phase !== (lobby ? 'waiting' : 'playing')) return
    if (this.pending.length >= 16) {
      this.events.message({ type: 'error', message: 'Дождитесь доставки предыдущих приказов.' })
      return
    }
    this.pending.push({ ...action, seq: ++this.seq })
    if (!this.sending) {
      clearTimeout(this.timer)
      void this.exchange()
    }
  }

  // Positions are extrapolated only briefly, from the same fixed-step simulation as
  // the server. A new checkpoint replaces the prediction after every accepted order.
  private render() {
    if (!this.world || this.phase !== 'playing') return
    const elapsed = Math.min(1000, performance.now() - this.clock)
    this.world.advanceTo(this.tick + Math.floor(elapsed / STEP_MS))
    if (this.world.battle.winner === undefined) this.events.message(this.world.snapshot())
  }

  private async exchange() {
    const auth = this.active
    if (!auth || this.sending || this.final) return
    this.sending = true
    const order = this.pending[0]
    const cmd = this.world ? order || { type: 'sync' } : auth.room ? { type: 'join', resume: this.resume } : { type:'create', mapId:this.mapId }
    const sent = performance.now()
    let reply: OnlineReply
    try {
      reply = await post({ ...auth, ...cmd, revision: this.revision })
    } catch {
      if (this.active !== auth) return
      this.sending = false
      if (!this.deadline) this.deadline = Date.now() + 90_000
      if (Date.now() >= this.deadline) return this.end('Связь с сервером потеряна.')
      this.phase = undefined
      this.events.reconnect()
      this.timer = window.setTimeout(() => void this.exchange(), 1100)
      return
    }
    if (this.active !== auth) return
    if ('closed' in reply) return this.end(reply.closed)
    this.deadline = 0
    if (order) this.pending.shift()
    const first = !this.world
    if (reply.checkpoint) {
      this.world = Simulation.restore(reply.checkpoint)
      this.revision = reply.revision
    }
    if (!this.world) return this.end('Не удалось загрузить карту.')
    this.clock = performance.now() - Math.min(180, (performance.now() - sent) / 2)
    this.tick = reply.tick
    const confirmed = reply.checkpoint?.battle?.winner !== undefined
    this.world.advanceTo(reply.tick)
    if (first) {
      auth.room = reply.room
      session(auth.room, auth.key)
      history.replaceState(null, '', '#' + auth.room)
      const roster = this.world.units.map(({ id, side, role, x, z }) => ({ id, side, role, x, z }))
      this.events.message({ type: 'welcome', mapId: this.world.map.id, room: auth.room, token: auth.key, side: reply.side, roster })
      if (this.active !== auth) return
    }
    if (this.phase !== reply.phase || reply.lobby) {
      this.phase = reply.phase
      this.events.message({ type: 'phase', phase: reply.phase, seconds: reply.seconds, lobby: reply.lobby })
      if (!reply.lobby && !confirmed && this.world.battle.winner === undefined) this.events.message(this.world.snapshot())
    }
    if (confirmed) {
      this.final = true
      clearInterval(this.renderTimer)
      this.events.message(this.world.snapshot())
      return
    }
    if (reply.accepted) this.events.message({ type: 'accepted', target: reply.accepted })
    if (reply.error) this.events.message({ type: 'error', message: reply.error })
    this.sending = false
    const cadence = this.phase === 'playing' ? 320 : 680
    const delay = this.pending.length ? 0 : Math.max(75, cadence - (performance.now() - sent))
    this.timer = window.setTimeout(() => void this.exchange(), delay)
  }

  end(message = '') {
    clearTimeout(this.timer)
    clearInterval(this.renderTimer)
    const auth = this.active
    if (auth?.room && this.world) {
      if (!message && !this.final) void post({ ...auth, type: 'leave' }, true).catch(() => {})
      session(auth.room, '')
    }
    this.active = this.world = this.phase = undefined
    this.pending = []
    this.sending = false
    history.replaceState(null, '', location.pathname)
    this.events.end(message)
  }
}
