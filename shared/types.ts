// Shared types — imported by BOTH server and client so the wire contract
// can't drift. For a real game, extend these: Card, Board, Phase, etc.
// Everything the client renders and the server validates should be typed here.

export type Phase = 'LOBBY' | 'PLAYING' | 'GAME_OVER'

export interface Player {
  id: string
  name: string
  socketId: string | null   // null while disconnected, kept for reconnection
  isBot: boolean
  difficulty?: 'easy' | 'medium' | 'hard'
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

export type Suit = 0 | 1 | 2 | 3
export const WILD = 4 // sentinel suit for the wild 0 and wild 10 cards
export interface Card { suit: number; rank: number } // 0-3 real suits, 4 = wild

// Schadenfreude wire type: the REDACTED view each client receives. Hands are
// private — a socket only ever sees its OWN hand; piles/trick/scores are public
// (won cards lie open, that is the game's drama).
export interface SchadenfreudeView {
  players: string[]                       // seat order (player ids)
  scores: Record<string, number>
  piles: Record<string, Card[]>           // everyone's won piles (public)
  currentTrick: { playerId: string; card: Card }[]
  lastTrick: { winnerId: string; plays: { playerId: string; card: Card }[] } | null
  trickSuit: Suit | null
  trickLeader: string | null
  activeIndex: number
  trickCount: number
  handsPlayed: number
  winnerId: string | null
  phase: 'trick' | 'hand_over' | 'game_over'
  me: string                              // viewing player id
  hand: Card[]                            // ONLY this socket's hand
  history: string[]
}

// Socket event contract. Keep every event here so server handlers and
// client listeners both compile against one source of truth.
export interface ServerToClientEvents {
  'room:state': (room: Room) => void
  'player:joined': (player: Player, allPlayers: Player[]) => void
  'player:self': (data: { playerId: string; reconnectToken: string }) => void
  'error': (data: { message: string }) => void
  'game:state': (state: SchadenfreudeView) => void
  'game:over': (state: SchadenfreudeView) => void
}

export interface ClientToServerEvents {
  'room:create': (data: { playerName: string }) => void
  'room:join': (data: { code: string; playerName: string }) => void
  'room:leave': () => void
  'room:reconnect': (data: { token: string }) => void
  'room:add-bot': (data: { difficulty?: 'easy' | 'medium' | 'hard' }) => void
  'room:remove-bot': () => void
  'game:start': () => void
  'game:play-card': (card: Card) => void
  'game:restart': () => void
}