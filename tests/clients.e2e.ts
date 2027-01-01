import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import type { Duplex } from 'node:stream'
import { chromium, type Page } from 'playwright'
import { gameServer } from '../server/http.ts'
import { TEAMS, type ServerMessage } from '../shared/protocol.ts'

type World = Extract<ServerMessage, { type: 'snapshot' }>

function observe(page: Page, errors: string[]) {
  const frames = new Map<number, World['units']>()
  const moves: number[][] = []
  const sides: number[] = []
  const phases: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('websocket', ws => {
    ws.on('framesent', ({ payload }) => {
      const action = JSON.parse(String(payload))
      if (action.type === 'move') moves.push(action.ids)
    })
    ws.on('framereceived', ({ payload }) => {
      const message: ServerMessage = JSON.parse(String(payload))
      if (message.type === 'snapshot') frames.set(message.tick, message.units)
      if (message.type === 'welcome') sides.push(message.side)
      if (message.type === 'phase') phases.push(message.phase)
    })
  })
  return { frames, moves, sides, phases }
}

async function until(condition: () => boolean, reason: string) {
  for (let i = 0; i < 200; i++) {
    if (condition()) return
    await delay(100)
  }
  assert.fail(reason)
}

test('players in two Chromium processes can meet at the bridge and reconnect', { timeout: 180_000 }, async t => {
  const { server, shutdown } = gameServer()
  const peers: Duplex[] = []
  server.on('upgrade', (_, socket) => { peers.push(socket) })
  t.after(shutdown)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const url = 'http://127.0.0.1:' + address.port
  const launch = { executablePath: process.env.CHROMIUM_PATH }
  const desktop = await chromium.launch(launch)
  t.after(() => desktop.close())
  const tablet = await chromium.launch(launch)
  t.after(() => tablet.close())
  const a = await desktop.newPage({ viewport: { width: 1140, height: 688 } })
  const b = await tablet.newPage({ viewport: { width: 870, height: 544 }, hasTouch: true, isMobile: true })
  const errors: string[] = []
  const host = observe(a, errors)
  const guest = observe(b, errors)

  await a.goto(url)
  await a.locator('#create').click()
  await a.getByRole('button', {name:'Янтарный брод'}).click()
  await a.locator('#atlas-ok').click()
  await a.locator('#lobby').waitFor()
  const invite = new URL(await a.locator('#link').inputValue())
  assert.equal(invite.hash.slice(1), await a.locator('#room').textContent())
  // CI may have a LAN address even when the test HTTP server is loopback-only.
  await b.goto(url + '/' + invite.hash)
  await b.locator('#lobby').waitFor()
  assert.equal(await a.locator('#launch').isEnabled(), false)
  assert.equal(await a.locator('#match').isVisible(), false)
  assert.equal(await b.locator('#match').isVisible(), false)
  await b.locator('#ready').click()
  await a.locator('#launch').click()
  for (const [side, page] of [a, b].entries()) {
    await page.locator('#match[data-phase="playing"]').waitFor()
    assert.ok((await page.locator('#side').innerText()).includes(TEAMS[side]))
  }
  await a.keyboard.press('Escape')
  assert.equal(await a.locator('#count').innerText(), '0 / 6')
  await a.mouse.move(512, 237)
  await a.mouse.down()
  await a.mouse.move(671, 455, { steps: 3 })
  await a.mouse.up()
  assert.equal(await a.locator('#count').innerText(), '6 / 6')
  await b.tap('#cards button:nth-child(2)')
  assert.equal(await b.locator('#count').innerText(), '1 / 6')
  await b.tap('#all')
  await Promise.all([a.mouse.click(874, 429, { button: 'right' }), b.touchscreen.tap(280, 181)])
  await until(() => host.moves.length > 0 && guest.moves.length > 0, 'both clients must send orders')
  assert.deepEqual(host.moves[0].sort((a, b) => a - b), [0, 1, 2, 3, 4, 5])
  assert.deepEqual(guest.moves[0].sort((a, b) => a - b), [6, 7, 8, 9, 10, 11])
  await until(() => {
    for (const [tick, units] of host.frames) {
      if (units.filter(u => u.side !== 2 && u.role !== 'worker').every(u => Math.abs(u.x) < 6) && guest.frames.has(tick)) {
        assert.deepEqual(guest.frames.get(tick), units)
        return true
      }
    }
    return false
  }, 'both armies must approach the bridge on both screens')
  peers[1].destroy()
  await until(() => host.phases.includes('paused') && host.phases.at(-1) === 'playing'
    && guest.sides.length === 2 && guest.phases.at(-1) === 'playing', 'match must resume')
  assert.deepEqual(guest.sides, [1, 1])
  await a.locator('#exit').click()
  await a.locator('#leave').click()
  await b.locator('#menu').waitFor()
  assert.deepEqual(errors, [])
})
