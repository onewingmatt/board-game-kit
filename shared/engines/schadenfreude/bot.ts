import type { SchadenfreudeState, Card } from './types.js'
import { isWild } from './types.js'
import { cardPoints } from './setup.js'

export type Difficulty = 'easy' | 'medium' | 'hard'

// Legal cards: if the lead suit is set and we hold a real card of it, we MUST
// play that suit (wilds never satisfy follow). Otherwise any card in hand is
// legal — including wilds as an off-suit escape.
function legalCards(state: SchadenfreudeState, playerId: string): Card[] {
  const hand = state.hands[playerId] ?? []
  if (state.trickSuit === null) return [...hand]
  const holdsSuit = hand.some((c) => !isWild(c) && c.suit === state.trickSuit)
  if (holdsSuit) return hand.filter((c) => !isWild(c) && c.suit === state.trickSuit)
  return [...hand]
}

function pickRandom<T>(arr: T[], rng: () => number): T {
  return arr[Math.floor(rng() * arr.length)]
}

// Predict whether we'd win this trick playing `candidate` right now, treating
// wilds as on-suit. Second-highest of the on-suit plays wins.
function wouldWinIfPlayed(state: SchadenfreudeState, candidate: Card, playerId: string): boolean {
  const trickSuit = state.trickSuit ?? (isWild(candidate) ? null : (candidate.suit as 0 | 1 | 2 | 3))
  const plays = [...state.currentTrick.map((p) => ({ id: p.playerId, rank: p.card.rank, wild: isWild(p.card), suit: p.card.suit })), { id: playerId, rank: candidate.rank, wild: isWild(candidate), suit: candidate.suit }]
  const onSuit = plays.filter((p) => p.wild || (trickSuit !== null && p.suit === trickSuit))
  const pool = onSuit.length ? onSuit : [...plays]
  pool.sort((a, b) => b.rank - a.rank)
  // second-highest uniquely — but we can't know future plays, so assume current
  // second-highest stays second (rough heuristic); that's an undercount of risk
  const winner = pool[1] ?? pool[0]
  return winner.id === playerId
}

function pileDeltaAfterWin(state: SchadenfreudeState, winnerId: string, candidate: Card, playerId: string): number {
  const trickSuit = state.trickSuit ?? (isWild(candidate) ? null : candidate.suit)
  const won = [candidate, ...state.currentTrick.filter((p) => {
    const isWildP = isWild(p.card)
    if (isWildP) return false // wilds are on-suit, not collected
    return trickSuit !== null && p.card.suit !== trickSuit
  }).map((p) => p.card)]
  const combined = [...(state.piles[winnerId] ?? []), ...won]
  const cnt = new Map<number, number>()
  for (const c of combined) cnt.set(c.rank, (cnt.get(c.rank) ?? 0) + 1)
  const finalPile = combined.filter((c) => cnt.get(c.rank) === 1)
  return finalPile.reduce((sum, c) => sum + cardPoints(c), 0)
}

