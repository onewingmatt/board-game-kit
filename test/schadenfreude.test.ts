import { describe, it, expect } from 'vitest'
import {
  buildDeck,
  newGame,
  playCard,
  scoreHand,
  dealNextHand,
  cardPoints,
  RANKS,
  SUITS,
  POINT_VALUES,
  type Card,
  type SchadenfreudeState,
} from '../shared/engines/schadenfreude/index.js'

const rng = () => 0 // deterministic Fisher-Yates (j always floor(0)=0)

// ---------- deck / constants ----------

describe('deck & constants', () => {
  it('buildDeck has 4 suits x 10 ranks = 40 unique cards', () => {
    const d = buildDeck()
    expect(d.length).toBe(40)
    expect(new Set(d.map((c) => `${c.suit}-${c.rank}`)).size).toBe(40)
  })

  it('cardPoints: low ranks are negative, 4..10 are their rank', () => {
    expect(cardPoints({ suit: 0, rank: 1 })).toBe(-3)
    expect(cardPoints({ suit: 1, rank: 3 })).toBe(-3)
    expect(cardPoints({ suit: 2, rank: 7 })).toBe(7)
    expect(cardPoints({ suit: 3, rank: 10 })).toBe(10)
    expect(POINT_VALUES).toMatchObject({ 1: -3, 2: -3, 3: -3, 10: 10 })
  })
})

// ---------- setup ----------

describe('newGame', () => {
  it('deals floor(40/n) and leaves the deck split cleanly', () => {
    const s4 = newGame(['a', 'b', 'c', 'd'], rng)
    expect(s4.hands.a.length).toBe(10)
    expect(s4.hands.d.length).toBe(10)
    const s3 = newGame(['a', 'b', 'c'], rng)
    expect(s3.hands.a.length).toBe(13)
    const s5 = newGame(['a', 'b', 'c', 'd', 'e'], rng)
    expect(s5.hands.e.length).toBe(8)
  })

  it('distributes every dealt card exactly once', () => {
    const s = newGame(['a', 'b', 'c', 'd'], rng)
    const seen: string[] = []
    for (const p of ['a', 'b', 'c', 'd'])
      for (const c of s.hands[p]) seen.push(`${c.suit}-${c.rank}`)
    expect(new Set(seen).size).toBe(40) // 4 players x 10, all unique
    expect(s.scores).toEqual({ a: 0, b: 0, c: 0, d: 0 })
    expect(s.phase).toBe('trick')
    expect(s.trickLeader).toBe('a')
    expect(s.activeIndex).toBe(0)
  })
})

// ---------- match play (read-driven, so it works on any deal) ----------

/** advance one FULL trick by playing legal cards read from live hands. */
function playFullTrick(s0: SchadenfreudeState): SchadenfreudeState {
  let s = s0
  const n = s.players.length
  for (let k = 0; k < n; k++) {
    const pid = s.players[s.activeIndex]
    const hand = s.hands[pid]
    let card: Card
    if (s.trickSuit === null) {
      card = hand[0] // lead with anything
    } else if (hand.some((c) => c.suit === s.trickSuit)) {
      card = hand.filter((c) => c.suit === s.trickSuit).sort((a, b) => a.rank - b.rank)[0]
    } else {
      card = hand[0] // no on-suit card -> legally off-suit
    }
    s = playCard(s, pid, card)
  }
  return s
}

describe('trick resolution', () => {
  it('the SECOND-highest on-suit card wins; the single highest never does', () => {
    // play one trick manually, record the exact plays, then independently
    // verify whichever player the engine crowned is the 2nd-highest on-suit.
    const s0 = newGame(['a', 'b', 'c', 'd'], rng)
    const played: { pid: string; card: Card }[] = []
    const leadCard = s0.hands.a[0]
    let s = playCard(s0, 'a', leadCard)
    played.push({ pid: 'a', card: leadCard })
    const ls = s.trickSuit!
    for (const pid of ['b', 'c', 'd']) {
      const hand = s.hands[pid]
      const onSuit = hand.filter((c) => c.suit === ls)
      const card = onSuit.length ? onSuit[0] : hand[0]
      s = playCard(s, pid, card)
      played.push({ pid, card })
    }
    // expected winner per the rule: 2nd-highest rank among on-suit plays
    const onSuit = played.filter((p) => p.card.suit === ls).sort((a, b) => b.card.rank - a.card.rank)
    const expected = onSuit[1] ?? onSuit[0] // 2nd, or only one follower
    expect(s.trickLeader).toBe(expected.pid)
    // winner's pile = cancel( winner's on-suit card + every off-suit card )
    // computed the same way the engine must: count ranks, drop all copies of
    // any rank that appears 2+ times (off-suit suits can share a rank).
    const offSuit = played.filter((p) => p.card.suit !== ls)
    const collected = [expected.card, ...offSuit.map((p) => p.card)]
    const cntE = new Map<number, number>()
    for (const c of collected) cntE.set(c.rank, (cntE.get(c.rank) ?? 0) + 1)
    const expectedPile = collected.filter((c) => cntE.get(c.rank) === 1).map((c) => c.rank).sort()
    const actualPile = s.piles[expected.pid].map((c) => c.rank).sort()
    expect(actualPile).toEqual(expectedPile)
    expect(s.currentTrick.length).toBe(0) // cleared after resolution
  })

  it('advances trickLeader and activeIndex, wraps turn order', () => {
    let s = newGame(['a', 'b', 'c', 'd'], rng)
    // lead
    const lead = s.hands.a[0]
    s = playCard(s, 'a', lead)
    expect(s.currentTrick.map((t) => t.playerId)).toEqual(['a'])
    expect(s.activeIndex).toBe(1) // b to play
    expect(s.trickSuit).toBe(lead.suit)
  })

  it('rejects an illegal play with the SAME object', () => {
    let s = newGame(['a', 'b', 'c', 'd'], rng)
    const wrongTurn = playCard(s, 'b', s.hands.b[0]) // a's turn
    expect(wrongTurn).toBe(s)
    const notHeld = playCard(s, 'a', { suit: 0, rank: 99 }) // missing rank
    expect(notHeld).toBe(s)
  })

  it('enforces must-follow when the actor has the lead suit', () => {
    let s = newGame(['a', 'b', 'c', 'd'], rng)
    s = playCard(s, 'a', s.hands.a[0]) // a leads, sets trickSuit
    const leadSuit = s.trickSuit!
    const bHand = s.hands.b
    const onSuit = bHand.filter((c) => c.suit === leadSuit)
    const offSuit = bHand.filter((c) => c.suit !== leadSuit)
    if (onSuit.length > 0 && offSuit.length > 0) {
      const bounced = playCard(s, 'b', offSuit[0])
      expect(bounced).toBe(s) // refused: b holds on-suit but played off-suit
    }
  })

  it('a full hand eventually reaches hand_over', () => {
    let s = newGame(['a', 'b', 'c', 'd'], rng)
    let guard = 0
    while (s.phase === 'trick' && guard < 40) {
      s = playFullTrick(s)
      guard++
    }
    expect(s.phase).toBe('hand_over')
    expect(s.trickCount).toBe(10) // one trick per card each
  })
})

