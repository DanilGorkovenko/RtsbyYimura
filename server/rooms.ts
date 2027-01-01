import { validMap, type MapId } from '../shared/arenas.ts'
import { randomBytes, randomInt } from 'node:crypto'
import { WebSocket, WebSocketServer } from 'ws'
import {
  ROOM_FORMAT, STEP_MS,
  type ServerMessage, type Side, type Phase
} from '../shared/protocol.ts'
import { validateAction } from './validate.ts'
import { Simulation } from './simulation.ts'

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const MAX_ROOMS = 100
const MAX_IDLE_MS = 30 * 60_000

type Seat = { token: string; socket?: WebSocket; until?: number }
type Room = {
  code: string
  ready?: boolean
  seats: Seat[]
  simulation: Simulation
  activity: number
  phase: Phase
}

function send(socket: WebSocket, message: ServerMessage) {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message))
}

function broadcast(room: Room, message: ServerMessage) {
  const payload = JSON.stringify(message)
  for (const { socket } of room.seats) {
    if (socket?.readyState !== WebSocket.OPEN) continue
    if (socket.bufferedAmount > 256_000) socket.terminate()
    else socket.send(payload)
  }
}

export function createLobby(graceMs = 90_000) {
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 2048, perMessageDeflate: false })
  const rooms = new Map<string, Room>()
  const pendingPong = new WeakSet<WebSocket>()

  function openRoom(mapId: MapId = 'ford') {
    let code: string
    do {
      code = Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')
    } while (rooms.has(code))
    const room: Room = {
      code, ready: false, seats: [], simulation: new Simulation(true,mapId), activity: Date.now(), phase: 'waiting'
    }
    rooms.set(code, room)
    return room
  }

  function update(room: Room) {
    const deadlines = room.seats.map(seat => seat.until ?? Infinity)
    const until = Math.min(...deadlines)
    room.phase = Number.isFinite(until) ? 'paused' : room.seats.length === 2 && room.ready === undefined ? 'playing' : 'waiting'
    const seconds = room.phase === 'paused' ? Math.ceil((until - Date.now()) / 1000) : 0
    const lobby = room.ready === undefined ? undefined : { players: room.seats.length, ready: room.ready }
    broadcast(room, { type: 'phase', phase: room.phase, seconds, lobby })
    broadcast(room, room.simulation.snapshot())
  }

  function closeRoom(room: Room, message: string) {
    rooms.delete(room.code)
    broadcast(room, { type: 'closed', message })
    for (const seat of room.seats) seat.socket?.close()
  }

  sockets.on('connection', socket => {
    let room: Room | undefined
    let seat: Seat | undefined
    let side: Side
    let remaining = 18
    let resetAt = Date.now() + 1000
    const timeout = setTimeout(() => socket.terminate(), 8000)
    function refuse(message: string) {
      send(socket, { type: 'closed', message })
      socket.close()
    }

    socket.on('error', () => socket.terminate())
    socket.on('pong', () => pendingPong.delete(socket))
    socket.on('close', () => {
      clearTimeout(timeout)
      if (!room || !seat || seat.socket !== socket || !rooms.has(room.code)) return
      seat.socket = undefined
      seat.until = Date.now() + graceMs
      update(room)
    })

    socket.on('message', (raw, binary) => {
      if (socket.readyState !== WebSocket.OPEN) return
      if (Date.now() >= resetAt) {
        resetAt = Date.now() + 1000
        remaining = 18
      }
      if (--remaining < 0 || binary) return
      let data: Record<string, unknown>
      try {
        data = JSON.parse(raw.toString())
      } catch {
        return send(socket, { type: 'error', message: 'Некорректный пакет' })
      }
      if (!data || typeof data !== 'object') return
      if (!room) {
        if (data.type === 'create') {
          if (rooms.size >= MAX_ROOMS) return refuse('Все комнаты заняты. Попробуйте позже.')
          if (data.mapId !== undefined && !validMap(data.mapId)) return refuse('Неизвестная карта')
          room = openRoom(data.mapId)
        } else if (data.type === 'join' && typeof data.room === 'string' && ROOM_FORMAT.test(data.room)) {
          room = rooms.get(data.room)
          if (!room) return refuse('Комната закрыта или код неверен.')
        } else {
          return refuse('Проверьте ссылку на комнату.')
        }
        if (data.token !== undefined) {
          seat = room.seats.find(s => s.token === data.token)
          if (!seat || (seat.until && seat.until <= Date.now())) return refuse('Срок возврата истёк.')
          if (seat.socket) {
            send(seat.socket, { type: 'closed', message: 'Отряд открыт в другой вкладке.' })
            seat.socket.close()
          }
        } else {
          if (room.seats.length === 2) return refuse('В комнате уже два игрока.')
          seat = { token: randomBytes(24).toString('base64url') }
          room.seats.push(seat)
        }
        clearTimeout(timeout)
        seat.socket = socket
        seat.until = undefined
        side = room.seats.indexOf(seat) as Side
        room.activity = Date.now()
        const roster = room.simulation.units.map(({ id, side, role, x, z }) => ({ id, side, role, x, z }))
        send(socket, { type: 'welcome', mapId: room.simulation.map.id, room: room.code, token: seat.token, side, roster })
        update(room)
        return
      }
      if (!seat || seat.socket !== socket || !rooms.has(room.code)) return
      if (data.type === 'leave' && side === 1 && room.ready !== undefined) {
        room.seats.pop()
        room.ready = false
        seat = undefined
        socket.close()
        return update(room)
      }
      if (data.type === 'leave') return closeRoom(room, 'Игрок вышел из комнаты.')
      if (data.type === 'ready' || data.type === 'launch') {
        if (room.phase !== 'waiting' || room.seats.length !== 2 || room.ready === undefined)
          return send(socket, { type: 'error', message: 'Нужны два игрока в лобби' })
        if (data.type === 'ready') {
          if (side !== 1 || typeof data.ready !== 'boolean') return send(socket, { type: 'error', message: 'Готовность отмечает гость' })
          room.ready = data.ready
        } else {
          if (side !== 0 || !room.ready) return send(socket, { type: 'error', message: 'Создатель начинает матч после готовности гостя' })
          delete room.ready
        }
        room.activity = Date.now()
        return update(room)
      }
      if (room.phase !== 'playing') return send(socket, { type: 'error', message: 'Ждём второго игрока' })
      const action = validateAction(data,room.simulation.map.id)
      if (!action) return send(socket, { type: 'error', message: 'Некорректный приказ' })
      try {
        const target = room.simulation.command(side, action)
        room.activity = Date.now()
        if (target) send(socket, { type: 'accepted', target })
      } catch (error) {
        send(socket, { type: 'error', message: (error as Error).message })
      }
    })
  })

  const ping = setInterval(() => {
    for (const socket of sockets.clients) {
      if (pendingPong.has(socket)) socket.terminate()
      else {
        pendingPong.add(socket)
        socket.ping()
      }
    }
  }, 10_000)

  const timer = setInterval(() => {
    const now = Date.now()
    for (const room of rooms.values()) {
      if (room.seats.some(seat => seat.until && seat.until <= now)) {
        closeRoom(room, 'Время на переподключение истекло.')
      } else if (now - room.activity > MAX_IDLE_MS) {
        closeRoom(room, 'Комната закрыта после 30 минут без приказов.')
      } else if (room.phase === 'playing') {
        const world = room.simulation
        if (world.battle.winner !== undefined) continue
        world.step()
        if (world.tick % 2 === 0 || world.battle.winner !== undefined) broadcast(room, world.snapshot())
      }
    }
  }, STEP_MS)

  return {
    sockets,
    shutdown() {
      clearInterval(ping)
      clearInterval(timer)
      for (const socket of sockets.clients) socket.terminate()
      sockets.close()
      rooms.clear()
    }
  }
}
