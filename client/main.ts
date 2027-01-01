import {
  createIcons, createElement, Maximize, Minimize, CircleHelp, LogOut, Swords, Users, Link2,
  Keyboard, ArrowRight, Loader, Shield, Copy, Crosshair, Hand, Mouse, X, Logs, Coins, Wheat, Scale, Hammer, UserPlus, Pickaxe, Trees, Castle, Wrench, Target, Route, Flag, Crown
} from 'lucide'
import { trainDefender } from '../server/training.ts'
import { Simulation } from '../server/simulation.ts'
import { TEAMS, type Phase, type ServerMessage } from '../shared/protocol.ts'
import { lobbyPanel } from './lobby.ts'
import { arena, type MapId } from '../shared/arenas.ts'
import { atlas } from './atlas.ts'
import { Battlefield } from './scene/battlefield.ts'
import { controls } from './controls.ts'
import { OnlineConnection } from './online.ts'
import { Connection, roomCode } from './connection.ts'

createIcons({ icons: {
  Maximize, CircleHelp, LogOut, Swords, Users, Link2, Keyboard, ArrowRight, Loader,
  Shield, Copy, Crosshair, Hand, Mouse, X, Logs, Coins, Wheat, Scale, Hammer, UserPlus, Pickaxe, Trees, Castle, Wrench, Target, Route, Flag, Crown
} })
const el = (id: string) => document.getElementById(id)!
const dialog = (id: string) => el(id + '-dialog') as HTMLDialogElement
const link = el('link') as HTMLInputElement
const input = el('invite-input') as HTMLInputElement
const menu = el('menu')
const match = el('match')
const lobby = el('lobby')
let entry: Extract<ServerMessage, { type: 'welcome' }> | undefined
const pause = el('pause')
const status = el('network')
const copyText = el('copy').querySelector('span')!
let field: Battlefield | undefined
let controlsAbort: AbortController | undefined
let frame = 0
let timer: number | undefined
let toastTimer: number | undefined
let phase: Phase = 'waiting'
let lan: string | undefined
let fresh = false
let busy = false
let practice: Simulation | undefined
let practiceTimer: number | undefined

function toast(message: string, duration = 3400) {
  clearTimeout(toastTimer)
  el('toast').textContent = message
  el('toast').hidden = false
  toastTimer = window.setTimeout(() => el('toast').hidden = true, duration)
}

function loading(text: string) {
  busy = Boolean(text)
  el('loading').hidden = !busy
  el('loading').querySelector('span')!.textContent = text
  el('actions').hidden = busy
}

async function checkServer() {
  try {
    const result = await fetch('/health', { signal: AbortSignal.timeout(4500) })
    const health = await result.json()
    if (!health.ok) throw Error()
    lan = health.lan
    status.dataset.state = 'online'
    status.querySelector('output')!.textContent = health.online ? 'Сервер в сети · Онлайн 1×1' : 'Сервер в сети'
  } catch {
    status.dataset.state = 'offline'
    status.querySelector('output')!.textContent = 'Сервер недоступен'
  }
}

function showInvite(code: string) {
  const url = new URL(location.pathname, location.origin)
  if (lan) url.hostname = lan
  url.hash = code
  link.value = url.href
  el('room').textContent = code
  copyText.textContent = 'Скопировать ссылку'
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
  const note = el('lan-note')
  if (import.meta.env.VITE_ONLINE && !local && !import.meta.env.DEV) {
    note.hidden = false
    note.textContent = 'Отправьте ссылку другу. Оставьте вкладку открытой.'
    return
  }
  note.hidden = !lan && !local
  note.textContent = local ? 'Этот адрес доступен на одном устройстве. Для игры по Wi-Fi откройте игру по IP компьютера.' :
    'Для игры по этой ссылке подключите оба устройства к одной сети.'
}

function paused(text: string) {
  phase = 'paused'
  if (!el('outcome').hidden) return
  pause.hidden = false
  pause.querySelector('span')!.textContent = text
}

