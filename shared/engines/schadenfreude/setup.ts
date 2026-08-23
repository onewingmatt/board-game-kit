import type { SchadenfreudeState, Rng, Card } from './types.js'
import { SUITS, SUIT_RANKS, WILD_RANKS, WILD } from './types.js'

export function cardPoints(card: Card): number {
  if (card.rank === 10 || card.rank === 0) return card.rank // wilds worth 0 and 10
  return card.rank
}

export function buildDeck(): Card[] {
  const deck: Card[] = []
  for (const suit of SUITS) {
    for (const rank of SUIT_RANKS) deck.push({ suit, rank })
  }
  for (const rank of WILD_RANKS) deck.push({ suit: WILD, rank }) // wild 0 and wild 10
  return deck
}

function shuffle<T>(arr: readonly T[], rng: Rng): T[] {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

// Deal evenly; any leftover cards are set aside face-down (out of the game).
function deal(players: string[], rng: Rng): { hands: Record<string, Card[]>; piles: Record<string, Card[]> } {
  const deck = shuffle(buildDeck(), rng)
  const cardsPerPlayer = Math.floor(deck.length / players.length)
  const hands: Record<string, Card[]> = {}
  const piles: Record<string, Card[]> = {}
  let index = 0
  for (const p of players) {
    hands[p] = deck.slice(index, index + cardsPerPlayer)
    index += cardsPerPlayer
    piles[p] = []
  }
  // leftover deck.length - index cards are set aside, never dealt
  return { hands, piles }
}

export function newGame(players: string[], rng: Rng): SchadenfreudeState {
  const { hands, piles } = deal(players, rng)
  const scores: Record<string, number> = {}
  for (const p of players) scores[p] = 0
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
  const { hands, piles } = deal(s.players, rng)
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