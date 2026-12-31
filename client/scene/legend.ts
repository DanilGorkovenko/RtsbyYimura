import { heroes, type Champion, type Monster } from '../../shared/rpg.ts'
import type { Faction } from '../../shared/protocol.ts'
import { Shapes, banners, steel, gold, iron } from './shapes.ts'

export function championModel(role: Champion, side: Faction) {
  const m = new Shapes(), accent = heroes[role].color, team = banners[side]
  const robe = ['tempest','binder','oracle','herald'].includes(role)
  const helm = role === 'bastion' || role === 'blade'
  const mask = role === 'shade' || helm
  m.pillar([0,0.94,-0.05],0.4,robe ? 0.64 : 0.49,robe ? 1.46 : 0.97,team.main)
  m.box([0,1.12,-0.41],[1.08,1.48,0.18],team.dark,[0.28,0,0])
  m.pillar([0,0.87,0],0.51,0.5,0.135,gold)
  m.rock([0,1.26,0.07],[0.56,0.48,0.44],helm ? steel : team.dark)
  m.rock([0,1.36,0.48],[0.17,0.21,0.09],accent,[0,0,0],true)
  m.rock([0,1.99,0],[0.51,0.53,0.49],helm ? steel : role === 'shade' ? '#332444' : accent)
  m.rock([0,1.9,0.25],[0.4,0.39,0.36],mask ? iron : '#e6a679')
  m.pillar([0,2.2,0],0.54,0.53,0.14,role === 'shade' ? team.main : gold)
  m.rock([0,2.19,0.52],[0.12,0.17,0.07],accent,[0,0,0],true)
  for (const d of [-1,1]) {
    m.box([d*0.16,1.96,0.586],[0.11,0.075,0.06],mask ? accent : '#272334')
    m.rock([d*0.51,1.46,0],[0.31,0.24,0.42],gold)
    m.rock([d*0.55,1.54,0.01],[0.33,0.19,0.43],team.main)
    m.box([d*0.59,1.16,0.22],[0.25,0.48,0.48],helm ? iron : team.dark,[-0.44,0,0])
    if (robe) m.rock([d*0.43,1.72,-0.09],[0.18,0.59,0.32],accent,[0.36,0,0])
    if (role === 'binder' || role === 'bastion' || role === 'oracle') {
      m.pillar([d*0.44,2.45,-0.04],0,0.17,0.66,role === 'binder' ? '#7d5033' : gold,5,[-0.25,0,-d*0.53])
    }
    if (role === 'shade') {
      m.pillar([d*0.74,1.43,0.81],0,0.13,1.5,accent,5,[0.98,0,-d*0.44])
    }
  }
  if (role === 'tempest') {
    m.pillar([0,2.29,0],0.74,0.8,0.15,team.main)
    m.pillar([0,2.7,-0.16],0,0.56,1.04,team.dark,7,[-0.38,0,0])
    m.pillar([0,2.44,-0.08],0.44,0.5,0.14,accent)
  }
  if (role === 'blade' || role === 'bastion') {
    m.rock([0,2.54,-0.15],[0.14,0.27,0.6],accent,[-0.28,0,0])
    m.box([0.79,1.68,0.74],[0.25,1.82,0.14],steel,[0.46,0,-0.27])
    m.box([0.66,1.26,0.57],[0.7,0.14,0.16],gold,[0.45,0,-0.27])
    m.pillar([1.07,2.62,1.22],0,0.175,0.48,accent,4,[0.46,0,-0.27])
    if (role === 'bastion') {
      m.pillar([-0.54,1.12,0.72],0.66,0.61,0.21,gold,6,[1.57,0,0])
      m.pillar([-0.54,1.12,0.85],0.53,0.49,0.12,team.main,6,[1.57,0,0])
      m.rock([-0.54,1.12,0.96],[0.23,0.34,0.14],accent,[0,0,0],true)
    }
  }
  if (role === 'ranger') {
    m.rock([-0.35,2.49,-0.24],[0.12,0.48,0.22],team.light,[-0.49,0,0.52])
    for (const d of [-1,1]) m.box([0.61,1.41+d*0.55,0.46],[0.12,1.25,0.16],gold,[-d*0.5,0,0.22])
    m.box([0.61,1.41,0.12],[0.034,2.05,0.034],steel,[0,0,0.22])
  }
  if (robe) {
    m.box([0.73,1.42,0.43],[0.13,2.52,0.14],gold,[0,0,-0.1])
    m.rock([0.86,2.67,0.43],[0.31,0.52,0.31],accent,[0,0,0],true)
    if (role === 'herald') m.box([1.15,2.13,0.32],[0.74,0.75,0.12],team.main,[0.17,0.18,-0.1])
    if (role === 'oracle') m.box([0.86,2.67,0.46],[0.84,0.15,0.14],steel)
  }
  return m.mesh()
}