function enterMap(data: Extract<ServerMessage, { type: 'welcome' }>) {
  lobby.hidden = true
  menu.hidden = true
  match.hidden = false
  match.dataset.side = String(data.side)
  el('side').textContent = TEAMS[data.side] + ' · Вы'
  el('map-name').textContent = arena(data.mapId).name
  try {
    field = new Battlefield(el('world') as HTMLCanvasElement, data.roster, data.side, arena(data.mapId))
  } catch (e) {
    console.error(e)
    connection.end()
    toast('Не удалось открыть карту. Обновите страницу или попробуйте другой браузер.', 8000)
    return
  }
  controlsAbort = new AbortController()
  const tick = controls(field, data.side, action => {
    if (!el('outcome').hidden) return
    if (practice) {
      try {
        const target = practice.command(0, action)
        if (target) field?.mark(target)
        onMessage(practice.snapshot())
      } catch (error) { toast((error as Error).message) }
    } else if (phase === 'playing') connection.send(action)
    else toast(phase === 'waiting' ? 'Приказы станут доступны, когда войдёт соперник.' : 'Соединение прервано')
  }, controlsAbort.signal, toast)
  const animate = (now: number) => {
    if (el('outcome').hidden) tick(now)
    field!.draw(now, phase !== 'playing' || !el('outcome').hidden)
    frame = requestAnimationFrame(animate)
  }
  frame = requestAnimationFrame(animate)
}

function onMessage(data: ServerMessage) {
  switch (data.type) {
    case 'welcome':
      entry = data
      el('outcome').hidden = true
      fresh = true
      if (!field && data.room) showInvite(data.room)
      return
    case 'phase': {
      clearInterval(timer)
      const before = phase
      phase = data.phase
      pause.hidden = true
      if (data.lobby && entry) {
        menu.hidden = match.hidden = true
        lobby.hidden = false
        renderLobby(entry.side, data.lobby, phase === 'paused',entry.mapId)
        return
      }
      if (!field && entry) enterMap(entry)
      if (!field) return
      match.dataset.phase = phase
      el('enemy').textContent = practice ? 'Тренировка' : phase === 'playing' ? TEAMS[1 - Number(match.dataset.side)] :
        phase === 'paused' ? 'Нет связи' : 'Ожидание'
      if (phase === 'paused') {
        const end = Date.now() + data.seconds * 1000
        const countdown = () => paused('Ждём возвращения соперника · ' + Math.max(0, Math.ceil((end - Date.now()) / 1000)) + ' с')
        countdown()
        timer = window.setInterval(countdown, 500)
      } else if (phase === 'playing' && before !== 'playing') {
        toast(before === 'paused' ? 'Связь восстановлена' : 'Выберите героя в алтаре. Для победы разрушьте главную крепость врага.', 4500)
      }
      break
    }
    case 'snapshot':
      field?.sync(data.units, data.economy, data.battle, fresh || phase !== 'playing')
      if (field && data.battle.winner !== undefined && el('outcome').hidden) {
        const { winner, losses, razed } = data.battle
        const us = field.side, them = 1 - us, won = winner === us
        el('base-own').textContent = String(data.economy.buildings[us].hp)
        el('base-foe').textContent = String(data.economy.buildings[them].hp)
        el('outcome').hidden = false
        el('outcome').dataset.result = won ? 'win' : 'loss'
        el('result').textContent = winner === 'draw' ? 'Ничья' : won ? 'Победа' : 'Поражение'
        el('reason').textContent = winner === 'draw' ? 'Обе главные крепости разрушены' :
          (won ? 'Вражеская' : 'Ваша') + ' главная крепость разрушена'
        el('tally').textContent = 'Врагов побеждено · ' + losses[them] + '    /    Потери · ' + losses[us]
        el('ruins').textContent = 'Зданий разрушено · ' + razed[them] + '    /    Время · ' + Math.floor(data.tick / 1200) +
          ':' + String(Math.floor(data.tick / 20) % 60).padStart(2, '0')
        el('renown').textContent = 'Монстров убито · ' + data.battle.monsters[us] + '    /    Опыт героев · ' + data.battle.xp[us]
        el('toast').hidden = pause.hidden = true
        document.querySelectorAll('dialog[open]').forEach(d => (d as HTMLDialogElement).close())
        clearInterval(practiceTimer)
        clearInterval(timer)
        controlsAbort?.abort()
        el('finish').focus()
      }
      fresh = false
      break
    case 'accepted':
      field?.mark(data.target)
      break
    case 'error':
      toast(data.message)
  }
}

