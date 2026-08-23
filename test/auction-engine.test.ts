import { describe, it, expect } from 'vitest'
import {
  newAuction,
  placeBid,
  pass,
  resolveLot,
  type AuctionState,
} from '../shared/engines/auction-engine.js'

// Deterministic rng for reproducible shuffles
const rng00 = () => 0
const rng05 = () => 0.5
const rng09 = () => 0.9

function sumVals(lots: { value: number }[]): number {
  return lots.reduce((a, l) => a + l.value, 0)
}

describe('newAuction', () => {
  it('shuffles lots, zeros scores, activates all players', () => {
    const players = ['a', 'b', 'c']
    const vals = [1, 2, 3]
    const s = newAuction(players, vals, rng05)
    expect(s.players).toEqual(['a', 'b', 'c'])
    expect(sumVals(s.lots)).toBe(6) // permutation, not loss
    expect(s.lots.map((l) => l.value).sort()).toEqual([1, 2, 3])
    expect(s.currentLot).not.toBeNull()
    expect(s.activeBidders).toEqual(['a', 'b', 'c'])
    expect(s.scores).toEqual({ a: 0, b: 0, c: 0 })
    expect(s.phase).toBe('bidding')
    expect(s.highBid).toBeNull()
  })

  it('does not mutate or retain the input array', () => {
    const vals = [4, 5, 6]
    const s = newAuction(['a'], vals, rng00)
    expect(vals).toEqual([4, 5, 6])
    expect(s.lots).not.toBe(vals)
  })
})

describe('turn model', () => {
  const base = (): AuctionState =>
    newAuction(['a', 'b'], [10], rng00)

  it('only the current actor may bid', () => {
    const s = base()
    const rejected = placeBid(s, 'b', 5) // b is not activeBidders[0]
    expect(rejected).toBe(s) // same object, unchanged
    const ok = placeBid(s, 'a', 5)
    expect(ok.highBid).toEqual({ playerId: 'a', amount: 5 })
  })

  it('rejects a non-increasing bid (same state object)', () => {
    const s = placeBid(base(), 'a', 10)
    const bounce = placeBid(s, 'b', 10) // equal, not strict
    expect(bounce).toBe(s)
    const ok = placeBid(s, 'b', 11)
    expect(ok.highBid?.amount).toBe(11)
  })

  it('rotates the turn to the next active bidder after a bid', () => {
    const s0 = newAuction(['a', 'b', 'c'], [10], rng00)
    const s1 = placeBid(s0, 'a', 5)
    expect(s1.activeBidders[0]).toBe('b')
    const s2 = placeBid(s1, 'b', 6)
    expect(s2.activeBidders[0]).toBe('c')
    // rotation must not winnow players or duplicate them
    expect([...s2.activeBidders].sort()).toEqual(['a', 'b', 'c'])
    expect(new Set(s2.activeBidders).size).toBe(3)
  })

  it('pass removes the actor and moves turn on, keeping the high bid', () => {
    const s0 = newAuction(['a', 'b', 'c'], [10], rng00)
    const withBid = placeBid(s0, 'a', 5)
    const s1 = pass(withBid, 'b')
    expect(s1.activeBidders).toEqual(['c', 'a'])
    expect(s1.activeBidders[0]).toBe('c')
    expect(s1.highBid).toEqual({ playerId: 'a', amount: 5 }) // bid survives the pass
  })
})

describe('resolution', () => {
  it('auto-resolves when a pass leaves one active bidder', () => {
    // a bids, b passes, c passes -> c... sequence resolves when 1 remains
    let s = newAuction(['a', 'b', 'c'], [7], rng00)
    s = placeBid(s, 'a', 5) // a current high
    s = pass(s, 'b') // now c turn
    s = placeBid(s, 'c', 9) // outbid
    s = pass(s, 'a') // only c left -> resolve to c
    expect(s.phase).toBe('resolved')
    expect(s.scores.c).toBe(7)
    expect(s.currentLot?.id).toBe(0)
  })

  it('rejects a pass when the actor is the last active bidder', () => {
    // force down to 1 active, try pass
    let s = newAuction(['a', 'b', 'c'], [7], rng00)
    s = placeBid(s, 'a', 5)
    s = pass(s, 'b')
    s = pass(s, 'c') // now activeBidders = ['a'], turn a
    expect(s.activeBidders).toEqual(['a'])
    expect(s.phase).toBe('resolved') // c's pass left a alone -> auto-resolve
    const guard = pass(s, 'a') // a is alone; must be rejected
    expect(guard).toBe(s)
  })

  it('resolveLot advances to the next lot, reactivates everyone, keeps scores', () => {
    let s = newAuction(['a', 'b'], [2, 3], rng00)
    s = placeBid(s, 'a', 4)
    s = resolveLot(s)
    expect(s.lots.length).toBe(1) // one lot settled
    expect(s.currentLot).not.toBeNull()
    expect(s.highBid).toBeNull()
    expect(s.activeBidders).toEqual(['a', 'b'])
    expect(s.phase).toBe('bidding')
    expect(s.scores).toEqual({ a: 0, b: 0 })
  })

  it('resolveLot works after an auto-resolve (phase resolved) to keep the game moving', () => {
    // a bids, b passes -> a alone wins lot 0; then resolveLot must advance
    let s = newAuction(['a', 'b'], [2, 3], rng00)
    s = placeBid(s, 'a', 4)
    s = pass(s, 'b') // auto-resolves to a == lot0
    expect(s.phase).toBe('resolved')
    expect(s.scores.a).toBe(s.lots.length ? s.currentLot!.value : 2)
    const after = resolveLot(s)
    expect(after.phase).toBe('bidding')
    expect(after.lots.length).toBe(1)
    expect(after.currentLot).not.toBeNull()
  })

  it('ends when no lots remain', () => {
    let s = newAuction(['a', 'b'], [5], rng00)
    s = resolveLot(s)
    expect(s.phase).toBe('ended')
    expect(s.currentLot).toBeNull()
  })

  it('placeBid on ended phase is a no-op', () => {
    let s = newAuction(['a', 'b'], [5], rng00)
    s = resolveLot(s)
    s = placeBid(s, 'a', 1)
    expect(s.phase).toBe('ended')
    expect(s.highBid).toBeNull()
  })
})

describe('immutability', () => {
  it('leaves the prior state untouched on a successful bid', () => {
    const s0 = newAuction(['a', 'b'], [10], rng00)
    const frozen: AuctionState = JSON.parse(JSON.stringify(s0))
    const s1 = placeBid(s0, 'a', 5)
    expect(s0).toEqual(frozen)
    expect(s0.highBid).toBeNull() // original not mutated
    expect(s1.highBid).toEqual({ playerId: 'a', amount: 5 })
  })
})

describe('determinism with injected rng', () => {
  it('same rng sequence yields same shuffle', () => {
    const a = newAuction(['x', 'y'], [1, 2, 3, 4], rng09)
    const b = newAuction(['x', 'y'], [1, 2, 3, 4], rng09)
    expect(a.lots.map((l) => l.value)).toEqual(b.lots.map((l) => l.value))
  })
})