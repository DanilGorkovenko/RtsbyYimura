import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { exchange } from '../server/online/match.ts'
import { localDatabase } from '../server/online/local.ts'
import { api } from '../server/online/api.ts'
import { Simulation } from '../server/simulation.ts'
import { ROOM_FORMAT } from '../shared/protocol.ts'
import type { OnlineReply } from '../shared/online.ts'

const blue = { key: 'a'.repeat(32), instance: 'b'.repeat(32) }
const red = { key: 'c'.repeat(32), instance: 'd'.repeat(32) }
const third = { key: 'e'.repeat(32), instance: 'f'.repeat(32) }
const move = { type: 'move', queue: false, target: { x: 0, z: 0 }, seq: 1 }
const sync = { type: 'sync' }

function ok(response: OnlineReply) {
  if ('closed' in response) assert.fail(response.closed)
  return response
}

async function setup(t: TestContext) {
  const { database, close } = localDatabase()
  t.after(close)
  let now = 10_000
  const clock = () => now
  const start = ok(await exchange(database, { type: 'create', ...blue }, clock))
  assert.match(start.room, ROOM_FORMAT)
  assert.equal(start.side, 0)
  assert.equal(start.phase, 'waiting')
  assert.ok(!JSON.stringify(start).includes(blue.key))
  const send = (user: typeof blue, data: object) =>
    exchange(database, { ...user, ...data, room: start.room }, clock)
  return { database, send, advance: (ms: number) => { now += ms } }
}

async function launch(send: Awaited<ReturnType<typeof setup>>['send']) {
  ok(await send(red, { type: 'join' }))
  ok(await send(red, { type: 'ready', ready: true }))
  assert.equal(ok(await send(blue, { type: 'launch' })).phase, 'playing')
}

test('lobby freezes the clock, checks both roles and lets another guest take a vacated seat', async t => {
  const { send, advance } = await setup(t)
  const joined = ok(await send(red, { type: 'join' }))
  assert.deepEqual(joined.lobby, { players: 2, ready: false })
  advance(8000)
  assert.equal(ok(await send(blue, sync)).tick, 0)
  assert.ok(ok(await send(blue, { type: 'launch' })).error)
  assert.ok(ok(await send(blue, { type: 'ready', ready: true })).error)
  assert.ok(ok(await send(red, { ...move, ids: [7] })).error)
  ok(await send(red, { type: 'ready', ready: true }))
  assert.ok(ok(await send(red, { type: 'launch' })).error)
  ok(await send(red, { type: 'ready', ready: false }))
  assert.ok(ok(await send(blue, { type: 'launch' })).error)
  await send(red, { type: 'leave' })
  assert.deepEqual(ok(await send(blue, sync)).lobby, { players: 1, ready: false })
  ok(await send(third, { type: 'join' }))
  ok(await send(third, { type: 'ready', ready: true }))
  const start = ok(await send(blue, { type: 'launch' }))
  assert.equal(start.tick, 0)
  assert.equal(start.phase, 'playing')
  assert.equal(start.lobby, undefined)
  advance(500)
  assert.equal(ok(await send(third, sync)).tick, 10)
})

test('only one of two simultaneous guests gets the last seat', async t => {
  const { send } = await setup(t)
  const results = await Promise.all([red, third].map(user => send(user, { type: 'join' })))
  assert.equal(results.filter(r => 'side' in r && r.side === 1).length, 1)
  assert.equal(results.filter(r => 'closed' in r && /два игрока/.test(r.closed)).length, 1)
  const host = ok(await send(blue, sync))
  assert.equal(host.phase, 'waiting')
  assert.equal(host.lobby?.players, 2)
  assert.ok(!JSON.stringify(host).includes(red.key))
  assert.equal(ok(await send(blue, { ...sync, revision: host.revision })).checkpoint, undefined)
})

test('two writers retain both moves, forbid foreign units and reject forged coordinates', async t => {
  const { send, advance } = await setup(t)
  assert.ok(ok(await send(blue, { ...move, ids: [0] })).error)
  await launch(send)
  assert.match(ok(await send(red, { ...move, ids: [0, 7] })).error!, /своим/)
  assert.ok(ok(await send(blue, { ...move, ids: [0], target: { x: 34, z: 1 } })).error)
  const orders = await Promise.all([send(blue, { ...move, ids: [1] }), send(red, { ...move, ids: [7] })])
  for (const order of orders) assert.deepEqual(ok(order).accepted, { x: 0, z: 0 })
  advance(1350)
  const states = await Promise.all([blue, red].map(async who => {
    const r = ok(await send(who, sync))
    const world = Simulation.restore(JSON.parse(JSON.stringify(r.checkpoint)))
    world.advanceTo(r.tick)
    return world.snapshot()
  }))
  assert.deepEqual(states[0], states[1])
  assert.equal(states[0].tick, 27)
  assert.ok(states[0].units[1].x > -8 && states[0].units[7].x < 8)
  assert.equal(states[0].units[0].x, -9)
  const queued = { ...move, ids: [1], queue: true, seq: 2, target: { x: 5, z: 0 } }
  const first = ok(await send(blue, queued))
  const retry = ok(await send(blue, queued))
  assert.equal(first.revision, retry.revision)
  assert.equal(retry.checkpoint!.units[1].orders.length, 1)
})

