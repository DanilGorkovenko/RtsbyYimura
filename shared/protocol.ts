import type { Cargo, Economy, Job, Kind, Resource } from './economy.ts'
import type units from './units.json'

export type Point = { x: number; z: number }
export type Side = 0 | 1
export type Role = keyof typeof units
export type Soldier = Point & { id: number; side: Side; role: Role }
export type Position = Soldier & { moving: boolean; job?: Job; cargo?: Cargo }
export type Action =
  | { type: 'move'; ids: number[]; target: Point; queue: boolean }
  | { type: 'stop'; ids: number[] }
  | { type: 'gather'; ids: number[]; resource: Resource; node?: number }
  | { type: 'build'; ids: number[]; kind: Kind; target: Point }
  | { type: 'repair' | 'resume'; ids: number[]; building: number }
  | { type: 'cancel' | 'demolish' | 'train' | 'untrain'; building: number }
  | { type: 'trade'; building: number; sell: Resource }

export type ClientMessage =
  | { type: 'create' }
  | { type: 'join'; room: string; token?: string }
  | { type: 'leave' }
  | Action

export type Phase = 'waiting' | 'playing' | 'paused'
export type ServerMessage =
  | { type: 'welcome'; room: string; token: string; side: Side; roster: Soldier[] }
  | { type: 'phase'; phase: Phase; seconds: number }
  | { type: 'snapshot'; tick: number; units: Position[]; economy: Economy }
  | { type: 'accepted'; target: Point }
  | { type: 'error'; message: string }
  | { type: 'closed'; message: string }

export const STEP_MS = 50
export const ROOM_FORMAT = /^[A-HJ-NP-Z2-9]{8}$/
export const SQUAD_SIZE = 100
export const UNIT_RADIUS = 0.46
export const TEAMS = ['Лазурная стража', 'Алый дозор'] as const
