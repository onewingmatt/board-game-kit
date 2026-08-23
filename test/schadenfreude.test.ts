import { describe, it, expect } from 'vitest'
import {
  buildDeck,
  newGame,
  playCard,
  scoreHand,
  dealNextHand,
  cardPoints,
  WILD,
  SUITS,
  SUIT_RANKS,
  WILD_RANKS,
  POINT_VALUES,
  isWild,
  type Card,
  type SchadenfreudeState,
} from '../shared/engines/schadenfreude/index.js'

const rng = () => 0.42 // deterministic enough

// ---------- deck / constants ----------

describe('deck & constants', () => {
  it('buildDeck = 4 suits x 12 ranks + 2 wilds = 50 unique cards', () => {
    const d = buildDeck()
    expect(d.length).toBe(50)
    expect(new Set(d.map((c) => `${c.suit}-${c.rank}`)).size).toBe(50)
    // 4 suits of 12 real cards each
    for (const s of SUITS) {
      const count = d.filter((c) => c.suit === s).length
      expect(count).toBe(SUIT_RANKS.length)
    }
    // exactly one wild 0 and one wild 10
    expect(d.filter((c) => c.suit === WILD && c.rank === 0).length).toBe(1)
    expect(d.filter((c) => c.suit === WILD && c.rank === 10).length).toBe(1)
  })

  it('point values are face value: negatives subtract, 1-9 positive', () => {
    expect(cardPoints({ suit: 0, rank: -3 })).toBe(-3)
    expect(cardPoints({ suit: 1, rank: -1 })).toBe(-1)
    expect(cardPoints({ suit: 2, rank: 1 })).toBe(1)
    expect(cardPoints({ suit: 3, rank: 3 })).toBe(3)
    expect(cardPoints({ suit: 2, rank: 9 })).toBe(9)
    expect(cardPoints({ suit: WILD, rank: 0 })).toBe(0)
    expect(cardPoints({ suit: WILD, rank: 10 })).toBe(10)
    expect(POINT_VALUES[-3]).toBe(-3)
    expect(POINT_VALUES[1]).toBe(1)
    expect(POINT_VALUES[10]).toBe(10)
  })

  it('Suit codes include the wild sentinel', () => {
    expect(isWild({ suit: WILD, rank: 0 })).toBe(true)
    expect(isWild({ suit: 0, rank: 3 })).toBe(false)
    expect(WILD_RANKS).toEqual([0, 10])
  })
})

// ---------- setup ----------

describe('newGame deal', () => {
  it('deals floor(50/n), leftover cards set aside (never dealt)', () => {
    const s4 = newGame(['a', 'b', 'c', 'd'], rng)
    expect(s4.hands.a.length).toBe(12) // 48 dealt, 2 leftover
    const s3 = newGame(['a', 'b', 'c'], rng)
    expect(s3.hands.a.length).toBe(16) // 48 dealt, 2 leftover
    const s5 = newGame(['a', 'b', 'c', 'd', 'e'], rng)
    expect(s5.hands.a.length).toBe(10) // full 50
  })

  it('distributes every dealt card exactly once, from the real deck', () => {
    const s = newGame(['a', 'b', 'c', 'd'], rng)
    const seen: string[] = []
    let total = 0
    for (const p of ['a', 'b', 'c', 'd']) {
      for (const c of s.hands[p]) { seen.push(`${c.suit}-${c.rank}`); total++ }
    }
    expect(new Set(seen).size).toBe(total) // no duplicates across all hands
    const deckCards = buildDeck().map((c) => `${c.suit}-${c.rank}`)
    for (const k of seen) expect(deckCards).toContain(k) // all come from the deck
    expect(s.scores).toEqual({ a: 0, b: 0, c: 0, d: 0 })
  })
})

// ---------- match play helpers ----------

/** play a card for the active player using only public/legal reads. */
function legalPlay(s: SchadenfreudeState): Card {
  const pid = s.players[s.activeIndex]
  const hand = s.hands[pid]
  if (s.trickSuit === null) return hand[0] // lead anything (incl wilds)
  const holdsSuit = hand.some((c) => !isWild(c) && c.suit === s.trickSuit)
  if (holdsSuit) {
    // must follow with a real card of that suit
    return hand.filter((c) => !isWild(c) && c.suit === s.trickSuit)[0]
  }
  return hand[0] // off-suit or wild escape
}

function playFullTrick(s0: SchadenfreudeState): SchadenfreudeState {
  let s = s0
  for (let k = 0; k < s.players.length; k++) {
    s = playCard(s, s.players[s.activeIndex], legalPlay(s))
  }
  return s
}

