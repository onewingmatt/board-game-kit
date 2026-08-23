import type { SchadenfreudeState, Card } from './types.js'
import { POINT_VALUES } from './types.js'

export type Difficulty = 'easy' | 'medium' | 'hard'

function legalCards(state: SchadenfreudeState, playerId: string): Card[] {
  const hand = state.hands[playerId] ?? []
  if (state.trickSuit === null) return [...hand]
  const hasSuit = hand.some((c) => c.suit === state.trickSuit)
  if (hasSuit) return hand.filter((c) => c.suit === state.trickSuit)
  return [...hand]
}

function pickRandom<T>(arr: T[], rng: () => number): T {
  return arr[Math.floor(rng() * arr.length)]
}

// Predict who would win if we played `candidate` right now (including already-played trick + candidate, but NOT future plays)
function wouldWinIfPlayed(state: SchadenfreudeState, candidate: Card, playerId: string): boolean {
  const trickSuit = state.trickSuit ?? candidate.suit
  const plays = [...state.currentTrick.map((p) => ({ id: p.playerId, rank: p.card.rank, suit: p.card.suit })), { id: playerId, rank: candidate.rank, suit: candidate.suit }]
  const onSuit = plays.filter((p) => p.suit === trickSuit).sort((a, b) => b.rank - a.rank)
  if (onSuit.length === 0) return false
  const winner = onSuit[1] ?? onSuit[0]
  return winner.id === playerId
}

