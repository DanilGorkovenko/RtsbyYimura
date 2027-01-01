import { validMap } from '../../shared/arenas.ts'
import { ROOM_FORMAT, STEP_MS, type Phase, type Point, type Side } from '../../shared/protocol.ts'
import type { OnlineReply } from '../../shared/online.ts'
import { Simulation, type Checkpoint } from '../simulation.ts'
import { validateAction } from '../validate.ts'
import { storage, type Database } from './storage.ts'

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const HEARTBEAT = 3000
const MISSING = 12_000
const GRACE = 90_000
const IDLE = 30 * 60_000
const INVALID = 'Комната закрыта или код неверен.'
const LEFT = 'Игрок вышел из комнаты.'
const SECRET = /^[0-9a-f]{32}$/
type Seat = {
  key: string; instance: string; seen: number; seq: number; accepted?: Point
  windowStart: number; count: number
}
type Room = { ready?: boolean; seats: Seat[]; world: Checkpoint; at: number; activity: number; ended?: boolean }
type Packet = Record<string, unknown>

function deadline(room: Room) {
  return Math.min(...room.seats.map(s => s.seen)) + MISSING
}

function expires(room: Room) {
  return Math.min(deadline(room) + GRACE, room.activity + IDLE)
}

function phaseOf(room: Room, now: number): Phase {
  return now >= deadline(room) ? 'paused' : room.seats.length === 2 && room.ready === undefined ? 'playing' : 'waiting'
}

// A stored checkpoint plus server time defines the entire match between orders.
// Stop advancing at the first lost heartbeat, even when both browsers are offline.
function tickAt(room: Room, now: number) {
  if (room.world.battle?.winner !== undefined) return room.world.tick
  const until = Math.min(now, deadline(room))
  const elapsed = room.seats.length === 2 && room.ready === undefined ? Math.max(0, until - room.at) : 0
  return room.world.tick + Math.floor(elapsed / STEP_MS)
}

function reply(code: string, room: Room, side: Side, now: number, revision: number, data: Packet): OnlineReply {
  const phase = phaseOf(room, now)
  return {
    lobby: room.ready === undefined ? undefined : { players: room.seats.length, ready: room.ready },
    room: code, side, phase, revision, tick: tickAt(room, now),
    seconds: phase === 'paused' ? Math.ceil((expires(room) - now) / 1000) : 0,
    checkpoint: data.revision === revision && data.type === 'sync' ? undefined : room.world
  }
}

