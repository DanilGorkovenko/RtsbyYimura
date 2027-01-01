import {
  createElement, Shield, Sword, CircleDot, Heart, Droplet, Sun, ScrollText, Gem, Orbit, Diamond, Crown,
  Flame, Zap, Snowflake, Eye, Moon, Swords, Star, Sparkles, Plus, Waves, Wind, HeartPulse, Crosshair, Target,
  Axe, ShieldPlus, WandSparkles, Skull, Sprout, Bell, Music, Bird, PawPrint, ShieldCheck
} from 'lucide'
import { atPost, mercenaries, type Mercenary } from '../shared/arenas.ts'
import type { Action, Position } from '../shared/protocol.ts'
import { distance } from '../shared/map.ts'
import { complete, supply } from '../shared/economy.ts'
import { activeItem, attributes, attributesOf, camps, campColor, campNames, champions, heroes, items, profile,
  rarities, requiredLevel, reviveCost, sellPrice, skill, threshold, tints, type Champion, type Item, type Monster } from '../shared/rpg.ts'
import stats from '../shared/units.json'
import type { Battlefield } from './scene/battlefield.ts'

const icons: Record<string, typeof Heart> = {
  heart:Heart, droplet:Droplet, sword:Sword, shield:Shield, sun:Sun, 'circle-dot':CircleDot, 'scroll-text':ScrollText,
  gem:Gem, orbit:Orbit, diamond:Diamond, crown:Crown, fire:Flame, chain:Zap, blink:Sparkles, blizzard:Snowflake,
  stun:Waves, armor:ShieldCheck, sanctum:Sun, cloak:Moon, poison:Skull, evade:Wind, execute:Axe, summon:Gem,
  root:Sprout, mend:HeartPulse, pack:PawPrint, heal:Heart, guard:ShieldPlus, regen:Sprout, resurrect:Plus,
  wave:Waves, fury:Swords, leech:Droplet, spin:Orbit, shot:Crosshair, net:Target, crit:Eye, volley:Star,
  aura:Music, weaken:WandSparkles, mute:Bell, rally:Bird
}
const get = (key: string) => document.getElementById(key)!
const button = (key: string) => get(key) as HTMLButtonElement
const icon = (id: string) => createElement(icons[id] ?? Star)
function label(tag: string, text: string) {
  const node = document.createElement(tag)
  node.textContent = text
  return node
}
function action(title: string, run: () => void) {
  const b = document.createElement('button')
  b.title = title
  b.setAttribute('aria-label',title)
  b.onclick = run
  return b
}
const picture = (src: string) => {
  const img = document.createElement('img')
  img.src = src; img.alt = ''; img.draggable = false
  return img
}
export function heroPanel(field: Battlefield, signal: AbortSignal, issue: (a: Action) => void,
  toast: (msg: string) => void, focus: (id: number) => void, blink: (hero: number,slot: number) => void, army: () => void) {
  const side = field.side, book = get('book') as HTMLDialogElement, grid = get('book-grid')
  const owned = () => field.live.filter(v => v.side === side && v.hero)
  const clock = () => field.battle.tick
  const selected = () => owned().find(v => v.hp && field.selection.has(v.id))
  const market = (u: Position) => atPost(field.map,u) || field.economy.buildings.some(b => b.hp && b.side === side && b.kind === 'market' && complete(b) && distance(u,b) <= 7)
  let pending: Champion | undefined, until = 0, previous = '', visible = '', inventoryKey = ''
  function open(title: string, tip: string, mode = '') {
    grid.replaceChildren()
    get('book-title').textContent = title
    get('book-tip').textContent = tip
    const stock = field.economy.stocks[side]
    get('book-top').textContent = 'Золото · ' + stock.gold + '　 Древесина · ' + stock.wood
    book.dataset.mode = mode
    if (!book.open) book.showModal()
    book.scrollTop = 0
  }
  function tile(title: string, sub: string, info: string, cost: string, accent: string,
    img: Node, run: () => void, disabled = false) {
    const b = action(title + (cost ? ' · ' + cost : ''),() => {book.close(); run()})
    b.style.setProperty('--hue',accent)
    b.append(img,label('small',sub),label('b',title),label('span',info),label('strong',cost))
    b.disabled = disabled
    grid.append(b)
  }
  function altar() {
    const all = owned(), food = supply(field.economy,field.live,side)
    const free = food.used + food.pending < food.limit
    open('Алтарь героев', (all.length ? 'До трёх разных героев. Павших можно воскресить здесь.' :
      'Первый герой бесплатный. Для начала подойдут Радомир или Элира.') +
      (free ? '' : ' Постройте дом, чтобы освободить место.'),'altar')
    for (const role of champions) {
      const spec = stats[role], hero = heroes[role]
      const veteran = all.find(v => v.role === role)
      const back = veteran?.hero?.revival
      const cost = veteran ? veteran.hp ? 'К герою · ур. ' + veteran.hero!.level :
        back ? 'Возрождение · ' + Math.max(0,Math.ceil((back-clock())/20)) + ' с' :
          'Возродить · ' + reviveCost(veteran.hero!.level) + ' зол.' :
        all.length >= 3 ? 'Отряд укомплектован' : all.length ? spec.gold+' зол. · '+spec.wood+' др.' : 'Выбрать бесплатно'
      tile(spec.name,hero.title,spec.info,cost,hero.color,picture(field.icons[role]),() => {
        if (veteran) {
          if (veteran.hp) focus(veteran.id)
          else issue({type:'revive', hero:veteran.id})
        } else {
          pending = role; until = performance.now()+9500
          issue({type:'hireHero',role})
        }
      }, !!back || (!veteran && all.length >= 3) || (!free && !veteran?.hp))
    }
  }
  function jump(index: number) {
    const u = owned()[index]
    if (u?.hp) focus(u.id)
    else altar()
  }
  function hunt() {
    const list = field.live.filter(v => v.side === 2 && v.hp)
    const present = [...new Set(list.map(v => v.camp!))].sort((a,b) => Math.floor(a/2)-Math.floor(b/2) || Number(b%2===side)-Number(a%2===side))
    open('Лагеря', present.length ? 'Выберите цель. В поход отправятся все бойцы и герои. Рабочие останутся на базе.' :
      'Все лагеря на карте зачищены. Путь к крепости соперника открыт.','hunt')
    for (const id of present) {
      const group = list.filter(v => v.camp === id)
      const v = group[0], spec = camps[v.role as Monster], title = stats[v.role].name
      tile(title + (group.length>1?' × '+group.length:''), campNames[spec.tier] + ' · ' + (id%2===side?'свой берег':'чужой берег'),
        spec.skill + '. Награда за лагерь — ' + (spec.xp*group.length+spec.bonus) + ' опыта и ' + spec.gold*group.length + ' золота.',
        'В поход',campColor[spec.tier],picture(field.icons[v.role]),() => {
          army()
          const ids = [...field.selection]
          if (!ids.length) return toast('Сначала наймите бойца или героя.')
          const target = v.anchor ?? v
          field.focus(target)
          issue({type:'assault',ids,target:{x:target.x,z:target.z}})
          toast('Отряд идёт в лагерь. F1 вернёт камеру к первому герою.')
        })
    }
  }
  function shop(v?: Position) {
    const u = v ?? owned().find(h => h.hp && market(h))
    if (!u?.hp || !u.hero) return toast('Подведите героя к своему рынку.')
    const trading = market(u)
    const camp = atPost(field.map,u)
    const near = [...field.map.posts].sort((a,b)=>distance(a,u)-distance(b,u))[0]
    open(camp?'Вольный лагерь':'Лавка героев', camp ? 'Наёмники сразу встанут в строй и будут следовать за героем. Для продажи нажмите на предмет.' :
      trading ? stats[u.role].name + ' · покупки попадут в инвентарь. Для продажи нажмите на предмет.' :
      near ? 'Для торговли подойдите к своему рынку или к вольному лагерю. В лагере также можно нанять бойцов.' :
      'Чтобы купить предметы, постройте рынок и подведите к нему героя.','shop')
    if(camp) {
      const food=supply(field.economy,field.live,side)
      for (const role of Object.keys(mercenaries) as Mercenary[]) {
        const spec=stats[role], cost=mercenaries[role]
        const full=food.used+food.pending>=food.limit
        tile(spec.name,'Наёмник',spec.info,full?'Нужен дом':'Нанять · '+cost+' зол.','#8debe2',picture(field.icons[role]),
          ()=>issue({type:'contract',hero:u.id,role}),full || field.economy.stocks[side].gold<cost)
      }
    } else if (near) {
      tile('Вольный лагерь','Торговля и наём','Герой отправится к ближайшей лавке. На месте снова нажмите «Лавка».','В путь','#8debe2',icon('summon'),()=>{
        issue({ type:'move',ids:[u.id],target:{x:near.x,z:near.z},queue:false })
        field.focus(near)
      })
    }
    for (const id of Object.keys(items) as Item[]) {
      const x = items[id]
      if (x.tier === 4) continue
      tile(x.name, rarities[x.tier],x.info,x.gold+' зол.',tints[x.tier],icon(x.icon),() => {
        issue({type:'buy',hero:u.id,item:id})
        focus(u.id)
      },!trading || u.hero.bag.length >= 6 || field.economy.stocks[side].gold < x.gold)
    }
  }
  function bag(hero: number,slot: number) {
    const u = field.live[hero], id = u.hero?.bag[slot]
    if (!id) return
    const x = items[id], color = tints[x.tier]
    open(x.name,rarities[x.tier]+' · '+x.info+(activeItem(id)?'.':'. Бонус действует, пока предмет в инвентаре.'),'bag')
    if (activeItem(id)) tile('Применить','Расходуемый',x.info,'Использовать',color,icon(x.icon),()=>issue({type:'use',hero,slot}))
    tile('Выбросить','На землю','Предмет можно подобрать любым героем.','Оставить здесь',color,icon('diamond'),()=>issue({type:'drop',hero,slot}))
    tile('Продать','Рынок',market(u)?'Вы получите половину стоимости.':'Для продажи подойдите к рынку или вольному лагерю.',sellPrice(id)+' зол.',color,icon('sun'),()=>issue({type:'sell',hero,slot}),!market(u))
    for (const friend of owned()) if (friend.id!==hero && friend.hp) {
      const close = distance(friend,u)<=6
      tile(stats[friend.role].name,'Передача',close?'Передать предмет союзнику.':'Подведите героев ближе.','Передать',color,
        picture(field.icons[friend.role]),()=>issue({type:'give',hero,slot,recipient:friend.id}),!close || friend.hero!.bag.length>=6)
    }
  }
  function spellText(u: Position, i: number) {
    const data = skill(u.role,i)
    return data.info + (data.cool ? ' Мана ' + data.mana + ' · ' + data.cool + ' с' + (data.range ? ' · Дальность ' + data.range : '') : ' Постоянный эффект.')
  }
  function details() {
    const u=selected()
    if (!u?.hero) return
    const a=attributesOf(u).attr, spec=profile(u), hero=heroes[u.role as Champion]
    open(spec.name + ' · ' + hero.title,attributes.map((key,i)=>key+' '+a[i]+(i===hero.main?' ★':'')).join('　')+
      '　 Урон '+spec.min+'–'+spec.max+'　 Броня '+spec.defense+'　 Атака каждые '+(spec.interval/20).toFixed(2)+' с','details')
    for(let i=0;i<4;i++) {
      const data=skill(u.role,i), rank=u.hero.ranks[i], max=i===3?1:3
      const level = requiredLevel(i,rank)
      const allowed=rank<max && level<=u.hero.level && !!u.hero.points
      const note=rank===max?'Изучено':level>u.hero.level?'Доступно с ур. '+level:!u.hero.points?'Нужно очко':'Изучить'
      tile(data.name, (i===3?'Высшее умение':'Умение')+' · '+rank+'/'+max, spellText(u,i),note,data.color,icon(data.fx),
        ()=>issue({type:'learn',hero:u.id,slot:i}),!allowed)
    }
  }
  function display(u: Position) {
    const h = u.hero!, spec = profile(u)
    const xp = h.level === 10 ? 'Максимум' : h.xp + '/' + threshold(h.level) + ' опыта'
    get('hero-name').textContent = spec.name+' · Ур. '+h.level+'　'+xp+(h.points?'　+'+h.points+' ✦':'')
    get('hero-numbers').textContent = '♥ '+u.hp+'/'+spec.hp+'　◆ '+u.mana+'/'+spec.mana+'　⚔ '+spec.min+'–'+spec.max+'　Броня '+spec.defense
    ;(get('hero-xp').firstElementChild as HTMLElement).style.width = (h.level===10 ? 100 : h.xp*100/threshold(h.level))+'%'
    const key = [u.id,h.level,h.points,...h.ranks].join('-')
    if (key !== visible) {
      visible = key
      ;(get('hero-face') as HTMLImageElement).src=field.icons[u.role]
      const skills = get('talents')
      skills.replaceChildren()
      h.ranks.forEach((rank,i)=>{
        const data = skill(u.role,i), level = requiredLevel(i,rank)
        const entry = document.createElement('div')
        entry.style.setProperty('--hue',data.color)
        const trigger = action(data.name,()=>{
          if (!rank || !data.cool) return details()
          if (data.fx === 'blink') return blink(u.id,i)
          issue({type:'cast',hero:u.id,slot:i})
        })
        trigger.append(icon(data.fx),label('strong',data.name),label('small',''))
        trigger.title = data.name + ' · ' + spellText(u,i)
        entry.append(trigger)
        if (h.points && rank < (i===3?1:3) && h.level>=level) {
          const learn = action('Изучить · '+data.name,()=>issue({type:'learn',hero:u.id,slot:i}))
          learn.title = 'Изучить · '+data.name+' · '+spellText(u,i)
          learn.className = 'plus'; learn.append(icon('resurrect')); entry.append(learn)
        }
        skills.append(entry)
      })
    }
    h.ranks.forEach((rank,i)=>{
      const data=skill(u.role,i), b=get('talents').children[i].firstElementChild as HTMLButtonElement
      const wait=Math.ceil((h.cooldowns[i]-clock())/20)
      b.querySelector('small')!.textContent = !rank ? i===3?'Ур. 6':'Изучить' :
        wait>0 ? wait+' с' : data.cool ? '◆ '+data.mana+' · '+rank : 'Пасс. · '+rank
      b.classList.toggle('locked',!rank)
      b.classList.toggle('cool',wait>0)
    })
    const bagKey=[u.id,...h.bag].join('-')
    if (bagKey!==inventoryKey) {
      inventoryKey=bagKey
      get('slots').replaceChildren()
      for (let i=0;i<6;i++) {
        const id=h.bag[i], item=items[id]
        const b=action(item?.name || 'Пустая ячейка',()=>bag(u.id,i))
        b.disabled=!item
        if(item) {
          b.style.setProperty('--hue',tints[item.tier]); b.append(icon(item.icon)); b.title=item.name+' · '+item.info
        } else b.textContent='·'
        get('slots').append(b)
      }
    }
    const drop = field.battle.drops.find(d=>distance(u,d)<=4)
    const take=button('take')
    take.hidden=!drop
    if (drop) {
      take.textContent='Подобрать · '+items[drop.item].name
      take.onclick=()=>issue({type:'loot',hero:u.id,drop:drop.id})
    }
  }
  function refresh() {
    const all=owned()
    if (pending) {
      const hired=all.find(v=>v.role===pending)
      if (performance.now()>until || hired) pending=undefined
      if (hired?.hp) queueMicrotask(()=>{ if(!signal.aborted) {focus(hired.id);toast('Нажмите + над умением, чтобы его изучить. Q выберет всю армию.') } })
    }
    const key=all.map(v=>v.id).join() || 'empty'
    if (key!==previous) {
      previous=key
      get('hero-list').replaceChildren()
      all.forEach((u,i)=>{
        const b=action('К герою · '+stats[u.role].name,()=>jump(i))
        b.append(picture(field.icons[u.role]),label('span',''))
        get('hero-list').append(b)
      })
    }
    get('altar-extra').textContent=all.length?'Героев · '+all.length+' / 3':'Первый герой бесплатно'
    all.forEach((u,i)=>{
      const b=get('hero-list').children[i] as HTMLButtonElement
      const revival = u.hero!.revival
      b.classList.toggle('fallen',!u.hp)
      b.classList.toggle('active',field.selection.has(u.id))
      b.querySelector('span')!.textContent=u.hp ? ''+u.hero!.level+(u.hero!.points?' +':'') :
        revival ? Math.max(0,Math.ceil((revival-clock())/20))+' с' : 'Пал'
      b.title='F'+(i+1)+' · '+stats[u.role].name+(u.hp?' · '+u.hp+' здоровья':' · Возродить в алтаре')
    })
  }
  for (const [id,fn] of Object.entries({altar,'from-altar':altar,hunt,details,shop:()=>shop(selected()),'from-market':()=>shop()})) {
    button(id).addEventListener('click',fn,{signal})
  }
  return { refresh, display, jump }
}