function pileValueAfterWin(state: SchadenfreudeState, winnerId: string, trickSuit: number | null, candidate: Card, playerId: string): number {
  // Simulate pile after winning with candidate (if candidate wins, winner gets winning card + off-suit cards in trick)
  const suit = trickSuit ?? candidate.suit
  const allPlays = [...state.currentTrick.map((p) => p.card), candidate]
  const offSuit = allPlays.filter((c) => c.suit !== suit)
  // winner collects winning card + off-suit cards
  const won = [candidate, ...state.currentTrick.filter((p) => p.card.suit !== suit).map((p) => p.card)]
  // combined pile
  const combined = [...(state.piles[winnerId] ?? []), ...won]
  const cnt = new Map<number, number>()
  for (const c of combined) cnt.set(c.rank, (cnt.get(c.rank) ?? 0) + 1)
  const finalPile = combined.filter((c) => cnt.get(c.rank) === 1)
  return finalPile.reduce((s, c) => s + (POINT_VALUES[c.rank] ?? 0), 0)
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

  if (difficulty === 'easy') {
    return pickRandom(legal, rng)
  }

  const myScore = state.scores[playerId] ?? 0
  const myPile = state.piles[playerId] ?? []
  const myPileRanks = new Set(myPile.map((c) => c.rank))
  const oppScores = state.players.filter((p) => p !== playerId).map((p) => state.scores[p] ?? 0)
  const maxOppScore = oppScores.length ? Math.max(...oppScores) : 0
  const nearBust = myScore > 30
  const oppNearBust = maxOppScore > 32

  // Common: sort legal for deterministic tie-breaking
  const sorted = [...legal].sort((a, b) => a.rank - b.rank || a.suit - b.suit)

  if (difficulty === 'medium') {
    // Medium: simple heuristic — avoid extremes when near bust, try to duck the win, dump bombs off-suit
    if (state.trickSuit === null) {
      // Leading: prefer middle ranks 5-7, avoid bombs and 10s
      const mid = sorted.filter((c) => c.rank >= 5 && c.rank <= 7)
      if (mid.length) return pickRandom(mid, rng)
      const safe = sorted.filter((c) => c.rank >= 4 && c.rank <= 8)
      if (safe.length) return pickRandom(safe, rng)
      return pickRandom(sorted, rng)
    }
    // Following
    const onSuitPlays = state.currentTrick.filter((p) => p.card.suit === state.trickSuit)
    const hasToFollow = sorted[0].suit === state.trickSuit
    if (!hasToFollow) {
      // Off-suit: dump bombs if possible, otherwise low cards, but if opp near bust dump high to push them over
      const bombs = sorted.filter((c) => c.rank <= 3)
      if (bombs.length && !oppNearBust) return pickRandom(bombs, rng)
      if (oppNearBust) {
        const high = sorted.filter((c) => c.rank >= 8)
        if (high.length) return pickRandom(high, rng)
      }
      // Prefer duplicates already in own pile? No, off-suit goes to winner not us
      return pickRandom(sorted, rng)
    }
    // Must follow: try to avoid being highest (which never wins) and also avoid being second-highest if pile is bad
    // If we're near bust, avoid winning outright
    if (nearBust) {
      // Play the lowest that still follows — safest to duck
      return sorted[0]
    }
    // Otherwise try to hit second-highest if the pile looks good
    // Evaluate each candidate: would it win?
    const candidates = sorted.map((c) => ({ card: c, wins: wouldWinIfPlayed(state, c, playerId) }))
    // If we can force a win with a middle card, take it; otherwise duck low
    const winning = candidates.filter((x) => x.wins)
    if (winning.length) {
      // Prefer the lowest winning card (cheapest win)
      winning.sort((a, b) => a.card.rank - b.card.rank)
      return winning[0].card
    }
    // No win available — play lowest to conserve
    return sorted[0]
  }

  // Hard: scored evaluation per candidate
  let best: Card | null = null
  let bestScore = -Infinity
  for (const c of sorted) {
    let score = 0
    const isOffSuit = state.trickSuit !== null && c.suit !== state.trickSuit
    const willWin = !isOffSuit && wouldWinIfPlayed(state, c, playerId)
    const rankVal = POINT_VALUES[c.rank] ?? 0

    if (state.trickSuit === null) {
      // Leading score
      if (nearBust) {
        // Near bust: prefer low/bomb leads to avoid taking more
        if (c.rank <= 3) score += 6
        else if (c.rank <= 5) score += 3
        else if (c.rank >= 9) score -= 8
        else score -= c.rank
      } else {
        // Not near bust: middle is best, extremes penalized
        if (c.rank >= 5 && c.rank <= 7) score += 5
        else if (c.rank === 4 || c.rank === 8) score += 2
        else if (c.rank <= 3) score -= 1
        else score -= 3
        // Avoid leading a rank we already hold (would duplicate-cancel if we win later)
        if (myPileRanks.has(c.rank)) score -= 4
      }
      // Small random jitter to avoid deterministic play
      score += (rng() - 0.5) * 0.5
    } else if (isOffSuit) {
      // Dumping off-suit — goes to winner, not us
      if (rankVal < 0) {
        // Bombs hurt the winner — good to dump
        score += 10
      } else if (oppNearBust && rankVal >= 7) {
        // Push busting opponent over
        score += 9
      } else if (rankVal >= 8) {
        // Giving high points to winner is bad unless pushing bust
        score -= 6
      } else if (rankVal <= 5) {
        score += 2
      }
      // Prefer dumping ranks we don't want to collect ourselves? Off-suit doesn't affect our pile
      score += (rng() - 0.5) * 0.3
    } else {
      // On-suit follow
      if (willWin) {
        // We would win — evaluate pile outcome
        const pileAfter = pileValueAfterWin(state, playerId, state.trickSuit, c, playerId)
        const pileDelta = pileAfter - myScore
        // If near bust, winning is dangerous if delta is positive
        if (nearBust) {
          if (pileDelta > 0) score -= 8 + pileDelta * 0.5
          else score += 4 // winning with negative delta is good when near bust
          // Prefer lowest winning rank to minimize taken points
          score -= c.rank * 0.3
        } else {
          // Not near bust: winning is generally good, but still check delta
          if (pileDelta < 0) score -= 5 // winning for negative points is bad unless desperate
          else score += 6
          // Duplicate-cancel avoidance: if this rank already in pile, winning would cancel — penalize unless near bust
          if (myPileRanks.has(c.rank) && !nearBust) score -= 8
          // Prefer middle winning ranks
          if (c.rank >= 5 && c.rank <= 8) score += 2
        }
        // Bonus if this pile plus current off-suit cards is juicy
        const offCount = state.currentTrick.filter((p) => p.card.suit !== state.trickSuit).length
        if (offCount > 0 && pileDelta > 0) score += 1
      } else {
        // We would NOT win — we're ducking
        if (nearBust) {
          score += 5 // ducking is good when near bust
          // Lowest duck is best
          score -= c.rank * 0.2
        } else {
          // When not near bust, ducking is okay but not exciting
          score += 1
          // Prefer not to waste middle cards when ducking
          if (c.rank >= 6 && c.rank <= 8) score -= 2
          if (c.rank <= 3) score += 2 // conserve bombs for off-suit dumps
        }
      }
      score += (rng() - 0.5) * 0.4
    }

    if (score > bestScore) {
      bestScore = score
      best = c
    }
  }
  return best ?? sorted[0]
}