const Transport = import.meta.env.VITE_ONLINE ? OnlineConnection : Connection
const connection = new Transport({
  message: onMessage,
  reconnect() {
    clearInterval(timer)
    if (!lobby.hidden) {
      el('lobby-note').textContent = 'Восстанавливаем соединение…'
      for (const id of ['launch', 'ready']) (el(id) as HTMLButtonElement).disabled = true
    } else if (field) paused('Восстанавливаем соединение…')
    else loading('Повторное подключение…')
  },
  end(message) {
    if (message && !el('outcome').hidden) return
    clearInterval(practiceTimer)
    practice = undefined
    clearInterval(timer)
    cancelAnimationFrame(frame)
    controlsAbort?.abort()
    field?.dispose()
    field = undefined
    entry = undefined
    lobby.hidden = true
    phase = 'waiting'
    document.querySelectorAll('dialog[open]').forEach(d => (d as HTMLDialogElement).close())
    match.hidden = true
    menu.hidden = false
    loading('')
    el('toast').hidden = true
    if (message) toast(message, 5500)
    void checkServer()
  }
})

function start(code = '',mapId:MapId='ford') {
  if (busy) return
  el('toast').hidden = true
  loading(code ? 'Входим в комнату…' : 'Создаём комнату…')
  connection.start(code,mapId)
}

const renderLobby = lobbyPanel(command => connection.send(command))
el('quit-lobby').onclick = () => connection.end()
atlas(id=>start('',id),mapId => {
  if (busy) return
  loading('Готовим тренировку…')
  practice = new Simulation(true,mapId)
  const defend = trainDefender(practice)
  onMessage({ type: 'welcome', mapId, roster: practice.units, room: '', token: '', side: 0 })
  if (!practice) return
  onMessage({ type: 'phase', phase: 'playing', seconds: 0 })
  onMessage(practice.snapshot())
  practiceTimer = window.setInterval(() => {
    if (!practice || document.hidden) return
    if (practice.tick % 10 === 0) defend()
    practice.advanceTo(practice.tick + 2)
    onMessage(practice.snapshot())
  }, 100)
})
el('join').onclick = () => {
  el('join-error').hidden = true
  input.value = ''
  dialog('join').showModal()
}
el('join-form').onsubmit = event => {
  event.preventDefault()
  const code = roomCode(input.value)
  if (!code) {
    el('join-error').textContent = 'Проверьте ссылку или код комнаты.'
    el('join-error').hidden = false
    return
  }
  dialog('join').close()
  start(code)
}
el('exit').onclick = () => {
  el('exit-note').textContent = practice ? 'Тренировка завершится без сохранения.' : 'Игра завершится для обоих участников.'
  dialog('exit').showModal()
}
el('finish').onclick = () => { el('outcome').hidden = true; connection.end() }
el('leave').onclick = el('back').onclick = () => connection.end()
link.onclick = () => link.select()
el('copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText(link.value)
  } catch {
    link.focus()
    link.select()
    if (!document.execCommand('copy')) return toast('Ссылка выделена. Скопируйте её вручную.')
  }
  copyText.textContent = 'Ссылка скопирована'
  window.setTimeout(() => copyText.textContent = 'Скопировать ссылку', 2500)
}
for (const b of document.querySelectorAll('.help')) b.addEventListener('click', () => dialog('help').showModal())
for (const b of document.querySelectorAll('.close, .close-action')) {
  b.addEventListener('click', () => b.closest('dialog')!.close())
}
const fullscreen = document.querySelectorAll<HTMLButtonElement>('.fullscreen')
for (const b of fullscreen) {
  if (!document.fullscreenEnabled) b.hidden = true
  b.onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch {
      toast('Полноэкранный режим недоступен.')
    }
  }
}
document.addEventListener('fullscreenchange', () => {
  for (const b of fullscreen) {
    b.title = document.fullscreenElement ? 'Выйти из полноэкранного режима' : 'На весь экран'
    b.setAttribute('aria-label', b.title)
    b.replaceChildren(createElement(document.fullscreenElement ? Minimize : Maximize))
  }
})
for (let i = 0; i < 25; i++) {
  const spark = document.createElement('span')
  spark.style.left = Math.random() * 91 + '%'
  spark.style.animationDelay = -Math.random() * 17 + 's'
  spark.style.animationDuration = (9 + Math.random() * 8) + 's'
  document.querySelector('.embers')!.append(spark)
}

void checkServer()
window.setInterval(() => { if (!busy) void checkServer() }, 20000)
function openInvite() {
  if (!location.hash || busy) return
  const code = roomCode(location.hash)
  if (code) start(code)
  else toast('Проверьте ссылку на комнату.')
}
window.addEventListener('hashchange', openInvite)
openInvite()
