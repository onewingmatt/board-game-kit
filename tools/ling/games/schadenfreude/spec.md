# Schadenfreude — engine spec + contract

Trick-taking game (BGG 324711). Pure-function engine, injected RNG, immutable
state — kit conventions. The twist: **the second-highest card of the lead suit
wins the trick**, and collecting duplicate ranks busts your score.

## Rules (faithful to the published game)

**Deck / cards.** 4 suits (0..3) × ranks 1..10 = 40 cards. Some ranks are
negative ("bombs"): `POINT_VALUES` maps rank->points with low ranks negative
(rank 1,2,3 = -3; ranks 4..10 = their own value). `cardPoints(card)` = value.

**Setup.** `buildDeck()` = the 40 cards. `newGame(players, rng)` shuffles with
rng (Fisher-Yates) and deals `floor(40/players.length)` cards each (extra cards
set aside, never used). Leading index starts at 0. Phase 'trick'.

**Trick play.** No trump, must-follow. The player at `activeIndex` leads (any
card; it defines `trickSuit`) or follows. A player who holds a card of
`trickSuit` MUST play one (playing off-suit while holding an on-suit card is
rejected). Playing when it's not your turn, or a card you don't hold, or
illegally off-suit -> return the SAME state object unchanged.

**Resolving a trick** (once every player has played): among the cards that
matched the lead suit, the SECOND-highest rank wins (single highest does NOT
win). If only one player followed suit, that single card wins. Winner collects
into their pile: the winning card PLUS every card played off-suit. Then the
duplicate rule: any rank appearing 2+ times in a pile cancels — remove every
copy of that rank. Winner leads the next trick.

**Hand end.** When all hands are empty: phase 'hand_over'. `scoreHand()` adds,
per player, the sum of `POINT_VALUES` of their pile to their running `scores`.

**Game over.** Once `scoreHand` leaves any `scores[p] > 40`, phase 'game_over'
and pick `winnerId`: the highest total among players whose score is <= 40; if
everyone busted (>40), the player with the LOWEST score wins. Ties break to the
earlier player in `players`.

## TypeScript contract (emit exactly these, unchanged)

```ts
export type Rng = () => number;
export type Suit = 0 | 1 | 2 | 3;
export interface Card { suit: Suit; rank: number; }
export interface TrickPlay { playerId: string; card: Card; }
export type Phase = 'trick' | 'hand_over' | 'game_over';
export interface SchadenfreudeState {
  players: string[];
  scores: Record<string, number>; // running totals (game-start 0)
  piles: Record<string, Card[]>;  // collected score piles
  hands: Record<string, Card[]>;  // remaining hand cards
  currentTrick: TrickPlay[];      // plays so far this trick
  trickSuit: Suit | null;         // lead suit of the current trick
  trickLeader: string | null;     // leads the current/next trick
  activeIndex: number;            // index into players whose turn it is
  trickCount: number;             // tricks completed this hand
  handsPlayed: number;            // completed hands
  winnerId: string | null;
  phase: Phase;
  history: string[];              // human-readable log (can stay minimal)
}
export const DECKSIZE: number;
export const SUITS: Suit[];
export const RANKS: number[];
export const POINT_VALUES: Record<number, number>;
export function buildDeck(): Card[];
export function newGame(players: string[], rng: Rng): SchadenfreudeState;
export function playCard(s: SchadenfreudeState, playerId: string, card: Card): SchadenfreudeState;
export function scoreHand(s: SchadenfreudeState): SchadenfreudeState;
export function cardPoints(card: Card): number;
```

Constants to set: `SUITS=[0,1,2,3]`, `RANKS=[1,...,10]`, `POINT_VALUES` = rank
1,2,3 -> -3 and ranks 4..10 -> themselves. Make `history` entries like
`"p played X"` / `"p2nd wins N"`; at minimum it must never throw.

## Conventions

Pure functions only: no module-level mutable state, no Math.random, use rng()
for all shuffle randomness, never mutate inputs.