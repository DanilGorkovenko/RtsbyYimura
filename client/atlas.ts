import { arena, mapIds, type Arena, type MapId } from '../shared/arenas.ts'
import { randomSource } from '../shared/map.ts'
import { campColor, camps, type Monster } from '../shared/rpg.ts'

// Render the same river profile, forest obstacles and points of interest used
// in the simulation. All room members preview the server's saved choice.
export function drawChart(canvas: HTMLCanvasElement, m:Arena, small=false) {
  const c = canvas.getContext('2d')!
  const w=canvas.width, h=canvas.height, sx=w/(2*m.width), sy=h/(2*m.depth)
  const px=(x:number)=>w/2+x*sx, pz=(z:number)=>h/2+z*sy
  const k=w/720, random=randomSource(m.seed)
  const field=c.createRadialGradient(w*.45,h*.52,0,w*.48,h*.5,w*.61)
  field.addColorStop(0,m.palette[1])
  field.addColorStop(1,m.palette[2])
  c.fillStyle=field
  c.fillRect(0,0,w,h)
  function disc(x:number,y:number,r:number,color:string) {
    c.fillStyle=color; c.beginPath(); c.arc(x,y,r,0,Math.PI*2); c.fill()
  }
  for(let i=0;i<780;i++) disc(random()*w,random()*h,(2+random()*18)*k,i%2?'#f8df970c':'#15253108')
  if(m.id==='ash') {
    for(let n=0;n<4;n++) {
      c.fillStyle='#ffcf8f30'; c.strokeStyle='#83443b99'; c.lineWidth=1.7*k
      c.beginPath(); c.ellipse(w/2,h/2,(12-n)*sx,(7-n)*sy,0,0,Math.PI*2); c.stroke(); c.fill()
    }
  }
  c.lineCap='round'
  for (const lane of m.lanes) {
    const a=px(-m.base), b=px(m.base), y=pz(lane)
    c.beginPath(); c.moveTo(a,h/2)
    c.bezierCurveTo(a+13*sx,h/2,w/2-14*sx,y,w/2-4*sx,y)
    c.lineTo(w/2+4*sx,y)
    c.bezierCurveTo(w/2+14*sx,y,b-13*sx,h/2,b,h/2)
    c.strokeStyle='#66442644'; c.lineWidth=12*k; c.stroke()
    c.strokeStyle=m.palette[3]; c.lineWidth=8*k; c.stroke()
  }
  for(let i=0;i<h;i++) {
    const z=i/sy-m.depth, r=m.water(z)*sx, x=px(m.channel(z))
    if (!r) continue
    c.fillStyle='#c7bc7d'; c.fillRect(x-r-4*k,i,2*r+8*k,1)
    c.fillStyle='#8fd7c5'; c.fillRect(x-r-1.5*k,i,2*r+3*k,1)
    c.fillStyle=m.palette[4]; c.fillRect(x-r,i,2*r,1)
    c.fillStyle='#10365454'; c.fillRect(x-r*0.73,i,1.46*r,1)
    if(i%6===0) { c.fillStyle='#c2ffee55'; c.fillRect(x+(random()-.5)*r*1.5,i,5*k,1) }
  }
  for (const z of m.bridges) {
    const r=4.5*sx, y=pz(z)
    c.fillStyle='#4a2e21'; c.fillRect(w/2-r,y-1.96*sy,2*r,3.92*sy)
    c.fillStyle='#e6be76'
    for(let i=0;i<10;i++) c.fillRect(w/2-r+(i+.1)*r/5,y-1.56*sy,r*0.82/5,3.12*sy)
  }
  for (const p of m.props) {
    if (p.type==='mine'||p.type==='keep'||p.type==='post') continue
    const x=px(p.x), y=pz(p.z), r=p.radius*sx*1.12
    const rock=p.type==='rock'
    disc(x+1.4*k,y+2*k,r+0.9*k,'#0d21267d')
    disc(x,y,r,rock?'#575562':m.palette[5])
    disc(x-k,y-1.6*k,r*.8,rock?'#979092':p.type==='pine'?m.palette[0]:m.palette[1])
    disc(x-1.7*k,y-2.2*k,r*.5,'#fff4bf25')
  }
  c.save(); c.scale(k,k)
  for (const p of m.props) {
    const x=px(p.x)/k, y=pz(p.z)/k
    if(p.type==='keep') {
      c.save(); c.translate(x,y); if(small) c.scale(1.7,1.7)
      disc(0,2,23,'#0b162bb0'); disc(0,0,22,'#f9d58a'); disc(0,0,19,p.x<0?'#224cbd':'#b32e31')
      c.fillStyle='#fff2c9'; c.fillRect(-10,-4,20,13)
      for (let i=-10;i<=10;i+=8) c.fillRect(i,-10,4,8)
      c.fillStyle='#162638'; c.fillRect(-3,1,6,8); c.restore()
    } else if(p.type==='mine') {
      c.save(); c.translate(x,y); c.rotate(Math.PI/4)
      c.fillStyle='#593912'; c.fillRect(-9,-9,18,18)
      c.fillStyle='#ffd054'; c.fillRect(-6.8,-6.8,13.6,13.6)
      c.fillStyle='#fff0ad'; c.fillRect(-6,-6,9,4); c.restore()
    } else if (p.type==='post') {
      disc(x,y,13,'#0e3a41')
      c.fillStyle='#89fff0'; c.beginPath(); c.moveTo(x-9,y+6); c.lineTo(x,y-9)
      c.lineTo(x+9,y+6); c.lineTo(x+3,y+6); c.lineTo(x,y); c.lineTo(x-3,y+6); c.fill()
    }
  }
  if(!small) for (const role of Object.keys(camps) as Monster[]) for(const sign of [-1,1]) {
    const p=m.guard(role), t=camps[role].tier, x=px(p.x*sign)/k, y=pz(p.z*sign)/k
    disc(x,y,t===3?11:8,'#25252a'); disc(x,y,t===3?8.5:5.7,campColor[t])
    if(t===3) disc(x,y,3.4,'#49324f')
  }
  c.restore()
}

