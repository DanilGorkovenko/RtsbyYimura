import type { Phase, Point, Side } from './protocol.ts'
import type { Checkpoint } from '../server/simulation.ts'

export type OnlineReply =
  | { closed: string }
  | {
      room: string
      side: Side
      phase: Phase
      seconds: number
      revision: number
      tick: number
      checkpoint?: Checkpoint
      accepted?: Point
      error?: string
    }
