import { HALF_DEPTH, HALF_WIDTH } from '../shared/map.ts'
import { plans, type Kind } from '../shared/economy.ts'
import { SQUAD_SIZE, type Action } from '../shared/protocol.ts'

const id = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0
export function validateAction(data: Record<string, unknown>): Action | null {
  const { type, ids, building, node, resource, kind, sell } = data
  if (id(building)) {
    if (type === 'cancel' || type === 'demolish' || type === 'train' || type === 'untrain') return { type, building }
    if (type === 'trade' && (sell === 'gold' || sell === 'wood')) return { type, building, sell }
  }
  if (!Array.isArray(ids) || !ids.length || ids.length > SQUAD_SIZE || !ids.every(id) || new Set(ids).size !== ids.length) return null
  if (type === 'stop') return { type, ids }
  if ((type === 'repair' || type === 'resume') && id(building)) return { type, ids, building }
  if (type === 'gather' && (resource === 'gold' || resource === 'wood') && (node === undefined || id(node))) {
    return { type, ids, resource, node }
  }
  const target = data.target as Record<string, unknown> | undefined
  if (!target) return null
  const { x, z } = target
  if (typeof x !== 'number' || !Number.isFinite(x) || Math.abs(x) > HALF_WIDTH ||
      typeof z !== 'number' || !Number.isFinite(z) || Math.abs(z) > HALF_DEPTH) return null
  if (type === 'build' && typeof kind === 'string' && Object.hasOwn(plans, kind)) return { type, ids, kind: kind as Kind, target: { x, z } }
  if (type === 'move' && typeof data.queue === 'boolean') return { type, ids, target: { x, z }, queue: data.queue }
  return null
}