export function monsterModel(role: Monster) {
  const m = new Shapes()
  if (role === 'wolf' || role === 'wyrm') {
    const dragon = role === 'wyrm', coat = dragon ? '#522c62' : '#79899c'
    m.rock([0,0.86,0],[0.48,0.47,0.94],coat)
    m.rock([0,1.22,0.61],[0.51,0.53,0.54],coat)
    m.rock([0,1.02,1.06],[0.33,0.25,0.43],dragon ? '#af4557' : '#c4bab0')
    m.rock([0,1.12,1.38],[0.19,0.11,0.12],iron)
    m.rock([0,0.9,-1.04],[0.26,0.22,0.62],coat,[0.52,0,0])
    for (const d of [-1,1]) {
      m.pillar([0.32*d,1.67,0.37],0,0.21,0.62,dragon ? gold : '#494b62',5,[-0.48,0,-d*0.41])
      m.rock([d*0.27,1.33,1.03],[0.11,0.085,0.07],dragon ? '#ff7686' : '#ffee69')
      m.pillar([0.22*d,0.88,1.22],0,0.085,0.26,steel,5,[Math.PI,0,0])
      for (const z of [-0.55,0.5]) m.box([d*0.28,0.38,z],[0.22,0.77,0.23],coat)
      if (dragon) {
        m.rock([0.99*d,1.48,-0.21],[1.06,0.13,0.88],'#9e3862',[0.27,d*0.05,d*0.74],true)
        m.box([0.98*d,1.6,0],[1.95,0.13,0.18],gold,[0,0,d*0.74])
        for (let j=0;j<3;j++) m.rock([d*(0.75+j*0.34),1.2+j*0.3,-0.58],[0.38,0.12,0.81],'#73366e',[0.37,d*-0.4,d*0.68],true)
      }
    }
  } else {
    const stone = role === 'sentinel', skin = stone ? '#40425c' : '#7a9d70', hue = stone ? '#fe7546' : '#f6ce7a'
    m.rock([0,1.17,0],[0.86,0.87,0.62],skin)
    m.pillar([0,0.87,0],0.74,0.7,0.28,iron)
    m.rock([0,1.99,0.16],[0.51,0.54,0.49],skin)
    m.rock([0,1.34,0.57],[0.28,0.4,0.1],hue,[0,0,0],true)
    for(const d of [-1,1]) {
      m.rock([0.21*d,2.02,0.58],[0.12,0.066,0.09],hue)
      m.rock([0.76*d,1.42,0],[0.49,0.45,0.53],skin)
      m.rock([0.93*d,0.87,0.31],[0.37,0.48,0.44],skin)
      m.box([0.33*d,0.37,0],[0.46,0.72,0.54],skin)
      m.pillar([0.76*d,1.94,0],0,0.23,0.75,hue,5,[0,0,-d*0.42])
    }
    if(!stone) m.box([1.05,1.35,0.74],[0.3,2.04,0.34],'#673925',[0.5,0,-0.3])
  }
  return m.mesh()
}
