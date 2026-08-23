import type { SchadenfreudeState, Card, TrickPlay } from './types.js'

export function playCard(s: SchadenfreudeState, playerId: string, card: Card): SchadenfreudeState {
  if (s.phase !== 'trick') return s
  const actor = s.players[s.activeIndex]
  if (playerId !== actor) return s
  const hand = s.hands[playerId]
  if (!hand.some((c) => c.suit === card.suit && c.rank === card.rank)) return s
  // must-follow: if you hold the lead suit you must play it
  if (s.trickSuit !== null && hand.some((c) => c.suit === s.trickSuit) && card.suit !== s.trickSuit) return s

  let trickSuit = s.trickSuit
  if (trickSuit === null) trickSuit = card.suit
  const newHands = {
    ...s.hands,
    [playerId]: hand.filter((c) => !(c.suit === card.suit && c.rank === card.rank)),
  }
  const newTrick: TrickPlay[] = [...s.currentTrick, { playerId, card }]

  if (newTrick.length < s.players.length) {
    return {
      ...s,
      hands: newHands,
      currentTrick: newTrick,
      trickSuit,
      activeIndex: (s.activeIndex + 1) % s.players.length,
      phase: 'trick',
    }
  }

  // ---- trick complete: resolve ----
  const followers = newTrick
    .filter((p) => p.card.suit === trickSuit)
    .sort((a, b) => b.card.rank - a.card.rank)
  const winnerPlay = followers[1] ?? followers[0] // second-highest, or the lone follower
  const winner = winnerPlay.playerId
  const wonCards = [
    winnerPlay.card,
    ...newTrick.filter((p) => p.card.suit !== trickSuit).map((p) => p.card),
  ]
  // duplicate-cancel over the COMBINED pile (new cards + what winner already held)
  const combined = [...s.piles[winner], ...wonCards]
  const cnt = new Map<number, number>()
  for (const c of combined) cnt.set(c.rank, (cnt.get(c.rank) ?? 0) + 1)
  const newPiles = { ...s.piles, [winner]: combined.filter((c) => cnt.get(c.rank) === 1) }

  const allEmpty = s.players.every((p) => newHands[p].length === 0)
  return {
    ...s,
    hands: newHands,
    piles: newPiles,
    currentTrick: [],
    lastTrick: { winnerId: winner, plays: newTrick },
    trickSuit: null,
    trickLeader: winner,
    activeIndex: s.players.indexOf(winner),
    trickCount: s.trickCount + 1,
    phase: allEmpty ? 'hand_over' : 'trick',
    history: [...s.history, `${playerId} plays ${card.suit}:${card.rank} -> ${winner} takes`],
  }
}