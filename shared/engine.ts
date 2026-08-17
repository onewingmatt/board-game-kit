// DEMO ENGINE — pure functions, no side effects, no socket/UI imports.
// This is the pattern: every game's rules live here, unit-tested headless,
// and the server/UI are thin layers over it. Replace this file with your
// game's engine (hex rules, card logic, auction flow...) and keep the
// pure-function + injected-RNG + immutable-update conventions.

import type { GameState, Phase } from './types.js'

export interface PlayerSeed {
  id: string
  name: string
}

export const ROUNDS_PER_GAME = 3

export function createGame(players: PlayerSeed[]): GameState {
  return {
    players: players.map((p) => ({ id: p.id, name: p.name, score: 0 })),
    currentPlayerIndex: 0,
    turnCount: 0,
    log: [{ ts: Date.now(), text: `Game started with ${players.length} players` }],
    phase: 'PLAYING',
    winnerId: null,
  }
}

export function endTurn(state: GameState): GameState {
  if (state.phase !== 'PLAYING') return state

  const idx = state.currentPlayerIndex
  const scorer = state.players[idx]
  const next: GameState = {
    ...state,
    players: state.players.map((p, i) => (i === idx ? { ...p, score: p.score + 1 } : p)),
    turnCount: state.turnCount + 1,
    log: [...state.log, { ts: Date.now(), text: `${scorer.name} took a turn` }],
  }

  const turnsPerPlayer = Math.ceil((ROUNDS_PER_GAME * state.players.length) / state.players.length)
  if (state.turnCount + 1 >= ROUNDS_PER_GAME * state.players.length) {
    const winner = [...next.players].sort((a, b) => b.score - a.score)[0]
    next.phase = 'GAME_OVER'
    next.winnerId = winner.id
    next.log = [...next.log, { ts: Date.now(), text: `${winner.name} wins!` }]
  } else {
    next.currentPlayerIndex = (idx + 1) % state.players.length
  }
  void turnsPerPlayer
  return next
}

export function isGameOver(state: GameState): boolean {
  return state.phase === ('GAME_OVER' as Phase)
}