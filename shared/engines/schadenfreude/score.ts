import type { SchadenfreudeState } from './types.js'
import { cardPoints } from './setup.js'

// Pick the game winner after someone (or everyone) goes over 40:
// highest score at or under 40 wins; if two people tie for that score they
// BOTH bust and the next-highest score wins (everyone tied at the top is
// eliminated); if everyone is over 40, the lowest score wins (ties: lowest).
function pickWinner(players: string[], scores: Record<string, number>): string {
  const under = players.filter((p) => (scores[p] ?? 0) <= 40)
  if (under.length > 0) {
    // rank under-40 players desc; eliminate any tied at the current max, repeat
    let ranking = [...under].sort((a, b) => scores[b] - scores[a])
    while (ranking.length > 0) {
      const top = scores[ranking[0]]
      const tied = ranking.filter((p) => scores[p] === top)
      if (tied.length === 1) return tied[0] // unique high survivor wins
      ranking = ranking.slice(tied.length) // all tied at the top lose
    }
  }
  // everyone busted — lowest score wins (global lowest)
  return [...players].sort((a, b) => scores[a] - scores[b])[0]
}

export function scoreHand(s: SchadenfreudeState): SchadenfreudeState {
  if (s.phase !== 'hand_over') return s
  const newScores: Record<string, number> = { ...s.scores }
  for (const p of s.players) {
    const pile = s.piles[p] ?? []
    newScores[p] = (s.scores[p] ?? 0) + pile.reduce((sum, card) => sum + cardPoints(card), 0)
  }
  const handsPlayed = s.handsPlayed + 1
  const maxScore = Math.max(...s.players.map((p) => newScores[p]))
  if (maxScore > 40) {
    return { ...s, scores: newScores, handsPlayed, phase: 'game_over', winnerId: pickWinner(s.players, newScores) }
  }
  return { ...s, scores: newScores, handsPlayed, phase: 'hand_over', winnerId: null }
}