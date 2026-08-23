import { describe, it, expect } from 'vitest'
import { newGame, dealNextHand, scoreHand, playCard } from '../shared/engines/schadenfreude/index.js'
import type { SchadenfreudeState, Card } from '../shared/engines/schadenfreude/types.js'
import { buildDeck } from '../shared/engines/schadenfreude/setup.js'

const rngF = (seed: number) => () => {
  seed = (seed * 1103515245 + 12345) % 2147483648
  return seed / 2147483648
}

const key = (c: Card) => `${c.suit}:${c.rank}`

function counts(s: SchadenfreudeState): Map<string, number> {
  const m = new Map<string, number>()
  const add = (c: Card) => { const k = key(c); m.set(k, (m.get(k) ?? 0) + 1) }
  for (const p of s.players) {
    for (const c of s.hands[p]) add(c)
    for (const c of s.piles[p]) add(c)
  }
  for (const t of s.currentTrick) add(t.card)
  return m
}

function deckKeys(): Set<string> { return new Set(buildDeck().map(key)) }

function pick(s: SchadenfreudeState, pid: string): Card {
  const hand = s.hands[pid]
  const wild = (c: Card) => c.suit === 4
  if (s.trickSuit !== null) {
    const holds = hand.some((c) => !wild(c) && c.suit === s.trickSuit)
    if (holds) return hand.filter((c) => !wild(c) && c.suit === s.trickSuit)[0]
  }
  return hand[0]
}

function playToEnd(playerCount: number, actions = 4000) {
  const players = Array.from({ length: playerCount }, (_, i) => `p${i}`)
  const rng = rngF(42)
  let s = newGame(players, rng)
  const handsAudited: Map<string, number>[] = []
  let guard = actions
  while (s.phase !== 'game_over' && guard-- > 0) {
    if (s.phase === 'trick' && s.trickCount === 0 && s.currentTrick.length === 0) {
      handsAudited.push(counts(s))
    }
    const actor = s.players[s.activeIndex]
    const card = pick(s, actor)
    let next = playCard(s, actor, card)
    if (next === s) break
    if (next.phase === 'hand_over') {
      const scored = scoreHand(next)
      next = scored.phase === 'game_over' ? scored : dealNextHand(scored, rng)
    }
    s = next
  }
  return { s, handsAudited }
}

describe('Schadenfreude full-deck integrity (50 cards)', () => {
  for (const n of [3, 4, 5]) {
    it(`no card is lost or duplicated across an entire ${n}-player game`, () => {
      const { s, handsAudited } = playToEnd(n)
      expect(s.phase).toBe('game_over')
      const deck = deckKeys()
      for (const handCounts of handsAudited) {
        for (const [k, cnt] of handCounts) {
          expect(cnt).toBe(1) // nothing duplicated within the table at deal time
          expect(deck.has(k)).toBe(true) // and it came from the real deck
        }
        const per = Math.floor(50 / n)
        // every dealt card is on the table (hands only at deal, piles empty)
        expect(handCounts.size).toBe(per * n)
      }
      // across the whole game the same physical card never appears twice
      for (const cnt of counts(s).values()) expect(cnt).toBeLessThanOrEqual(1)
    })
  }

  it('hand sizes always equal floor(50/n) with leftovers set aside', () => {
    for (const n of [3, 4, 5]) {
      const s = newGame(Array.from({ length: n }, (_, i) => `p${i}`), rngF(n))
      for (const p of s.players) expect(s.hands[p].length).toBe(Math.floor(50 / n))
    }
  })
})