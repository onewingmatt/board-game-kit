// Schadenfreude — authoritative contract (owned by the fast model).
// Each engine module imports ONLY from here; tsc --strict arbitrates shape.
export type Rng = () => number
export type Suit = 0 | 1 | 2 | 3
export interface Card { suit: Suit; rank: number }
export interface TrickPlay { playerId: string; card: Card }
export type Phase = 'trick' | 'hand_over' | 'game_over'
export interface SchadenfreudeState {
  players: string[]
  scores: Record<string, number> // running totals (game-start 0)
  piles: Record<string, Card[]> // collected score piles
  hands: Record<string, Card[]> // remaining hand cards
  currentTrick: TrickPlay[] // plays so far this trick
  lastTrick: { winnerId: string; plays: TrickPlay[] } | null // last COMPLETED trick + winner (kept for display)
  trickSuit: Suit | null // lead suit of the current trick
  trickLeader: string | null // leads the current/next trick
  activeIndex: number // index into players whose turn it is
  trickCount: number // tricks completed this hand
  handsPlayed: number // completed hands
  winnerId: string | null
  phase: Phase
  history: string[]
}

export const DECKSIZE = 40
export const SUITS: Suit[] = [0, 1, 2, 3]
export const RANKS: number[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
export const POINT_VALUES: Record<number, number> = {
  1: -3,
  2: -3,
  3: -3,
  4: 4,
  5: 5,
  6: 6,
  7: 7,
  8: 8,
  9: 9,
  10: 10,
}