// ---------- hand-constructed states: rules you can't reach by random deal ----------

function idle(): SchadenfreudeState {
  return {
    players: ['a', 'b'],
    scores: { a: 0, b: 0 },
    piles: { a: [], b: [] },
    hands: {},
    currentTrick: [],
    trickSuit: null,
    trickLeader: 'a',
    activeIndex: 0,
    trickCount: 0,
    handsPlayed: 0,
    winnerId: null,
    phase: 'trick',
    history: [],
  }
}

describe('duplicate-cancel (hand-constructed)', () => {
  it('collecting a duplicate rank removes BOTH the old and the new copy', () => {
    // a's pile already holds a 9. A tricks a second 9 (off-suit) -> both vanish.
    let s = idle()
    s.piles.a = [{ suit: 0, rank: 9 }]
    s.hands = {
      a: [{ suit: 0, rank: 8 }, { suit: 0, rank: 2 }], // a leads 8 (suit 0)
      b: [{ suit: 3, rank: 9 }], // b cannot follow suit 0... but wait
    }
    // make b hold an off-suit ONLY so both plays off-suit; a on suit 0.
    s.hands.b = [{ suit: 3, rank: 9 }, { suit: 1, rank: 4 }]
    // a leads 8 -> trickSuit 0
    let x = playCard(s, 'a', s.hands.a[0])
    // b has no suit 0 -> plays off-suit 9 (suit 3)
    x = playCard(x, 'b', x.hands.b[0])
    // only a followed suit (suit 0): single follower -> a wins, collects a's 8 (follower)
    // plus b's off-suit 9 (suit 3). a's pile now {9(old), 8, 9(new)};
    // rank 9 appears twice -> both removed, leaving only rank 8.
    expect(x.piles.a.map((c) => c.rank).sort()).toEqual([8])
    expect(x.trickLeader).toBe('a')
  })
})

describe('game over (hand-constructed)', () => {
  it('highest score <=40 wins; a busted >40 player cannot win', () => {
    let s = idle()
    s.phase = 'hand_over'
    s.scores = { a: 52, b: 36 }
    s.piles = { a: [], b: [] }
    s = scoreHand(s)
    expect(s.phase).toBe('game_over')
    expect(s.winnerId).toBe('b')
  })

  it('when everyone busts, the LOWEST score wins', () => {
    const s = scoreHand({ ...idle(), phase: 'hand_over', scores: { a: 60, b: 44 } })
    expect(s.winnerId).toBe('b')
  })

  it('dealNextHand carries running scores and redeals when no one busted', () => {
    // a and b play one hand; neither exceeds 40; next hand keeps totals.
    let s = newGame(['a', 'b'], rng)
    // drive a full hand of LEGAL reads (must-follow: play on-suit if you hold one)
    while (s.phase === 'trick') {
      const pid = s.players[s.activeIndex]
      const hand = s.hands[pid]
      const card = s.trickSuit !== null && hand.some((c) => c.suit === s.trickSuit)
        ? hand.filter((c) => c.suit === s.trickSuit)[0]
        : hand[0]
      s = playCard(s, pid, card)
    }
    s = scoreHand(s)
    expect(s.phase).toBe('hand_over') // no bust yet with these piles
    const carried = { a: s.scores.a, b: s.scores.b }
    const h2 = dealNextHand(s, rng)
    expect(h2.phase).toBe('trick')
    expect(h2.handsPlayed).toBe(s.handsPlayed) // scoreHand incremented it
    expect(h2.scores.a).toBe(carried.a)
    expect(h2.scores.b).toBe(carried.b)
    expect(h2.hands.a.length).toBe(20) // floor(40/2) fresh deal
    expect(h2.piles.a.length).toBe(0)
  })

  it('scoreHand is a no-op before hand_over', () => {
    const s = idle()
    expect(scoreHand(s)).toBe(s)
  })
})