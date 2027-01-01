import { heroPanel } from './heroPanel.ts'
import { profile } from '../shared/rpg.ts'
import { createElement, Coins, Logs, Hammer, Wrench } from 'lucide'
import type { Action, Position, Side } from '../shared/protocol.ts'
import { alive, armorNames, attackNames, troops, type Target } from '../shared/combat.ts'
import { distance } from '../shared/map.ts'
import { resources, complete, placement, plans, snapped, supply, ticks, type Kind, type Resource, type Structure } from '../shared/economy.ts'
import type { Battlefield } from './scene/battlefield.ts'
import { picture } from './scene/settlement.ts'
import { buildingAt, indicators, resourceAt, type Cursor as Pixel, type Preview } from './economyView.ts'
import { minimap } from './minimap.ts'
import abilities from '../shared/abilities.json'
import stats from '../shared/units.json'

const byId = (id: string) => document.getElementById(id)!
const button = (id: string) => byId(id) as HTMLButtonElement
const text = (id: string, value: string | number) => {
  const el = byId(id)
  if (el.textContent !== String(value)) el.textContent = String(value)
}

const jobs = {
  gold: { icon: Coins, text: 'Добыча золота' },
  wood: { icon: Logs, text: 'Рубка леса' },
  build: { icon: Hammer, text: 'Стройка' },
  repair: { icon: Wrench, text: 'Ремонт' }
}

function jobOf(u: Position, field: Battlefield) {
  if (u.job?.task !== 'gather') return u.job?.task
  return u.cargo?.type ?? resources(field.map.id).byNode.get(u.job.id)?.type
}

