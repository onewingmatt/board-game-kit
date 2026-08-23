// Schadenfreude — authoritative contract (owned by the fast model).
// Each engine module imports ONLY from here; tsc --strict arbitrates shape.
export type Rng = () => number
export type Suit = 0 | 1 | 2 | 3
export const WILD = 4 // sentinel suit for the wild 0 and wild 10 cards
export interface Card { suit: number; rank: number } // suit 0-3 real, 4 = wild
export interface TrickPlay { playerId: string; card: Card }
export type Phase = 'trick' | 'hand_over' | 'game_over'
export interface SchadenfreudeState {
  players: string[]
  scores: Record<string, number> // running totals (game-start 0)
  piles: Record<string, Card[]> // collected score piles
  hands: Record<string, Card[]> // remaining hand cards
  currentTrick: TrickPlay[] // plays so far this trick
  lastTrick: { winnerId: string; plays: TrickPlay[] } | null // last COMPLETED trick + winner (kept for display)
  trickSuit: Suit | null // lead suit of the current trick (null until a non-wild leads)
  trickLeader: string | null // leads the current/next trick
  activeIndex: number // index into players whose turn it is
  trickCount: number // tricks completed this hand
  handsPlayed: number // completed hands
  winnerId: string | null
  phase: Phase
  history: string[]
}

export const SUITS: Suit[] = [0, 1, 2, 3]
// 12 cards per real suit: three negatives + 1-9
export const SUIT_RANKS: number[] = [-3, -2, -1, 1, 2, 3, 4, 5, 6, 7, 8, 9]
// the two wild cards: a 0 and a 10 (single cards, no fixed suit)
export const WILD_RANKS: number[] = [0, 10]
// point value = face value
export const POINT_VALUES: Record<number, number> = {
  '-3': -3, '-2': -2, '-1': -1, 0: 0,
  1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9, 10: 10,
}

export const DECKSIZE = SUITS.length * SUIT_RANKS.length + WILD_RANKS.length // 50

export function isWild(c: Card): boolean { return c.suit === WILD }