const el = (id:string)=>document.getElementById(id)!
const size = (m:Arena)=>m.width*2+' × '+m.depth*2
export function atlas(create:(id:MapId)=>void, train:(id:MapId)=>void) {
  const dialog = el('atlas') as HTMLDialogElement
  const list=el('atlas-list'), confirm=el('atlas-ok')
  const buttons = new Map<MapId,HTMLButtonElement>()
  let current:MapId='pines', practice=false
  function select(id:MapId) {
    current=id
    for(const [key,b] of buttons) b.setAttribute('aria-pressed',String(id===key))
    const m=arena(id)
    drawChart(el('atlas-preview') as HTMLCanvasElement,m)
    el('atlas-title').textContent=m.name
    el('atlas-summary').textContent=size(m)+'　·　Шахты '+m.mines.length*2+'　·　Мосты '+m.bridges.length
    el('atlas-tip').textContent=m.tip
    el('atlas-posts').hidden=!m.posts.length
    el('atlas-route').textContent=m.style
  }
  function open(training:boolean) {
    if (!buttons.size) for (const id of mapIds) {
      const m=arena(id)
      const b=document.createElement('button'), icon=document.createElement('canvas')
      icon.width=190; icon.height=120; drawChart(icon,m,true)
      b.type='button'; b.setAttribute('aria-label',m.name)
      const label=document.createElement('span'), title=document.createElement('b'), desc=document.createElement('small')
      title.textContent=m.name
      desc.textContent=id==='ford'?'Для тестов · '+size(m):m.style
      label.append(title,desc); b.append(icon,label)
      b.onclick=()=>select(id)
      list.append(b); buttons.set(id,b)
    }
    practice=training
    el('atlas-mode').textContent=training?'Тренировка':'Сетевая игра　◆　1 × 1'
    el('atlas-action').textContent=training?'Начать тренировку':'Открыть лобби'
    select(current)
    dialog.showModal()
    dialog.scrollTop=0
    buttons.get(current)?.focus({preventScroll:true})
  }
  confirm.onclick=()=>{dialog.close(); (practice?train:create)(current)}
  el('create').onclick=()=>open(false)
  el('practice').onclick=()=>open(true)
}