test('pause freezes simulation, same seat resumes, old tab and third player are refused', async t => {
  const { send, advance } = await setup(t)
  await launch(send)
  await send(blue, { ...move, ids: [1] })
  advance(9750)
  await send(blue, sync)
  advance(3300)
  const paused = ok(await send(blue, sync))
  assert.equal(paused.phase, 'paused')
  assert.equal(paused.tick, 240)
  assert.equal(paused.seconds, 89)
  assert.ok('closed' in await send(third, { type: 'join' }))
  assert.ok('closed' in await send(third, { type: 'leave' }))
  advance(5000)
  const fresh = { ...red, instance: '1'.repeat(32) }
  const back = ok(await send(fresh, { type: 'join', resume: true }))
  assert.equal(back.side, 1)
  assert.equal(back.phase, 'playing')
  assert.equal(back.tick, paused.tick)
  assert.deepEqual(back.checkpoint, paused.checkpoint)
  assert.ok('closed' in await send(red, sync))
  advance(500)
  assert.equal(ok(await send(blue, sync)).tick, 250)
  await send(fresh, { type: 'leave' })
  assert.deepEqual(await send(blue, sync), { closed: 'Игрок вышел из комнаты.' })
})

test('stale online rooms expire even if both devices went offline', async t => {
  const { send, advance } = await setup(t)
  await launch(send)
  advance(102_001)
  assert.ok('closed' in await send(blue, { type: 'join', resume: true }))
})

test('HTTPS entry point checks type, size and origin, serves no secrets', async t => {
  const { database } = await setup(t)
  const call = (body: string, origin = 'same-origin') => api(new Request('https://example.org/api/room', {
    method: 'POST', body, headers: { 'content-type': 'application/json', 'sec-fetch-site': origin }
  }), database)
  assert.equal((await call('{"type":"create"}', 'cross-site')).status, 403)
  assert.equal((await call('')).status, 400)
  assert.equal((await call('x'.repeat(2049))).status, 413)
  const result = await call(JSON.stringify({ type: 'create', ...red }))
  assert.equal(result.status, 200)
  assert.equal(result.headers.get('cache-control'), 'no-store')
  const json = await result.text()
  assert.ok(!json.includes(red.key) && !json.includes(red.instance))
  assert.equal(JSON.parse(json).phase, 'waiting')
})

test('two players build and gather independently, with one charge across retries and reconnect', async t => {
  const { send, advance } = await setup(t)
  await launch(send)
  const build = { type: 'build', kind: 'house', ids: [12, 13, 14], target: { x: -12, z: -7 }, seq: 1 }
  const gather = { type: 'gather', resource: 'gold', ids: [15, 16, 17], seq: 1 }
  const accepted = await Promise.all([send(blue, build), send(red, gather)])
  for (const response of accepted) assert.equal(ok(response).error, undefined)
  assert.ok(ok(await send(red, { type: 'cancel', building: 2, seq: 2 })).error)
  const retry = ok(await send(blue, build))
  assert.equal(retry.checkpoint!.economy.stocks[0].gold, 260)
  assert.equal(retry.checkpoint!.economy.buildings.length, 3)
  advance(8200)
  const reconnect = { ...red, instance: '2'.repeat(32) }
  const back = ok(await send(reconnect, { type: 'join', resume: true }))
  const host = ok(await send(blue, sync))
  assert.equal(back.side, 1)
  assert.equal(back.phase, 'playing')
  assert.deepEqual(JSON.parse(JSON.stringify(back.checkpoint)), JSON.parse(JSON.stringify(host.checkpoint)))
  const economy = host.checkpoint!.economy
  assert.deepEqual(economy.stocks[0], { gold: 260, wood: 145 })
  assert.ok(economy.stocks[1].gold > 320)
  assert.equal(economy.buildings[2].hp, 350)
})

