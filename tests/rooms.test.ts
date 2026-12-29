import test from 'node:test'
import assert from 'node:assert/strict'
import { once, on } from 'node:events'
import { WebSocket } from 'ws'
import { gameServer } from '../server/http.ts'
import { ROOM_FORMAT, type ServerMessage } from '../shared/protocol.ts'

async function connect(port: number, ip: string, request: object) {
  const socket = new WebSocket('ws://127.0.0.1:' + port + '/ws', { localAddress: ip })
  const messages = on(socket, 'message', { signal: AbortSignal.timeout(5000), close: ['close'] })
  await once(socket, 'open')
  const send = (data: object) => socket.send(JSON.stringify(data))
  send(request)
  async function read<T extends ServerMessage['type']>(type: T) {
    while (true) {
      const { value, done } = await messages.next()
      assert.ok(!done, 'socket closed before ' + type)
      const data = JSON.parse(value[0].toString())
      if (data.type === type) return data as Extract<ServerMessage, { type: T }>
    }
  }
  return { socket, send, read }
}

test('private room, ownership, simultaneous commands, disconnect and resume', async t => {
  const { server, shutdown } = gameServer()
  t.after(shutdown)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const addr = server.address()
  assert.ok(addr && typeof addr === 'object')
  const a = await connect(addr.port, '127.0.0.2', { type: 'create' })
  const host = await a.read('welcome')
  assert.match(host.room, ROOM_FORMAT)
  assert.equal(host.side, 0)
  assert.equal((await a.read('phase')).phase, 'waiting')
  await a.read('snapshot')
  const invite = { type: 'join', room: host.room }
  const b = await connect(addr.port, '127.0.0.3', invite)
  const guest = await b.read('welcome')
  assert.equal(guest.side, 1)
  assert.notEqual(host.token, guest.token)
  assert.deepEqual(host.roster, guest.roster)
  assert.equal((await a.read('phase')).phase, 'playing')
  assert.equal((await b.read('phase')).phase, 'playing')
  const c = await connect(addr.port, '127.0.0.4', invite)
  assert.match((await c.read('closed')).message, /два игрока/)
  const action = { type: 'move', target: { x: 0, z: 0 }, queue: false }
  a.send({ ...action, ids: [0, 6] })
  assert.match((await a.read('error')).message, /своим/)
  b.send({ type: 'stop', ids: [0] })
  assert.match((await b.read('error')).message, /своим/)
  a.send({ ...action, ids: [1], target: { x: 300, z: null } })
  assert.match((await a.read('error')).message, /приказ/)
  a.send({ ...action, ids: [1] })
  b.send({ ...action, ids: [7] })
  await Promise.all([a.read('accepted'), b.read('accepted')])
  let left = await a.read('snapshot')
  let right = await b.read('snapshot')
  while (left.tick !== right.tick) {
    if (left.tick < right.tick) left = await a.read('snapshot')
    else right = await b.read('snapshot')
  }
  assert.deepEqual(left, right)
  assert.ok(left.units[1].x > -9 && left.units[7].x < 9)
  assert.equal(left.units[0].x, -9)
  b.socket.terminate()
  assert.equal((await a.read('phase')).phase, 'paused')
  const frozen = await a.read('snapshot')
  a.send({ type: 'stop', ids: [1] })
  assert.match((await a.read('error')).message, /Ждём/)
  const intruder = await connect(addr.port, '127.0.0.4', invite)
  await intruder.read('closed')
  const resumed = await connect(addr.port, '127.0.0.3', { ...invite, token: guest.token })
  assert.equal((await resumed.read('welcome')).side, 1)
  assert.equal((await a.read('phase')).phase, 'playing')
  assert.deepEqual(await resumed.read('snapshot'), frozen)
  resumed.send({ type: 'leave' })
  assert.match((await a.read('closed')).message, /вышел/)
})

test('a disconnected player loses the slot when the grace period expires', async t => {
  const { server, shutdown } = gameServer(undefined, 150)
  t.after(shutdown)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const addr = server.address()
  assert.ok(addr && typeof addr === 'object')
  const a = await connect(addr.port, '127.0.0.2', { type: 'create' })
  const { room } = await a.read('welcome')
  const b = await connect(addr.port, '127.0.0.3', { type: 'join', room })
  await b.read('welcome')
  b.socket.terminate()
  assert.match((await a.read('closed')).message, /истекло/)
})
