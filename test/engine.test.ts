import { describe, it, expect } from 'vitest'
import { createGame, endTurn, isGameOver, ROUNDS_PER_GAME } from '../shared/engine.js'

const players = [
  { id: 'p1', name: 'Ada' },
  { id: 'p2', name: 'Bob' },
  { id: 'p3', name: 'Cy' },
]

describe('demo engine', () => {
  it('starts in PLAYING with a log entry', () => {
    const g = createGame(players)
    expect(g.phase).toBe('PLAYING')
    expect(g.players).toHaveLength(3)
    expect(g.log.length).toBe(1)
    expect(g.currentPlayerIndex).toBe(0)
  })

  it('advances the turn to the next player', () => {
    const g = createGame(players)
    const next = endTurn(g)
    expect(next.currentPlayerIndex).toBe(1)
    expect(next.turnCount).toBe(1)
    expect(next.players[0].score).toBe(1)
  })

  it('wraps around to player 0', () => {
    let g = createGame(players)
    for (let i = 0; i < 3; i++) g = endTurn(g)
    expect(g.currentPlayerIndex).toBe(0)
  })

  it('ends the game after ROUNDS_PER_GAME full rotations', () => {
    let g = createGame(players)
    for (let i = 0; i < ROUNDS_PER_GAME * players.length; i++) g = endTurn(g)
    expect(isGameOver(g)).toBe(true)
    expect(g.phase).toBe('GAME_OVER')
    expect(g.winnerId).not.toBeNull()
  })

  it('is immutable — endTurn does not mutate input state', () => {
    const g = createGame(players)
    const before = JSON.stringify(g)
    endTurn(g)
    expect(JSON.stringify(g)).toBe(before)
  })
})