export type Rng = () => number;
export interface Lot { id: number; value: number; }
export interface Bid { playerId: string; amount: number; }
export type Phase = 'bidding' | 'resolved' | 'ended';
export interface AuctionState {
  players: string[];
  lots: Lot[];
  currentLot: Lot | null;
  highBid: Bid | null;
  activeBidders: string[];
  scores: Record<string, number>;
  phase: Phase;
}

export function newAuction(players: string[], lotValues: number[], rng: Rng): AuctionState {
  // Fisher-Yates shuffle with the injected rng (sort-comparator is not uniform)
  const pool = lotValues.map((value, id) => ({ id, value }))
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[pool[i], pool[j]] = [pool[j], pool[i]]
  }
  const scores: Record<string, number> = {}
  for (const p of players) scores[p] = 0
  return {
    players,
    lots: pool,
    currentLot: pool[0] ?? null,
    highBid: null,
    activeBidders: [...players],
    scores,
    phase: 'bidding',
  }
}

export function placeBid(s: AuctionState, playerId: string, amount: number): AuctionState {
  if (s.phase !== 'bidding') return s;
  const currentActor = s.activeBidders[0];
  if (playerId !== currentActor) return s;
  if (s.highBid === null || amount > s.highBid.amount) {
    const newHighBid = { playerId, amount };
    const rotate = [...s.activeBidders.slice(1), s.activeBidders[0]];
    return { ...s, highBid: newHighBid, activeBidders: rotate };
  }
  return s;
}

export function pass(s: AuctionState, playerId: string): AuctionState {
  if (s.phase !== 'bidding') return s;
  const currentActor = s.activeBidders[0];
  if (playerId !== currentActor) return s;
  if (s.activeBidders.length === 1) return s; // last bidder cannot pass
  const newActiveBidders = s.activeBidders.filter(id => id !== playerId);
  if (newActiveBidders.length === 1) {
    const winner = newActiveBidders[0];
    const newScores = { ...s.scores, [winner]: (s.scores[winner] || 0) + (s.currentLot?.value || 0) };
    return { ...s, activeBidders: newActiveBidders, scores: newScores, phase: 'resolved' };
  }
  return { ...s, activeBidders: newActiveBidders };
}

export function resolveLot(s: AuctionState): AuctionState {
  if (s.phase === 'ended') return s;
  const newLots = s.lots.slice(1);
  const players = s.players;
  const scores = { ...s.scores };
  return {
    ...s,
    highBid: null,
    activeBidders: [...players],
    scores,
    lots: newLots,
    currentLot: newLots[0] ?? null,
    phase: newLots.length > 0 ? 'bidding' : 'ended',
  };
}