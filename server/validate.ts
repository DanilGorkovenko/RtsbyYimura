import { HALF_DEPTH, HALF_WIDTH } from '../shared/map.ts'
import { SQUAD_SIZE, type Action } from '../shared/protocol.ts'

export function validateAction(data: Record<string, unknown>): Action | null {
  const ids = data.ids
  if (!Array.isArray(ids) || !ids.length || ids.length > SQUAD_SIZE || !ids.every(Number.isSafeInteger)) {
    return null
  }
  if (data.type === 'stop') return { type: 'stop', ids }
  const target = data.target as Record<string, unknown> | undefined
  if (data.type !== 'move' || typeof data.queue !== 'boolean' || !target) return null
  const { x, z } = target
  if (typeof x !== 'number' || !Number.isFinite(x) || Math.abs(x) > HALF_WIDTH ||
      typeof z !== 'number' || !Number.isFinite(z) || Math.abs(z) > HALF_DEPTH) return null
  return { type: 'move', ids, target: { x, z }, queue: data.queue }
}
