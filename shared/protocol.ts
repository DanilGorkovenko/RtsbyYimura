import type units from './units.json'

export type Point = { x: number; z: number }
export type Side = 0 | 1
export type Role = keyof typeof units
export type Soldier = Point & { id: number; side: Side; role: Role }
export type Position = Point & { id: number; moving: boolean }
export type Action =
  | { type: 'move'; ids: number[]; target: Point; queue: boolean }
  | { type: 'stop'; ids: number[] }

export type ClientMessage =
  | { type: 'create' }
  | { type: 'join'; room: string; token?: string }
  | { type: 'leave' }
  | Action

export type Phase = 'waiting' | 'playing' | 'paused'
export type ServerMessage =
  | { type: 'welcome'; room: string; token: string; side: Side; roster: Soldier[] }
  | { type: 'phase'; phase: Phase; seconds: number }
  | { type: 'snapshot'; tick: number; units: Position[] }
  | { type: 'accepted'; target: Point }
  | { type: 'error'; message: string }
  | { type: 'closed'; message: string }

export const STEP_MS = 50
export const ROOM_FORMAT = /^[A-HJ-NP-Z2-9]{8}$/
export const SQUAD_SIZE = 6
export const UNIT_RADIUS = 0.46
export const TEAMS = ['Лазурная стража', 'Алый дозор'] as const
