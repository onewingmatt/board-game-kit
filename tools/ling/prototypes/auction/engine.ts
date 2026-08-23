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
  const lots = [...lotValues].sort(() => rng() - 0.5).map(v => ({ id: 0, value: v }));
  return {
    players,
    lots,
    currentLot: lots[0],
    highBid: null,
    activeBidders: [...players],
    scores: {},
    phase: 'bidding',
  };
}

export function placeBid(s: AuctionState, playerId: string, amount: number): AuctionState {
  if (s.phase !== 'bidding') return s;
  const currentActor = s.activeBidders[0];
  if (playerId !== currentActor) return s;
  if (s.highBid === null || amount > s.highBid.amount) {
    const newHighBid = { playerId, amount };
    const newActiveBidders = [...s.activeBidders];
    const newHighBidState = { ...s, highBid: newHighBid, activeBidders: newActiveBidders };
    return { ...newHighBidState, activeBidders: [newActiveBidders[1], ...newActiveBidders.slice(1)] };
  }
  return s;
}

export function pass(s: AuctionState, playerId: string): AuctionState {
  if (s.phase !== 'bidding') return s;
  const currentActor = s.activeBidders[0];
  if (playerId !== currentActor) return s;
  const newActiveBidders = s.activeBidders.filter(id => id !== playerId);
  if (newActiveBidders.length === 0) return s;
  if (newActiveBidders.length === 1) {
    const winner = newActiveBidders[0];
    const newScores = { ...s.scores, [winner]: (s.scores[winner] || 0) + (s.currentLot?.value || 0) };
    return { ...s, activeBidders: newActiveBidders, scores: newScores, phase: 'resolved', currentLot: null, highBid: null };
  }
  const newHighBid = null;
  const newScores = { ...s.scores };
  return { ...s, activeBidders: newActiveBidders, highBid: newHighBid, scores: newScores, phase: 'bidding' };
}

export function resolveLot(s: AuctionState): AuctionState {
  if (s.phase !== 'bidding') return s;
  const newHighBid = null;
  const newActiveBidders = [...s.players];
  const newScores = { ...s.scores };
  const newLots = s.lots.slice(1);
  const newCurrentLot = newLots[0] ?? null;
  return {
    ...s,
    highBid: newHighBid,
    activeBidders: newActiveBidders,
    scores: newScores,
    lots: newLots,
    currentLot: newCurrentLot,
    phase: newLots.length > 0 ? 'bidding' : 'ended',
  };
}