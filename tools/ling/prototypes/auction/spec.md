# Auction-Phase Engine — spec + contract

Prototype to prove Ling can emit a **typed TypeScript engine module** that
conforms to a fixed contract and passes `tsc` + vitest. Medici-flavored
auction core. Single file, pure functions, immutable state, injected RNG.

## Rules (what the engine must implement)

- `newAuction(players, lotValues, rng)` shuffles `lotValues` (using the
  injected `rng`) into `lots`, orders play by the given `players` array,
  all players active, scores zeroed, first lot becomes current.
- **Turn model:** `activeBidders` is an ordered array. The current actor is
  `activeBidders[0]`. Only they may `placeBid` or `pass`.
- `placeBid(s, pid, amount)` on the current turn:
  - must exceed the current `highBid.amount` (or be the first bid on the lot);
  - rejected (state unchanged) otherwise or if `pid` is not the current actor;
  - on success stays in the running, turn rotates to the next active bidder.
- `pass(s, pid)` on the current turn: removes `pid` from `activeBidders`.
  When that leaves **1 active bidder**, the lot immediately resolves to them:
  that player's `scores[pid] += currentLot.value`, `phase` → `'resolved'`.
- `resolveLot(s)`: advances to the next lot (resets `highBid`, reactivates all
  players), `phase` → `'bidding'`. When no lots remain, `phase` → `'ended'`.
- A player may **not** pass when they are the last active bidder (that would
  be ambiguous — resolve first). Reject such a pass (state unchanged).
- Invalid actions on any wrong phase / wrong player / wrong amount return the
  **exact same state object** unchanged.

## TypeScript contract (do not alter these exported names)

```ts
export type Rng = () => number;
export interface Lot { id: number; value: number; }
export interface Bid { playerId: string; amount: number; }
export type Phase = 'bidding' | 'resolved' | 'ended';
export interface AuctionState {
  players: string[];
  lots: Lot[];                    // remaining, front = current
  currentLot: Lot | null;
  highBid: Bid | null;
  activeBidders: string[];        // ordered; [0] is the current actor
  scores: Record<string, number>;
  phase: Phase;
}
export function newAuction(players: string[], lotValues: number[], rng: Rng): AuctionState;
export function placeBid(s: AuctionState, playerId: string, amount: number): AuctionState;
export function pass(s: AuctionState, playerId: string): AuctionState;
export function resolveLot(s: AuctionState): AuctionState;
```

## Conventions

- Pure functions only: no module-level mutable state, no `Math.random`, no
  imports beyond what is injected. Use `rng()` for all shuffle randomness.
- Immutably return new state; never mutate the argument.
- No side effects, no I/O, no logging.