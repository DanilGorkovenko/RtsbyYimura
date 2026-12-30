import { HALF_DEPTH, HALF_WIDTH } from '../shared/map.ts'
import { plans, type Kind } from '../shared/economy.ts'
import { SQUAD_SIZE, type Action, type Role } from '../shared/protocol.ts'
import stats from '../shared/units.json' with { type: 'json' }

const id = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0
export function validateAction(data: Record<string, unknown>): Action | null {
  const { type, ids, building, node, resource, kind, sell, role, ally } = data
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