test('online siege survives reconnect in battle and both players receive the same immutable final score', async t => {
  const { send, advance } = await setup(t)
  await launch(send)
  const order = async (data: object) => {
    const r = ok(await send(blue, data))
    assert.equal(r.error, undefined)
    return r
  }
  let opponent = red
  async function step(ms: number) {
    advance(ms)
    const host = await order(sync)
    const guest = ok(await send(opponent, sync))
    assert.equal(host.tick, guest.tick)
    return guest.checkpoint!
  }
  await order({ type: 'build', kind: 'barracks', ids: [12, 13, 14], target: { x: -12, z: -7 }, seq: 1 })
  await step(5000)
  await step(5000)
  for (let seq = 2; seq <= 4; seq++) {
    const hire = { type: 'train', role: 'archer', building: 2, seq }
    await order(hire)
    assert.equal((await order(hire)).checkpoint!.economy.buildings[2].queue, seq - 1)
  }
  for (const ms of [8000, 8000, 5000, 5000]) await step(ms)
  const reinforcements = (await order(sync)).checkpoint!.units.filter(u => u.side === 0 && u.role !== 'worker').map(u => u.id)
  assert.equal(reinforcements.length, 9)
  await order({ type: 'assault', ids: reinforcements, target: { x: 18, z: 0 }, seq: 5 })
  const fight = await step(4000)
  assert.ok(fight.battle.shots.length)
  opponent = { ...red, instance: '3'.repeat(32) }
  const back = ok(await send(opponent, { type: 'join', resume: true }))
  assert.equal(back.side, 1)
  assert.deepEqual(back.checkpoint!.battle, fight.battle)
  assert.ok('closed' in await send(red, sync))
  let last = fight
  for (let i = 0; i < 16 && last.battle.winner === undefined; i++) last = await step(5000)
  assert.equal(last.battle.winner, 0)
  assert.equal(last.economy.buildings[1].hp, 0)
  const end = await order(sync)
  assert.deepEqual(end.checkpoint!.battle, last.battle)
  advance(6000)
  assert.equal(ok(await send(opponent, sync)).tick, end.tick)
  assert.equal((await order({ type: 'train', building: 0, seq: 6 })).tick, end.tick)
})

test('guest can refresh before launch and a returning host keeps hero progression and camp loot', async t => {
  const { send, advance } = await setup(t)
  ok(await send(red, { type: 'join' }))
  ok(await send(red, { type: 'ready', ready: true }))
  const guest = { ...red, instance: '2'.repeat(32) }
  advance(5200)
  const waiting = ok(await send(guest, { type: 'join', resume: true }))
  assert.deepEqual(waiting.lobby, { players: 2, ready: true })
  assert.equal(waiting.tick, 0)
  assert.equal(ok(await send(blue, { type: 'launch' })).phase, 'playing')
  const hire = ok(await send(blue, { type: 'hireHero', role: 'tempest', seq: 1 }))
  const hero = hire.checkpoint!.units.at(-1)!.id
  assert.equal(hire.checkpoint!.units[hero].role, 'tempest')
  assert.ok(ok(await send(guest, { type: 'learn', hero, slot: 1, seq: 1 })).error)
  assert.ok(!ok(await send(blue, { type: 'learn', hero, slot: 0, seq: 2 })).error)
  const march = { type: 'assault', ids: [0,1,2,3,4,5,hero], target: { x: -16, z: -14.5 }, seq: 3 }
  assert.ok(!ok(await send(blue, march)).error)
  advance(7000)
  const opponent = ok(await send(guest, sync))
  const back = ok(await send({ ...blue, instance: '3'.repeat(32) }, { type: 'join', resume: true }))
  assert.deepEqual(JSON.parse(JSON.stringify(back.checkpoint)), JSON.parse(JSON.stringify(opponent.checkpoint)))
  const h = back.checkpoint!.units[hero].hero!
  assert.equal(h.level, 2)
  assert.deepEqual(h.ranks, [1,0,0,0])
  assert.equal(h.bag.length, 1)
  assert.deepEqual(back.checkpoint!.battle.monsters, [2,0])
})

test('host selects a persistent map per room, guest and replay packets cannot replace it', async t => {
  const {database,close}=localDatabase()
  t.after(close)
  const clock=()=>10000
  assert.ok('closed' in await exchange(database,{...blue,type:'create',mapId:'__proto__'},clock))
  for(const mapId of ['lake','winds','pines','ash','ford']) {
    const start=ok(await exchange(database,{...blue,type:'create',mapId},clock))
    const {room}=start
    const join={...red,type:'join',room,mapId:'ford'}
    assert.equal(ok(await exchange(database,join,clock)).checkpoint?.economy.mapId,mapId)
    ok(await exchange(database,{...red,type:'ready',ready:true,room},clock))
    const game=ok(await exchange(database,{...blue,type:'launch',room,mapId:'winds'},clock))
    assert.equal(game.checkpoint?.economy.mapId,mapId)
    const back=ok(await exchange(database,{...join,resume:true,instance:'5'.repeat(32)},()=>11500))
    assert.equal(back.phase,'playing')
    assert.equal(back.checkpoint?.economy.mapId,mapId)
    assert.deepEqual(back.checkpoint?.economy.buildings,start.checkpoint?.economy.buildings)
  }
})
