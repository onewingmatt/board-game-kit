import type { SchadenfreudeState } from './types.js'
import { POINT_VALUES } from './types.js'

export function scoreHand(s: SchadenfreudeState): SchadenfreudeState {
  if (s.phase !== 'hand_over') return s
  const newScores: Record<string, number> = { ...s.scores }
  for (const p of s.players) {
    const pile = s.piles[p] ?? []
    const pilePoints = pile.reduce((sum, card) => sum + (POINT_VALUES[card.rank] ?? 0), 0)
    newScores[p] = (s.scores[p] ?? 0) + pilePoints
  }
  const handsPlayed = s.handsPlayed + 1
  const maxScore = Math.max(...s.players.map((p) => newScores[p]))
  if (maxScore > 40) {
    // bust: game ends, winner is highest <=40, or lowest if all bust
    const under = s.players.filter((p) => newScores[p] <= 40)
    let winnerId: string | null
    if (under.length > 0) {
      winnerId = under.reduce((best, p) => (newScores[p] > newScores[best] ? p : best), under[0])
    } else {
      winnerId = s.players.reduce((best, p) => (newScores[p] < newScores[best] ? p : best), s.players[0])
    }
    return { ...s, scores: newScores, handsPlayed, phase: 'game_over', winnerId }
  }
  return { ...s, scores: newScores, handsPlayed, phase: 'hand_over', winnerId: null }
}
