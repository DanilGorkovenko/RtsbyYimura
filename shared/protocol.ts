import type { MapId } from './arenas.ts'
import type { Cargo, Economy, Job, Kind, Resource } from './economy.ts'
import type { Battle, Target, Vitals } from './combat.ts'
import type units from './units.json'

export type Point = { x: number; z: number }
export type Side = 0 | 1
export type Role = keyof typeof units
export type Faction = Side | 2
export type Soldier = Point & { id: number; side: Faction; role: Role }
export type Position = Soldier & Partial<Vitals> & { moving: boolean; job?: Job; cargo?: Cargo }
export type Action =
  | import('./rpg.ts').HeroAction
  | { type: 'move'; ids: number[]; target: Point; queue: boolean }
  | { type: 'stop' | 'hold' | 'summon'; ids: number[] }
  | { type: 'attack'; ids: number[]; enemy: Target; queue?: boolean }
  | { type: 'follow'; ids: number[]; ally: number; queue?: boolean }
  | { type: 'assault' | 'patrol'; ids: number[]; target: Point; queue?: boolean }
  | { type: 'gather'; ids: number[]; resource: Resource; node?: number }
  | { type: 'build'; ids: number[]; kind: Kind; target: Point }
  | { type: 'repair' | 'resume'; ids: number[]; building: number }
  | { type: 'cancel' | 'demolish' | 'untrain'; building: number }
  | { type: 'train'; building: number; role?: Role }
  | { type: 'trade'; building: number; sell: Resource }

export type Lobby = { players: number; ready: boolean }
export type LobbyCommand = { type: 'ready'; ready: boolean } | { type: 'launch' }
export type ClientMessage =
  | LobbyCommand
  | { type: 'create'; mapId?: MapId }
  | { type: 'join'; room: string; token?: string }
  | { type: 'leave' }
  | Action

export type Phase = 'waiting' | 'playing' | 'paused'
export type ServerMessage =
  | { type: 'welcome'; mapId: MapId; room: string; token: string; side: Side; roster: Soldier[] }
  | { type: 'phase'; phase: Phase; seconds: number; lobby?: Lobby }
  | { type: 'snapshot'; tick: number; units: Position[]; economy: Economy; battle: Battle }
  | { type: 'accepted'; target: Point }
  | { type: 'error'; message: string }
  | { type: 'closed'; message: string }

export const STEP_MS = 50
export const ROOM_FORMAT = /^[A-HJ-NP-Z2-9]{8}$/
export const SQUAD_SIZE = 100
export const UNIT_RADIUS = 0.46
export const TEAMS = ['Лазурная стража', 'Алый дозор'] as const