function playToHandOver(s0: SchadenfreudeState): SchadenfreudeState {
  let s = s0
  let guard = 0
  while (s.phase === 'trick' && guard++ < 200) s = playFullTrick(s)
  return s
}

// ---------- trick resolution ----------

describe('trick resolution', () => {
  it('REJECTS playing a wild to satisfy must-follow', () => {
    // engineer: a leads suit 0, b holds a real suit-0 card AND a wild
    const s0 = newGame(['a', 'b', 'c', 'd'], rng)
    let s = playCard(s0, 'a', s0.hands.a[0])
    const ls = s.trickSuit!
    const bHand = s.hands.b
    const real = bHand.find((c) => !isWild(c) && c.suit === ls)
    const wild = bHand.find((c) => isWild(c))
    if (real) {
      const wrongCard = wild ?? bHand.find((c) => c.suit !== ls)
      if (wrongCard && !(wrongCard.suit === ls && !isWild(wrongCard))) {
        expect(playCard(s, 'b', wrongCard)).toBe(s) // refused
      }
    }
  })

  it('second-highest on-suit wins; the wild 10 is highest and never wins', () => {
    // Constructed: hearts (suit 1) led. Players hold {9♥, 8♥, 10-wild, 5♣}.
    // On-suit ranks are 9,8,10(wild). Sorted desc: 10,9,8 -> 2nd = 9 wins.
    const s0 = idle()
    s0.hands = {
      a: [{ suit: 1, rank: 9 }],
      b: [{ suit: 1, rank: 8 }],
      c: [{ suit: WILD, rank: 10 }],
      d: [{ suit: 0, rank: 5 }],
    }
    let s = playCard(s0, 'a', s0.hands.a[0]) // lead 9♥
    s = playCard(s, 'b', s.hands.b[0]) // 8♥
    s = playCard(s, 'c', s.hands.c[0]) // wild 10 (counts hearts, highest)
    s = playCard(s, 'd', s.hands.d[0]) // off-suit 5♣
    expect(s.trickLeader).toBe('a') // 9♥ was second-highest on suit, wins
    // winner takes own card + off-suit 5♣; wild 10 and 8 are on-suit, not taken
    expect(s.piles.a.map((c) => c.rank).sort()).toEqual([5, 9])
  })

  it('if a wild is led, the next non-wild sets the suit', () => {
    // a leads the wild 0. trickSuit stays null. b then leads... wait, b follows
    // the wild — no suit yet. b plays a real card -> that sets the suit.
    const s0 = idle()
    s0.hands = {
      a: [{ suit: WILD, rank: 0 }],
      b: [{ suit: 1, rank: 7 }],
      c: [{ suit: 1, rank: 2 }],
      d: [{ suit: 0, rank: 9 }],
    }
    let s = playCard(s0, 'a', s0.hands.a[0]) // wild 0 led
    expect(s.trickSuit).toBe(null) // no suit named yet
    s = playCard(s, 'b', s.hands.b[0]) // 7 hearts -> hearts becomes lead suit
    expect(s.trickSuit).toBe(1)
    // c holds hearts, must follow hearts (or wild escape, c has none) so 2♥
    s = playCard(s, 'c', s.hands.c[0])
    // d holds no hearts -> off-suit 9♣
    s = playCard(s, 'd', s.hands.d[0])
    // on-suit plays: wild0, 7♥, 2♥. wild counts as hearts. desc: 7,2,0 -> 2nd=2 wins
    expect(s.trickLeader).toBe('c')
  })

  it('advances trickLeader and activeIndex, wraps turn order', () => {
    const s0 = newGame(['a', 'b', 'c', 'd'], rng)
    const lead = s0.hands.a[0]
    let s = playCard(s0, 'a', lead)
    expect(s.currentTrick.map((t) => t.playerId)).toEqual(['a'])
    expect(s.activeIndex).toBe(1)
    // wild lead leaves suit null, real lead sets it
    if (isWild(lead)) expect(s.trickSuit).toBe(null)
    else expect(s.trickSuit).toBe(lead.suit)
  })

  it('rejects an illegal play with the SAME object', () => {
    const s0 = newGame(['a', 'b', 'c', 'd'], rng)
    expect(playCard(s0, 'b', s0.hands.b[0])).toBe(s0) // wrong turn
    expect(playCard(s0, 'a', { suit: 0, rank: 99 })).toBe(s0) // not held
  })

  it('a full hand eventually reaches hand_over', () => {
    const s = playToHandOver(newGame(['a', 'b', 'c', 'd'], rng))
    expect(s.phase).toBe('hand_over')
  })
})

