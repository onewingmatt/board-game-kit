// Shared types — imported by BOTH server and client so the wire contract
// can't drift. For a real game, extend these: Card, Board, Phase, etc.
// Everything the client renders and the server validates should be typed here.

export type Phase = 'LOBBY' | 'PLAYING' | 'GAME_OVER'

export interface Player {
  id: string
  name: string
  socketId: string | null   // null while disconnected, kept for reconnection
  isBot: boolean
  disconnected: boolean
  reconnectToken: string
}

export interface Room {
  code: string
  players: Player[]
  phase: Phase
  createdAt: number
  minPlayers: number
  // game state lives here once started; typed as unknown so the demo engine
  // can own its shape (see shared/engine.ts) without importing it cyclically
  game: unknown | null
}

export interface GameState {
  players: { id: string; name: string; score: number }[]
  currentPlayerIndex: number
  turnCount: number
  log: GameLogEntry[]
  phase: Phase
  winnerId: string | null
}

export interface GameLogEntry {
  ts: number          // stamped ENGINE-side, not client-side (reconnect-safe)
  text: string
}

// Socket event contract. Keep every event here so server handlers and
// client listeners both compile against one source of truth.
export interface ServerToClientEvents {
  'room:state': (room: Room) => void
  'player:joined': (player: Player, allPlayers: Player[]) => void
  'player:self': (data: { playerId: string; reconnectToken: string }) => void
  'error': (data: { message: string }) => void
  'game:state': (state: GameState) => void
  'game:over': (state: GameState) => void
}

export interface ClientToServerEvents {
  'room:create': (data: { playerName: string }) => void
  'room:join': (data: { code: string; playerName: string }) => void
  'room:leave': () => void
  'room:reconnect': (data: { token: string }) => void
  'game:start': () => void
  'game:end-turn': () => void
  'game:restart': () => void
}