export function controls(field: Battlefield, ownSide: Side, issue: (a: Action) => void, signal: AbortSignal, toast: (s: string) => void) {
  const canvas = field.canvas
  const box = byId('selection')
  const cards = byId('cards')
  const keys = new Set<string>()
  const pointers = new Map<number, Pixel>()
  const groups = new Map<string, number[]>()
  let down: Pixel | undefined
  let cursor: Pixel | undefined
  let dragging = false
  let building: number | undefined
  let plansOpen = false
  let preview: Preview | undefined
  let touchPlace = false
  let cardKey = '-'
  let workerMode = false
  let aim: 'assault' | 'patrol' | undefined
  let blink: { hero: number; slot: number } | undefined
  let catalogue = ''
  const selected = field.selection
  const team = () => field.live.filter(p => p.side === ownSide && alive(p))
  const workers = () => team().filter(p => p.role === 'worker')
  const chosen = () => workers().filter(p => selected.has(p.id))
  const drawMap = minimap(byId('minimap') as HTMLCanvasElement, field, signal)
  const drawIndicators = indicators(field)
  const click = (id: string, fn: () => void) => button(id).addEventListener('click', fn, { signal })
  const show = (id: string, visible: boolean) => { byId(id).hidden = !visible }

  function clearModes() {
    preview = undefined
    aim = undefined
    blink = undefined
    building = undefined
    plansOpen = touchPlace = false
    canvas.style.cursor = 'default'
  }

  function select(id: number, add: boolean, sameRole = false) {
    clearModes()
    if (field.live[id]?.side !== ownSide || !alive(field.live[id])) return
    const role = field.live[id].role
    workerMode = role === 'worker'
    if (!add) selected.clear()
    if (sameRole) {
      for (const p of team()) if (p.role === role) selected.add(p.id)
    } else if (add && selected.has(id)) selected.delete(id)
    else selected.add(id)
    update()
  }

  function selectGroup(work: boolean) {
    clearModes()
    workerMode = work
    selected.clear()
    for (const p of team()) if ((p.role === 'worker') === work) selected.add(p.id)
    update()
  }

  function chooseBuilding(b: Structure) {
    clearModes()
    building = b.id
    selected.clear()
    update()
  }

  function ownBuilding() {
    return field.economy.buildings.find(b => b.id === building && b.side === ownSide)
  }

  function pickBuilders(b: Structure) {
    const group = chosen()
    if (group.length) return group.map(u => u.id)
    const list = workers().sort((a, c) => Number(!!a.job) - Number(!!c.job) || distance(a, b) - distance(c, b))
    return list.length ? [list[0].id] : []
  }

  function workOn(b: Structure) {
    if (b.side !== ownSide) return toast('Это здание другого игрока.')
    if (complete(b) && b.hp === plans[b.kind].hp) return toast('Ремонт не требуется.')
    const ids = pickBuilders(b)
    if (!ids.length) return toast('Наймите рабочего в крепости.')
    issue({ type: complete(b) ? 'repair' : 'resume', building: b.id, ids })
  }

  function gather(resource: Resource, node?: number) {
    const ids = chosen().map(p => p.id)
    if (!ids.length) return toast('Сначала выберите рабочих.')
    issue({ type: 'gather', ids, resource, node })
  }

  function createCards(list: Position[]) {
    const key = list.map(p => p.id).join(',')
    if (key === cardKey) return
    cardKey = key
    cards.replaceChildren()
    cards.scrollLeft = 0
    for (const p of list) {
      const b = document.createElement('button')
      b.type = 'button'
      b.dataset.id = String(p.id)
      b.title = stats[p.role].name + ' · Shift для группы'
      const img = document.createElement('img')
      img.draggable = false
      img.src = field.icons[p.role]
      img.alt = stats[p.role].name
      b.append(img)
      b.addEventListener('click', e => select(p.id, e.shiftKey, e.detail === 2))
      cards.append(b)
    }
  }

  function populate(b: Structure) {
    const section = byId('recruits')
    const options = troops[b.kind]
    section.hidden = !options || !complete(b) || b.kind === 'keep'
    if (section.hidden || catalogue === b.kind) return
    catalogue = b.kind
    section.replaceChildren()
    for (const role of options!) {
      const data = stats[role]
      const slot = document.createElement('button')
      const icon = document.createElement('img')
      icon.src = field.icons[role]
      icon.alt = ''
      const price = document.createElement('span')
      price.className = 'cost'
      price.innerHTML = '<b>' + data.gold + '</b> / <b>' + data.wood + '</b> · ' + data.seconds + ' с'
      slot.append(icon, data.name, price)
      slot.title = data.info + ' ' + data.hp + ' здоровья · ' + data.min + '–' + data.max +
        (role === 'healer' ? ' лечения' : ' урона') + ' · ' + data.gold + ' золота и ' + data.wood + ' древесины'
      slot.onclick = () => issue({ type: 'train', building: building!, role })
      section.append(slot)
    }
  }

  function showBuilding(b: Structure) {
    populate(b)
    const plan = plans[b.kind]
    const done = complete(b)
    const percent = Math.floor(100 * b.built / ticks(b.kind))
    const active = workers().filter(u => u.job?.id === b.id && u.job.task !== 'gather').length
    const repair = done && b.hp < plan.hp
    const keep = done && b.kind === 'keep'
    const market = done && b.kind === 'market'
    text('structure-name', plan.name + (done ? '' : ' · ' + percent + '%'))
    text('hp', b.hp + ' / ' + plan.hp)
    byId('hp-bar').style.width = b.hp / plan.hp * 100 + '%'
    let label = plan.info
    if (!done) label = active ? 'Рабочих на стройке · ' + active : 'Стройка приостановлена. Назначьте рабочего.'
    if (repair) label = (active ? 'Ремонт идёт' : 'Требуется ремонт') + ' · Нужно древесины — ' + Math.ceil((plan.hp - b.hp) / 20)
    show('training', b.queue > 0)
    if (b.queue) {
      const next = stats[b.recruits?.[0] ?? 'worker']
      byId('training-bar').style.width = b.training / (next.seconds * 20) * 100 + '%'
      const food = supply(field.economy, field.live, ownSide)
      label = food.used >= food.limit ? 'Наём приостановлен. Постройте дом.' :
        next.name + ' · ' + Math.ceil(next.seconds - b.training / 20) + ' с   /   В очереди · ' + b.queue + ' из 5'
      button('untrain').title = 'Отменить наём · ' + stats[b.recruits?.at(-1) ?? 'worker'].name
    }
    text('description', label)
    show('from-altar', b.id === ownSide)
    show('from-market', market)
    show('hire', keep)
    show('untrain', b.queue > 0)
    show('repair', repair)
    show('resume', !done && !active)
    show('refund', !done)
    show('sell-gold', market)
    show('sell-wood', market)
    show('demolish', done && b.id >= 2)
    button('repair').disabled = active > 0
    button('demolish').disabled = b.queue > 0
    button('hire').title = 'Рабочий · 45 золота · 7 с · 1 место'
    button('refund').title = 'Вернётся ' + Math.floor(plan.gold * 0.75) + ' золота и ' + Math.floor(plan.wood * 0.75) + ' древесины'
  }

  function update() {
    const eco = field.economy
    const stock = eco.stocks[ownSide]
    const sec = Math.floor(field.battle.tick / 20)
    text('elapsed', Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0'))
    text('base-own', eco.buildings[ownSide].hp)
    text('base-foe', eco.buildings[1 - ownSide].hp)
    byId('war').classList.toggle('warning', eco.buildings[ownSide].hp < 280)
    if (!selected.size && (aim || blink)) clearModes()
    const food = supply(eco, field.live, ownSide)
    text('gold', stock.gold)
    text('wood', stock.wood)
    text('upkeep', food.rate + '%')
    text('food', food.used + (food.pending ? '+' + food.pending : '') + ' / ' + food.limit)
    const b = ownBuilding()
    if (!b && building !== undefined) { selectGroup(true); return }
    const people = chosen()
    if (selected.size) workerMode = people.length > 0
    if ((plansOpen || preview) && !people.length) clearModes()
    const mixed = people.length > 0 && people.length < selected.size
    const mode = b ? 'structure' : plansOpen ? 'construction' : preview ? 'blueprint' : 'squad'
    for (const id of ['structure', 'construction', 'blueprint', 'squad']) show(id, mode === id)
    for (const id of ['base', 'workers', 'all']) {
      const active = id === 'base' ? b?.kind === 'keep' : !b && (id === 'workers') === workerMode
      button(id).setAttribute('aria-pressed', String(active))
    }
    byId('command').dataset.mode = mode
    const hint = !workerMode && !b ? 'ПКМ · Атака / ход\nR · Идти с боем' : preview ? 'ЛКМ · Поставить\nПКМ · Отменить' : workerMode && !b ?
      'ПКМ · Добывать\nB · Постройки' : 'ЛКМ · Выбор\nПКМ · Приказ'
    text('hint-text', hint)
    legends.refresh()
    if (b) return showBuilding(b)
    if (plansOpen) {
      for (const el of byId('plans').querySelectorAll('button')) {
        const spec = plans[el.dataset.kind as Kind]
        el.disabled = stock.wood < spec.wood || stock.gold < spec.gold
      }
      return
    }
    if (preview) {
      const spec = plans[preview.kind]
      text('build-name', spec.name + ' · ' + spec.seconds + ' с')
      text('workers-count', 'Рабочих · ' + people.length)
      text('plan-info', spec.info)
      const reason = preview.point && placement(eco, field.live, ownSide, preview.kind, preview.point)
      text('place-tip', reason || (touchPlace && preview.point ? 'Подтвердите выбранное место' : 'Выберите свободное место на карте'))
      show('place', touchPlace && !!preview.point)
      button('place').disabled = !!reason
      return
    }
    const list = team().filter(p => mixed || (p.role === 'worker') === workerMode)
    createCards(list)
    for (const btn of cards.querySelectorAll('button')) {
      const id = Number(btn.dataset.id)
      btn.setAttribute('aria-pressed', String(selected.has(id)))
      const u = field.live[id]
      const job = jobOf(u,field)
      if (job !== btn.dataset.job) {
        btn.querySelector('.assignment')?.remove()
        if (job) {
          const badge = document.createElement('span')
          badge.className = 'assignment'
          badge.append(createElement(jobs[job].icon))
          btn.append(badge)
          btn.dataset.job = job
        } else delete btn.dataset.job
      }
      const work = u.cargo ? 'Несёт ' + u.cargo.count + (u.cargo.type === 'wood' ? ' древесины' : ' золота') : job && jobs[job].text
      const spec = profile(u)
      btn.style.setProperty('--health', (u.hp ?? spec.hp) / spec.hp * 100 + '%')
      btn.classList.toggle('wounded', u.hp !== undefined && u.hp < spec.hp)
      btn.title = spec.name + (work ? ' · ' + work : ' · ' + spec.info)
    }
    const first = list.find(p => selected.has(p.id))
    text('squad-name', selected.size === 1 && first ? stats[first.role].name : mixed ? 'Группа' : workerMode ? 'Рабочие' : 'Ваш отряд')
    text('count', selected.size + ' / ' + list.length)
    button('stop').disabled = !selected.size
    show('tasks', workerMode)
    show('combat', !workerMode || mixed)
    const mages = list.filter(p => p.role === 'mage' && selected.has(p.id))
    show('spell', !!mages.length)
    if (mages.length) {
      const price = abilities.summon.cost + ' маны'
      const tick = field.battle.tick
      const wait = Math.min(...mages.map(u => Math.max(u.casting ?? 0, u.summonReady ?? 0, u.stun ?? 0, u.silence ?? 0) - tick))
      const ready = mages.some(u => (u.mana ?? 0) >= abilities.summon.cost && !u.casting &&
        Math.max(u.summonReady ?? 0, u.stun ?? 0, u.silence ?? 0) <= tick)
      const full = food.used + food.pending >= food.limit
      text('spell-text', ready && !full ? 'Призвать стража · ' + price : mages.some(u => u.casting) ? 'Призыв стража…' :
        wait > 0 ? 'Страж · осталось ' + Math.ceil(wait / 20) + ' с' : full ? 'Страж · нужно 1 место' : 'Страж · нужно ' + price)
      button('summon').disabled = !ready || full
    }
    show('target-tip', !!aim || !!blink)
    for (const key of ['attack', 'patrol', 'storm', 'hold']) button(key).disabled = !selected.size
    button('attack').classList.toggle('armed', aim === 'assault')
    button('patrol').classList.toggle('armed', aim === 'patrol')
    text('target-tip', blink ? 'Выберите место для скачка · ПКМ для отмены' : aim === 'patrol' ? 'Укажите вторую точку патруля' : 'Выберите врага или точку на карте')
    const hero = first?.hero && selected.size === 1 ? first : undefined
    show('roster', !hero)
    show('hero-panel', !!hero)
    byId('command').classList.toggle('legend', !!hero)
    if (hero) legends.display(hero)
    show('unit-info', !!first && !first.hero && !workerMode && selected.size === 1)
    if (first && selected.size === 1 && !workerMode) {
      const data = stats[first.role]
      text('unit-info', '♥ ' + (first.hp ?? data.hp) + ' / ' + data.hp + (data.mana ? '   ◆ ' + first.mana : '') +
        '   ·   ' + (first.role === 'healer' ? 'Лечение' : attackNames[data.attack as keyof typeof attackNames]) + ' ' + data.min + '–' + data.max +
        '   ·   ' + armorNames[data.armor as keyof typeof armorNames] + ' ' + data.defense +
        (first.expires ? ' · ' + Math.ceil((first.expires - field.battle.tick) / 20) + ' с' : ''))
      byId('unit-info').title = data.info
    }
    if (!workerMode && !list.length) text('squad-name', 'Наймите бойцов в казармах')
    if (workerMode && !list.length) text('squad-name', 'Наймите рабочего в крепости')
    show('work-summary', workerMode && list.length <= 4)
    if (workerMode) {
      text('home-label', 'К рабочим')
      const idle = workers().filter(p => !p.job && !p.moving).length
      const single = people.length === 1 && people[0]
      const job = single && jobOf(single,field)
      text('work-summary', single && single.cargo ? 'Доставка · ' + single.cargo.count :
        job ? jobs[job].text : 'Свободно · ' + idle)
      for (const id of ['dig', 'chop', 'construct', 'fix']) button(id).disabled = !people.length
    } else text('home-label', 'К отряду')
  }

  const legends = heroPanel(field, signal, issue, toast, id => {
    select(id,false)
    field.focus(field.live[id])
  }, (hero, slot) => {
    clearModes()
    blink = { hero, slot }
    canvas.style.cursor = 'crosshair'
    update()
  }, () => selectGroup(false))
  const catalog = byId('plans')
  catalog.replaceChildren()
  for (const kind of Object.keys(plans) as Kind[]) {
    const spec = plans[kind]
    const entry = document.createElement('button')
    entry.type = 'button'
    entry.dataset.kind = kind
    entry.title = spec.info + ' ' + spec.gold + ' золота · ' + spec.wood + ' древесины · ' + spec.seconds + ' с'
    const img = picture(kind, ownSide)
    const name = document.createElement('span')
    name.textContent = spec.name
    const price = document.createElement('span')
    price.className = 'cost'
    price.innerHTML = '<b>' + spec.gold + '</b> / <b>' + spec.wood + '</b>'
    entry.append(img, name, price)
    catalog.append(entry)
    entry.onclick = () => {
      plansOpen = false
      preview = { kind }
      canvas.style.cursor = 'crosshair'
      update()
    }
  }

  function openPlans() {
    if (!workers().length) return toast('Наймите рабочего в крепости.')
    if (!chosen().length) selectGroup(true)
    clearModes()
    plansOpen = true
    update()
  }
  function place() {
    if (!preview?.point) return
    const { kind, point } = preview
    const error = placement(field.economy, field.live, ownSide, kind, point)
    if (error) return toast(error)
    issue({ type: 'build', kind, target: point, ids: chosen().map(u => u.id) })
    clearModes()
    update()
  }
  function aiming(mode: 'assault' | 'patrol') {
    if (!selected.size) return toast('Выберите отряд.')
    const old = aim
    clearModes()
    if (old !== mode) aim = mode
    canvas.style.cursor = aim ? 'crosshair' : 'default'
    update()
  }
  function hold() {
    if (!selected.size) return
    clearModes()
    issue({ type: 'hold', ids: [...selected] })
    toast('Отряд удерживает позицию')
  }
  function summon() {
    if (!team().some(u => selected.has(u.id) && u.role === 'mage')) return
    clearModes()
    issue({ type: 'summon', ids: [...selected] })
    update()
  }
  click('summon', summon)
  click('attack', () => aiming('assault'))
  click('hold', hold)
  click('patrol', () => aiming('patrol'))
  click('focus-own', () => field.focus(field.economy.buildings[ownSide]))
  click('focus-foe', () => field.focus(field.economy.buildings[1 - ownSide]))
  click('storm', () => {
    const { x, z } = field.economy.buildings[1 - ownSide]
    clearModes()
    issue({ type: 'assault', ids: [...selected], target: { x, z } })
    toast('Штурм главной крепости · Пробел перенесёт камеру к отряду')
  })
  function stop() {
    if (aim || blink) clearModes()
    if (selected.size) issue({ type: 'stop', ids: [...selected] })
  }
  function openBase() {
    const b = field.economy.buildings[ownSide]
    chooseBuilding(b)
    field.focus({ x: b.x, z: b.z })
  }
  click('all', () => selectGroup(false))
  click('workers', () => selectGroup(true))
  click('base', openBase)
  click('stop', stop)
  click('home', () => field.home())
  click('dig', () => gather('gold'))
  click('chop', () => gather('wood'))
  click('construct', openPlans)
  click('close-plans', () => { clearModes(); update() })
  click('cancel-place', openPlans)
  click('place', place)
  click('fix', () => {
    const target = field.economy.buildings.filter(b => b.side === ownSide && complete(b) && b.hp < plans[b.kind].hp)
      .sort((a, b) => distance(a, chosen()[0]) - distance(b, chosen()[0]))[0]
    if (target) workOn(target)
    else toast('Все здания в порядке.')
  })
  for (const id of ['repair', 'resume']) click(id, () => { const b = ownBuilding(); if (b) workOn(b) })
  click('hire', () => issue({ type: 'train', building: building! }))
  click('untrain', () => issue({ type: 'untrain', building: building! }))
  click('refund', () => issue({ type: 'cancel', building: building! }))
  click('sell-gold', () => issue({ type: 'trade', building: building!, sell: 'gold' }))
  click('sell-wood', () => issue({ type: 'trade', building: building!, sell: 'wood' }))
  const confirm = byId('demolish-dialog') as HTMLDialogElement
  click('demolish', () => confirm.showModal())
  click('confirm-demolish', () => { confirm.close(); if (building !== undefined) issue({ type: 'demolish', building }) })

  function interaction(x: number, y: number, queue: boolean, right: boolean, touch: boolean) {
    if (blink) {
      if (!right) issue({type:'cast', ...blink, target: field.ground(x,y)})
      clearModes(); update(); return
    }
    if (preview) {
      if (right) { clearModes(); update(); return }
      preview.point = snapped(field.ground(x, y))
      touchPlace = touch
      if (touch) update()
      else place()
      return
    }
    const unit = field.pick(x, y)
    const foe = field.pick(x, y, true)
    const b = buildingAt(field, { x, y })
    const enemy: Target | undefined = foe ? { type: 'unit', id: foe.id } :
      b && b.side !== ownSide ? { type: 'building', id: b.id } : undefined
    if (aim && right) { clearModes(); update(); return }
    if ((right || touch || aim) && selected.size && enemy && aim !== 'patrol' && (!unit || right || aim)) {
      clearModes()
      issue({ type: 'attack', ids: [...selected], enemy, queue })
      return
    }
    if (aim) {
      issue({ type: aim, ids: [...selected], target: field.ground(x, y), queue })
      clearModes()
      return
    }
    if (!right && unit) return select(unit.id, queue)
    if (right && unit && selected.size && !selected.has(unit.id)) {
      issue({ type: 'follow', ids: [...selected], ally: unit.id, queue })
      return
    }
    if (b && b.side === ownSide) {
      if (right && chosen().length) return workOn(b)
      if (!right) return chooseBuilding(b)
    }
    if (chosen().length) {
      const n = resourceAt(field, { x, y })
      if (n) return gather(n.type, n.id)
    }
    if ((right || touch) && selected.size) {
      issue({ type: 'move', ids: [...selected], target: field.ground(x, y), queue })
    } else if (!right && !queue) { clearModes(); selected.clear(); update() }
  }
  canvas.addEventListener('contextmenu', e => e.preventDefault(), { signal })
  canvas.addEventListener('wheel', e => {
    e.preventDefault()
    field.scale(Math.exp(-Math.sign(e.deltaY) * 0.13), e.clientX, e.clientY)
  }, { passive: false, signal })
  canvas.addEventListener('pointerdown', e => {
    if (e.button === 2) return interaction(e.clientX, e.clientY, e.shiftKey, true, false)
    if (e.button !== 0) return
    canvas.setPointerCapture(e.pointerId)
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    down = pointers.size === 1 ? { x: e.clientX, y: e.clientY } : undefined
    dragging = false
  }, { signal })
  canvas.addEventListener('pointermove', e => {
    const { clientX: x, clientY: y } = e
    if (e.pointerType === 'mouse') {
      cursor = { x, y }
      if (preview) { preview.point = snapped(field.ground(x, y)); touchPlace = false }
      canvas.style.cursor = preview || aim || blink || field.pick(x, y, true) ? 'crosshair' : field.pick(x, y) || buildingAt(field, cursor) ||
        (workerMode && resourceAt(field, cursor)) ? 'pointer' : 'default'
    }
    const last = pointers.get(e.pointerId)
    if (!last) return
    pointers.set(e.pointerId, { x, y })
    if (e.pointerType === 'touch' && pointers.size === 2) {
      const other = [...pointers.entries()].find(([id]) => id !== e.pointerId)![1]
      const startDist = Math.hypot(last.x - other.x, last.y - other.y)
      if (startDist > 8) field.scale(Math.hypot(x - other.x, y - other.y) / startDist,
        (x + other.x) / 2, (y + other.y) / 2)
      return
    }
    if (!down || preview && e.pointerType === 'mouse') return
    if (Math.hypot(x - down.x, y - down.y) > 5) dragging = true
    if (!dragging) return
    if (e.pointerType === 'touch') {
      field.pan(last.x - x, last.y - y)
    } else {
      box.hidden = false
      Object.assign(box.style, {
        left: Math.min(x, down.x) + 'px', top: Math.min(y, down.y) + 'px',
        width: Math.abs(x - down.x) + 'px', height: Math.abs(y - down.y) + 'px'
      })
    }
  }, { signal })
  canvas.addEventListener('pointerup', e => {
    if (!pointers.delete(e.pointerId) || !down) return
    const { clientX: x, clientY: y } = e
    if (dragging) {
      if (e.pointerType !== 'touch') { clearModes(); field.box(down.x, down.y, x, y, e.shiftKey) }
    } else {
      interaction(x, y, e.shiftKey, false, e.pointerType === 'touch')
    }
    down = undefined
    box.hidden = true
    update()
  }, { signal })
  canvas.addEventListener('dblclick', e => {
    const unit = field.pick(e.clientX, e.clientY)
    if (unit) select(unit.id, e.shiftKey, true)
  }, { signal })
  canvas.addEventListener('pointerleave', () => {
    cursor = undefined
    if (preview && !touchPlace) preview.point = undefined
  }, { signal })
  function reset() {
    keys.clear()
    pointers.clear()
    down = cursor = undefined
    box.hidden = true
  }
  canvas.addEventListener('pointercancel', reset, { signal })
  window.addEventListener('blur', reset, { signal })
  window.addEventListener('resize', () => field.resize(), { signal })
  window.addEventListener('keydown', e => {
    if (document.querySelector('dialog[open]') || e.target instanceof HTMLInputElement) return
    if (/^F[1-3]$/.test(e.code)) {
      e.preventDefault()
      legends.jump(Number(e.code.slice(1)) - 1)
      return
    }
    if (/^Digit[1-9]$/.test(e.code)) {
      e.preventDefault()
      if (e.ctrlKey) groups.set(e.code, [...selected])
      else if (groups.has(e.code)) {
        clearModes()
        selected.clear()
        for (const id of groups.get(e.code)!) if (field.live[id]?.side === ownSide && alive(field.live[id])) selected.add(id)
        update()
      }
      return
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return
    keys.add(e.code)
    if (e.code === 'Space') { e.preventDefault(); field.home() }
    if (e.code === 'KeyQ') selectGroup(false)
    if (e.code === 'KeyE') selectGroup(true)
    if (e.code === 'KeyH') openBase()
    if (e.code === 'KeyB') openPlans()
    if (e.code === 'KeyR' && !e.repeat) aiming('assault')
    if (e.code === 'KeyC' && !e.repeat) summon()
    if (e.code === 'KeyP' && !e.repeat) aiming('patrol')
    if (e.code === 'KeyF' && !e.repeat) hold()
    if (e.code === 'KeyX' && !e.repeat) stop()
    if (e.code === 'Escape') { if (!aim && !blink && !preview && !plansOpen) selected.clear(); clearModes(); update() }
  }, { signal })
  window.addEventListener('keyup', e => keys.delete(e.code), { signal })
  signal.addEventListener('abort', reset)
  update()
  let previous = performance.now()
  let nextMap = 0
  return (now: number) => {
    const dt = Math.min(75, now - previous)
    previous = now
    if (now > nextMap) {
      update()
      drawMap()
      nextMap = now + 75
    }
    if (preview && cursor && !touchPlace) preview.point = snapped(field.ground(cursor.x, cursor.y))
    drawIndicators(now, cursor, building, preview)
    if (document.querySelector('dialog[open]') || !document.hasFocus()) return
    const isDown = (key: string, arrow: string) => Number(keys.has('Key' + key) || keys.has('Arrow' + arrow))
    const edge = (value: number, size: number) => value < 12 ? -1 : value > size - 12 ? 1 : 0
    const dx = isDown('D', 'Right') - isDown('A', 'Left') || (cursor ? edge(cursor.x, innerWidth) : 0)
    const dy = isDown('S', 'Down') - isDown('W', 'Up') || (cursor ? edge(cursor.y, innerHeight) : 0)
    field.pan(dx * dt * 0.61, dy * dt * 0.61)
  }
}