// ---------- duplicate cancel + negative + wilds in scoring ----------

describe('scoring (hand-constructed)', () => {
  it('collecting a duplicate VALUE removes BOTH copies regardless of suit', () => {
    let s = idle()
    s.players = ['a', 'b'] // trick requires only the players present
    s.scores = { a: 0, b: 0 }
    s.piles = { a: [{ suit: 1, rank: 9 }], b: [] }
    s.hands = {
      a: [{ suit: 0, rank: 8 }], // a leads 8 (suit 0)
      b: [{ suit: 3, rank: 9 }], // b no suit 0 -> off-suit 9
    }
    let x = playCard(s, 'a', s.hands.a[0])
    x = playCard(x, 'b', x.hands.b[0])
    // a wins (sole follower of suit 0), collects 8 + off-suit 9.
    // a's pile {9(old),8,9(new)} -> rank 9 twice -> both removed, left {8}
    expect(x.piles.a.map((c) => c.rank).sort()).toEqual([8])
  })

  it('negatives subtract; a negative in your pile drops your score', () => {
    let s = idle()
    s.phase = 'hand_over'
    s.piles = { a: [{ suit: 0, rank: -3 }], b: [{ suit: 0, rank: 7 }] }
    const scored = scoreHand(s)
    expect(scored.scores.a).toBe(-3)
    expect(scored.scores.b).toBe(7)
  })
})

// ---------- game over ----------

describe('game over (hand-constructed)', () => {
  it('highest score <=40 wins; a busted >40 player cannot win', () => {
    const s = scoreHand({ ...idle(), players: ['a', 'b'], phase: 'hand_over', scores: { a: 52, b: 36 } })
    expect(s.phase).toBe('game_over')
    expect(s.winnerId).toBe('b')
  })

  it('when everyone busts, the LOWEST score wins', () => {
    const s = scoreHand({ ...idle(), players: ['a', 'b'], phase: 'hand_over', scores: { a: 60, b: 44 } })
    expect(s.winnerId).toBe('b')
  })

  it('a tie for the top survivor score: BOTH lose, next-highest wins', () => {
    // a busts (41). b and c tie at the 39 top of survivors -> both lose.
    // the next score below them is d=30 -> d wins.
    const s = scoreHand({
      ...idle(),
      players: ['a', 'b', 'c', 'd'],
      phase: 'hand_over',
      scores: { a: 41, b: 39, c: 39, d: 30 },
    })
    expect(s.phase).toBe('game_over')
    expect(s.winnerId).toBe('d')
  })

  it('unique top survivor wins (no bust at the top)', () => {
    // a busts (46), leaving b=39 as the unique highest survivor
    const s = scoreHand({
      ...idle(),
      players: ['a', 'b', 'c'],
      phase: 'hand_over',
      scores: { a: 46, b: 39, c: 30 },
    })
    expect(s.winnerId).toBe('b')
  })

  it('a busted high scorer is ignored even if their score is highest', () => {
    // a=41 busts and is the highest raw number, but cannot win -> b=35 wins
    const s = scoreHand({
      ...idle(),
      players: ['a', 'b'],
      phase: 'hand_over',
      scores: { a: 41, b: 35 },
    })
    expect(s.winnerId).toBe('b')
  })

  it('dealNextHand carries running scores and redeals when no one busted', () => {
    let s = newGame(['a', 'b', 'c', 'd'], rng)
    s = playToHandOver(s)
    s = scoreHand(s)
    expect(s.phase).toBe('hand_over')
    const carried = { a: s.scores.a, b: s.scores.b }
    const h2 = dealNextHand(s, rng)
    expect(h2.phase).toBe('trick')
    expect(h2.hands.a.length).toBe(12) // fresh 48/4 deal
    expect(h2.piles.a.length).toBe(0)
    expect(h2.scores.a).toBe(carried.a)
    expect(h2.scores.b).toBe(carried.b)
  })

  it('scoreHand is a no-op before hand_over', () => {
    const s = idle()
    expect(scoreHand(s)).toBe(s)
  })
})

// ---------- helpers ----------

function idle(): SchadenfreudeState {
  return {
    players: ['a', 'b', 'c', 'd'],
    scores: { a: 0, b: 0, c: 0, d: 0 },
    piles: { a: [], b: [], c: [], d: [] },
    hands: {},
    currentTrick: [],
    lastTrick: null,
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