export async function exchange(db: Database, data: Packet, clock = Date.now): Promise<OnlineReply> {
  const { key, instance, type } = data
  if (typeof key !== 'string' || !SECRET.test(key) || typeof instance !== 'string' || !SECRET.test(instance)) {
    return { closed: 'Недействительный ключ игрока.' }
  }
  const seat = (seen: number): Seat => ({ key, instance, seen, seq: 0, windowStart: seen, count: 0 })
  const store = storage(db)
  if (type === 'create') {
    if (data.mapId !== undefined && !validMap(data.mapId)) return {closed: 'Неизвестная карта'}
    const code = Array.from(crypto.getRandomValues(new Uint8Array(8)), b => ALPHABET[b % ALPHABET.length]).join('')
    const now = clock()
    const room: Room = { ready: false, seats: [seat(now)], at: now, world: new Simulation(true,data.mapId), activity: now }
    if (!await store.create(code, JSON.stringify(room), expires(room), now)) {
      return { closed: 'Все комнаты заняты. Попробуйте позже.' }
    }
    return reply(code, room, 0, now, 1, data)
  }
  const code = data.room
  if (typeof code !== 'string' || !ROOM_FORMAT.test(code)) return { closed: INVALID }

  // A race between two players must never lose an order or grant the same seat twice.
  for (let attempt = 0; attempt < 6; attempt++) {
    const row = await store.read(code)
    if (!row) return { closed: INVALID }
    const room: Room = JSON.parse(row.payload)
    if (room.ended) return { closed: LEFT }
    const now = Math.max(clock(), room.at)
    if (now >= room.activity + IDLE) return { closed: 'Комната закрыта после 30 минут без приказов.' }
    if (now >= expires(room)) return { closed: 'Время на переподключение истекло.' }
    // Bring an unstarted invitation from v0.3 into the lobby. Never reset a live match.
    if (room.ready === undefined && room.seats.length === 1 && !room.world.tick) {
      room.ready = false
      room.world = new Simulation(true)
    }
    const before = phaseOf(room, now)
    const tick = tickAt(room, now)
    const found = room.seats.findIndex(player => player.key === key)
    const side = (found < 0 ? room.seats.length : found) as Side
    if (found < 0) {
      if (type !== 'join' || data.resume) return { closed: 'Срок возврата истёк.' }
      if (room.seats.length === 2) return { closed: 'В комнате уже два игрока.' }
      room.seats.push(seat(now))
      room.activity = now
    }
    const player = room.seats[side]
    if (player.instance !== instance) {
      if (type !== 'join') return { closed: 'Отряд открыт в другой вкладке.' }
      Object.assign(player, { instance, seq: 0, accepted: undefined })
    }
    if (room.world.battle?.winner !== undefined) {
      return { ...reply(code, room, side, now, row.revision, data), checkpoint: room.world, phase: 'playing' }
    }
    if (type === 'leave' && room.ready !== undefined && side === 1) {
      room.seats.pop()
      room.ready = false
      if (await store.update(code, row.revision, JSON.stringify(room), expires(room))) return { closed: LEFT }
      continue
    }
    if (type === 'leave') {
      // Keep a short tombstone so the other device can distinguish a deliberate exit.
      if (await store.update(code, row.revision, '{"ended":true}', now + 15_000)) return { closed: LEFT }
      continue
    }
    const current = () => reply(code, room, side, now, row.revision, data)
    if (type === 'sync' && now - player.seen < HEARTBEAT) return current()
    const world = Simulation.restore(structuredClone(room.world))
    let accepted: Point | undefined
    if (type === 'ready' || type === 'launch') {
      if (before !== 'waiting' || room.ready === undefined || room.seats.length !== 2)
        return { ...current(), error: 'Нужны два игрока в лобби' }
      if (type === 'ready') {
        if (side !== 1 || typeof data.ready !== 'boolean') return { ...current(), error: 'Готовность отмечает гость' }
        room.ready = data.ready
      } else {
        if (side !== 0 || !room.ready) return { ...current(), error: 'Создатель начинает матч после готовности гостя' }
        delete room.ready
      }
      room.activity = now
    } else if (type !== 'sync' && type !== 'join') {
      if (before !== 'playing') return { ...current(), error: 'Ждём второго игрока' }
      const action = validateAction(data,world.map.id)
      const seq = data.seq
      if (!action || typeof seq !== 'number' || !Number.isSafeInteger(seq) || seq < 1) {
        return { ...current(), error: 'Некорректный приказ' }
      }
      if (seq <= player.seq) return { ...current(), accepted: seq === player.seq ? player.accepted : undefined }
      if (now - player.windowStart >= 1000) {
        player.windowStart = now
        player.count = 0
      }
      if (++player.count > 18) return { ...current(), error: 'Слишком много приказов' }
      world.advanceTo(tick)
      try {
        accepted = world.command(side, action)
      } catch (e) {
        // An unauthorized command cannot change stored state.
        return { ...current(), error: (e as Error).message }
      }
      player.seq = seq
      player.accepted = accepted
      room.activity = now
    } else world.advanceTo(tick)
    player.seen = now
    room.at = before === 'playing' ? room.at + (tick - room.world.tick) * STEP_MS : now
    room.world = world
    if (await store.update(code, row.revision, JSON.stringify(room), expires(room))) {
      return { ...reply(code, room, side, now, row.revision + 1, data), accepted }
    }
  }
  throw new Error('Concurrent writes to the room')
}
