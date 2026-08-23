import type { SchadenfreudeState, Card, TrickPlay } from './types.js'
import { isWild } from './types.js'

// A play is "on the trick suit" if it's a matching real card OR a wild
// (wilds are always considered part of the lead suit).
function onSuit(s: SchadenfreudeState, play: TrickPlay): boolean {
  if (isWild(play.card)) return true
  return s.trickSuit !== null && play.card.suit === s.trickSuit
}

export function playCard(s: SchadenfreudeState, playerId: string, card: Card): SchadenfreudeState {
  if (s.phase !== 'trick') return s
  const actor = s.players[s.activeIndex]
  if (playerId !== actor) return s
  const hand = s.hands[playerId]
  if (!hand.some((c) => c.suit === card.suit && c.rank === card.rank)) return s
  // Must-follow: if the lead suit is set and you hold a real card of it, you
  // MUST play that suit. Wilds never satisfy the follow obligation and are
  // only legal as an escape when you can't follow.
  if (s.trickSuit !== null) {
    const holdsSuit = hand.some((c) => !isWild(c) && c.suit === s.trickSuit)
    if (holdsSuit && (isWild(card) || card.suit !== s.trickSuit)) return s
  }

  // Establish the lead suit: leads with a real card set the suit; a wild lead
  // leaves it null until the next non-wild card names the suit.
  let trickSuit = s.trickSuit
  if (trickSuit === null && !isWild(card)) trickSuit = card.suit as 0 | 1 | 2 | 3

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
  let onSuitPlays = newTrick.filter((p) => onSuit(s, p))
  // All plays on lead suit (sort desc by rank), second-highest wins. If nothing
  // matched (e.g. only wilds led with no suit), fall back to rank order.
  if (onSuitPlays.length === 0) onSuitPlays = [...newTrick]
  onSuitPlays.sort((a, b) => b.card.rank - a.card.rank)
  const winnerPlay = onSuitPlays[1] ?? onSuitPlays[0] // second-highest, or the lone on-suit
  const winner = winnerPlay.playerId

  // Winner collects their own card + every OFF-suit card. Wilds are on-suit,
  // so they're never collected by the winner.
  const wonCards = [winnerPlay.card, ...newTrick.filter((p) => !onSuit(s, p)).map((p) => p.card)]

  // Duplicate VALUE cancels both copies, regardless of suit.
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