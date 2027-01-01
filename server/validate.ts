import { isHero, items, type Item } from '../shared/rpg.ts'
import { arena, mercenaries, type Mercenary, type MapId } from '../shared/arenas.ts'
import { plans, type Kind } from '../shared/economy.ts'
import { SQUAD_SIZE, type Action, type Role } from '../shared/protocol.ts'
import stats from '../shared/units.json' with { type: 'json' }

const id = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0
export function validateAction(data: Record<string, unknown>, mapId: MapId = 'ford'): Action | null {
  const {width:HALF_WIDTH, depth:HALF_DEPTH} = arena(mapId)
  const { type, ids, building, node, resource, kind, sell, role, ally } = data
  const { hero, slot, recipient, item, drop } = data
  if (type === 'hireHero' && isHero(role)) return { type, role }
  if (id(hero)) {
    if (type === 'contract' && typeof role === 'string' && Object.hasOwn(mercenaries, role)) return { type, hero, role: role as Mercenary }
    if (type === 'revive') return { type, hero }
    if (type === 'loot' && id(drop)) return { type, hero, drop }
    if (type === 'buy' && typeof item === 'string' && Object.hasOwn(items, item)) return { type, hero, item: item as Item }
    if (id(slot) && slot < 6) {
      if (type === 'give' && id(recipient)) return { type, hero, slot, recipient }
      if (type === 'use' || type === 'sell' || type === 'drop') return { type, hero, slot }
      if (slot < 4 && (type === 'learn' || type === 'cast')) {
        if (data.target === undefined) return { type, hero, slot }
        if (!data.target || typeof data.target !== 'object') return null
        const { x, z } = data.target as Record<string, unknown>
        if (typeof x === 'number' && Math.abs(x) <= HALF_WIDTH && typeof z === 'number' && Math.abs(z) <= HALF_DEPTH)
          return { type, hero, slot, target: { x, z } }
      }
    }
    return null
  }
  if (id(building)) {
    if (type === 'cancel' || type === 'demolish' || type === 'untrain') return { type, building }
    if (type === 'train' && (role === undefined || typeof role === 'string' && Object.hasOwn(stats, role))) {
      return { type, building, role: role as Role | undefined }
    }
    if (type === 'trade' && (sell === 'gold' || sell === 'wood')) return { type, building, sell }
  }
  if (!Array.isArray(ids) || !ids.length || ids.length > SQUAD_SIZE || !ids.every(id) || new Set(ids).size !== ids.length) return null
  if (type === 'stop' || type === 'hold' || type === 'summon') return { type, ids }
  if ((type === 'repair' || type === 'resume') && id(building)) return { type, ids, building }
  if (type === 'gather' && (resource === 'gold' || resource === 'wood') && (node === undefined || id(node))) {
    return { type, ids, resource, node }
  }
  const queue = data.queue === true
  if (data.queue !== undefined && typeof data.queue !== 'boolean') return null
  const foe = data.enemy as Record<string, unknown> | undefined
  if (type === 'attack' && foe && (foe.type === 'unit' || foe.type === 'building') && id(foe.id)) {
    return { type, ids, enemy: { type: foe.type, id: foe.id }, queue }
  }
  if (type === 'follow' && id(ally)) return { type, ids, ally, queue }
  const target = data.target as Record<string, unknown> | undefined
  if (!target) return null
  const { x, z } = target
  if (typeof x !== 'number' || !Number.isFinite(x) || Math.abs(x) > HALF_WIDTH ||
      typeof z !== 'number' || !Number.isFinite(z) || Math.abs(z) > HALF_DEPTH) return null
  if (type === 'build' && typeof kind === 'string' && Object.hasOwn(plans, kind)) return { type, ids, kind: kind as Kind, target: { x, z } }
  if (type === 'assault' || type === 'patrol' || (type === 'move' && typeof data.queue === 'boolean')) return { type, ids, target: { x, z }, queue }
  return null
}
