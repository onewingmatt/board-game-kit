// Barrel — keeps `shared/engines/schadenfreude.js` a single stable import for
// test/server, regardless of how the engine is split into modules.
export * from './types.js'
export { cardPoints, buildDeck, newGame, dealNextHand } from './setup.js'
export { playCard } from './play.js'
export { scoreHand } from './score.js'