export function chooseCard(
  state: SchadenfreudeState,
  playerId: string,
  difficulty: Difficulty,
  rng: () => number,
): Card | null {
  const legal = legalCards(state, playerId)
  if (legal.length === 0) return null
  if (legal.length === 1) return legal[0]
  const neg = (r: number) => r < 0 // negative cards are the "bombs" now

  if (difficulty === 'easy') return pickRandom(legal, rng)

  const myScore = state.scores[playerId] ?? 0
  const myPile = state.piles[playerId] ?? []
  const myPileRanks = new Set(myPile.map((c) => c.rank))
  const oppScores = state.players.filter((p) => p !== playerId).map((p) => state.scores[p] ?? 0)
  const maxOppScore = oppScores.length ? Math.max(...oppScores) : 0
  const nearBust = myScore > 30
  const oppNearBust = maxOppScore > 32

  const sorted = [...legal].sort((a, b) => a.rank - b.rank || a.suit - b.suit)

  if (difficulty === 'medium') {
    if (state.trickSuit === null || isWild(sorted[0])) {
      // leading or leading with a wild: prefer middle positive 4-8, dump negatives late, avoid 9/10
      const mid = sorted.filter((c) => !isWild(c) && c.rank >= 4 && c.rank <= 8)
      if (mid.length) return pickRandom(mid, rng)
      if (nearBust || !oppNearBust) {
        const negs = sorted.filter((c) => neg(c.rank))
        if (negs.length) return pickRandom(negs, rng)
      }
      const safe = sorted.filter((c) => !isWild(c) && c.rank >= 2 && c.rank <= 9)
      if (safe.length) return pickRandom(safe, rng)
      return pickRandom(sorted, rng)
    }
    // must follow a real suit
    if (nearBust) return sorted[0] // lowest safe duck
    const candidates = sorted.map((c) => ({ card: c, wins: wouldWinIfPlayed(state, c, playerId) }))
    const winning = candidates.filter((x) => x.wins)
    if (winning.length) { winning.sort((a, b) => a.card.rank - b.card.rank); return winning[0].card }
    return sorted[0]
  }

  // hard: scored evaluation
  let best: Card | null = null
  let bestScore = -Infinity
  for (const c of sorted) {
    let score = 0
    const lead = state.trickSuit === null
    const isWildCard = isWild(c)
    const mustFollowSuit = !lead && !isWild(c) && c.suit === state.trickSuit
    const isOffSuit = !lead && !isWildCard && !mustFollowSuit
    const willWin = !lead && !isWildCard && mustFollowSuit && insideWin(state, c, playerId)
    const rv = cardPoints(c)

    if (lead || isWildCard) {
      // leading / playing wild off the top
      if (isWildCard) score += c.rank === 0 ? -2 : 2 // 0 = clever escape; 10 = big risk
      if (nearBust) {
        if (neg(c.rank)) score += 6
        else if (c.rank <= 5) score += 3
        else if (c.rank >= 9) score -= 8
        else score -= c.rank
      } else {
        if (c.rank >= 5 && c.rank <= 8) score += 5
        else if (c.rank === 4 || c.rank === 9) score += 2
        else if (neg(c.rank)) score -= 1
        else score -= 3
        if (myPileRanks.has(c.rank) && !isWildCard) score -= 4
      }
      score += (rng() - 0.5) * 0.5
    } else if (isOffSuit) {
      // dumping off-suit (goes to winner). negatives hurt them — good to dump
      if (neg(c.rank)) score += 10
      else if (oppNearBust && rv >= 7) score += 9
      else if (rv >= 8) score -= 6
      else if (rv <= 4) score += 2
      score += (rng() - 0.5) * 0.3
    } else {
      // on-suit follow
      if (willWin) {
        const after = pileDeltaAfterWin(state, playerId, c, playerId)
        const delta = after - myScore
        if (nearBust) {
          if (delta > 0) score -= 8 + delta * 0.5
          else score += 4
          score -= c.rank * 0.3
        } else {
          if (delta < 0) score -= 5
          else score += 6
          if (myPileRanks.has(c.rank) && !nearBust) score -= 8
          if (c.rank >= 4 && c.rank <= 8) score += 2
        }
      } else {
        if (nearBust) { score += 5; score -= c.rank * 0.2 }
        else { score += 1; if (c.rank >= 6 && c.rank <= 9) score -= 2; if (neg(c.rank)) score += 2 }
      }
      score += (rng() - 0.5) * 0.4
    }

    if (score > bestScore) { bestScore = score; best = c }
  }
  return best ?? sorted[0]
}

function insideWin(state: SchadenfreudeState, candidate: Card, playerId: string): boolean {
  // on-suit follow that would take (be second-highest of) the trick
  const trickSuit = state.trickSuit as 0 | 1 | 2 | 3
  const plays = [...state.currentTrick.map((p) => ({ id: p.playerId, rank: p.card.rank, wild: isWild(p.card), suit: p.card.suit })), { id: playerId, rank: candidate.rank, wild: false, suit: candidate.suit }]
  const pool = plays.filter((p) => p.wild || p.suit === trickSuit)
  const sorted = [...pool].sort((a, b) => b.rank - a.rank)
  const winner = sorted[1] ?? sorted[0]
  return winner.id === playerId
}