import type { SchadenfreudeState, Rng, Card } from './types.js'
import { SUITS, RANKS, POINT_VALUES } from './types.js'

export function cardPoints(card: Card): number {
  return POINT_VALUES[card.rank]
}

export function buildDeck(): Card[] {
  const deck: Card[] = []
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      deck.push({ suit, rank })
    }
  }
  return deck
}

export function newGame(players: string[], rng: Rng): SchadenfreudeState {
  const deck = buildDeck()
  const shuffled = [...deck]
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]
  }
  const cardsPerPlayer = Math.floor(40 / players.length)
  const hands: Record<string, Card[]> = {}
  const piles: Record<string, Card[]> = {}
  const scores: Record<string, number> = {}
  let index = 0
  for (const p of players) {
    hands[p] = shuffled.slice(index, index + cardsPerPlayer)
    index += cardsPerPlayer
    piles[p] = []
    scores[p] = 0
  }
  const state: SchadenfreudeState = {
    players: [...players],
    scores,
    piles,
    hands,
    currentTrick: [],
    lastTrick: null,
    trickSuit: null,
    trickLeader: players[0],
    activeIndex: 0,
    trickCount: 0,
    handsPlayed: 0,
    winnerId: null,
    phase: 'trick',
    history: ['Game start'],
  }
  return state
}

export function dealNextHand(s: SchadenfreudeState, rng: Rng): SchadenfreudeState {
  if (s.phase !== 'hand_over') return s
  const deck = buildDeck()
  const shuffled = [...deck]
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]
  }
  const cardsPerPlayer = Math.floor(40 / s.players.length)
  const hands: Record<string, Card[]> = {}
  const piles: Record<string, Card[]> = {}
  let index = 0
  for (const p of s.players) {
    hands[p] = shuffled.slice(index, index + cardsPerPlayer)
    index += cardsPerPlayer
    piles[p] = []
  }
  return {
    ...s,
    hands,
    piles,
    currentTrick: [],
    lastTrick: null,
    trickSuit: null,
    trickLeader: s.players[0],
    activeIndex: 0,
    trickCount: 0,
    phase: 'trick',
    history: [...s.history, `Hand ${s.handsPlayed + 1} dealt`],
  }
}
