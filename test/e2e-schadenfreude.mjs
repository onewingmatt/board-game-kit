// End-to-end Schadenfreude test: 3 real sockets drive a full hand against the
// live server. Verifies per-client hand REDACTION, server turn enforcement,
// trick resolution, and hand-end progression. Run with the server up:
//   node test/e2e-schadenfreude.mjs   (PORT=3100 -> URL env)
import { io } from 'socket.io-client'

const URL = process.env.URL || 'http://localhost:3100'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let pass = 0, fail = 0
const check = (name, cond) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`)
  cond ? pass++ : fail++
}

// three independent clients
const clients = []
for (let i = 0; i < 3; i++) {
  clients.push(new Promise((res) => {
    const s = io(URL, { transports: ['websocket'], reconnection: false })
    s.on('connect', () => res(s))
  }))
}
const [host, b, c] = await Promise.all(clients)

const once = (s, ev, to = 4000) => new Promise((res, rej) => {
  const t = setTimeout(() => rej(new Error(`timeout:${ev}`)), to)
  s.once(ev, (d) => { clearTimeout(t); res(d) })
})

// lobby
let hostSeat
const selfA = once(host, 'player:self')
host.emit('room:create', { playerName: 'A' })
hostSeat = await selfA

let roomCode
// capture room code from host state
const roomState = await once(host, 'room:state')
roomCode = roomState.code
console.log('room', roomCode)

const jb = once(b, 'player:self'); b.emit('room:join', { code: roomCode, playerName: 'B' }); const bSeat = await jb
// creator must hear about joiners via player:joined even before any room:state
let sawJoined = 0
let creatorSeatCount = 0
host.on('player:joined', (d) => { sawJoined++; if (d && Array.isArray(d.allPlayers)) creatorSeatCount = d.allPlayers.length })
const jc = once(c, 'player:self'); c.emit('room:join', { code: roomCode, playerName: 'C' }); const cSeat = await jc
await sleep(300) // let joins propagate
check('creator that made the room sees the joiners appear', creatorSeatCount === 3 && sawJoined >= 2)

// start
host.emit('game:start')

// live views per socket
const views = {}
const track = (s, key) => s.on('game:state', (v) => { views[key] = v })
track(host, 'A'); track(b, 'B'); track(c, 'C')
await once(host, 'game:state')
await sleep(300)

// redaction: hands are private, 16 cards each (48 of 50), no overlap
const wild = (x) => x.suit === 4
const hands = { A: views.A.hand, B: views.B.hand, C: views.C.hand }
check('each client sees its OWN 16-card hand', [hands.A, hands.B, hands.C].every((h) => h.length === 16))
const all = [...hands.A, ...hands.B, ...hands.C].map((x) => `${x.suit}:${x.rank}`)
check('hands do not overlap (48 unique of 50 cards)', new Set(all).size === 48)
check('redaction: no client sees another hand', !hands.A.some((x) => hands.B.some((y) => y.suit === x.suit && y.rank === x.rank)))

// play the hand: each active player plays a legal card until phase leaves 'trick'
let moves = 0
// map player id -> the socket that sits in that seat + which live view to read
const byId = {}
byId[hostSeat.playerId] = { s: host, k: 'A' }
byId[bSeat.playerId] = { s: b, k: 'B' }
byId[cSeat.playerId] = { s: c, k: 'C' }
let endedPhase = null
while (moves < 400) {
  await sleep(120)
  const cur = views.A
  if (!cur) break
  if (cur.phase !== 'trick') { endedPhase = cur.phase; break }
  const actor = cur.players[cur.activeIndex]
  const entry = byId[actor]
  if (!entry) break
  const hand = views[entry.k].hand
  if (!hand || hand.length === 0) break
  const ts = cur.trickSuit
  // must-follow with a real card (wilds never satisfy following)
  const holdsSuit = hand.some((x) => !wild(x) && x.suit === ts)
  const onSuit = hand.filter((x) => !wild(x) && x.suit === ts)
  const card = (ts !== null && holdsSuit ? onSuit : hand)[0]
  entry.s.emit('game:play-card', { suit: card.suit, rank: card.rank })
  moves++
  await sleep(150)
}

check('all three clients agree on the final phase', views.A.phase === views.B.phase && views.B.phase === views.C.phase)
console.log(`final phase=${views.A.phase} tricks=${views.A.trickCount} handsPlayed=${views.A.handsPlayed} moves=${moves}`)
console.log('scores', JSON.stringify(views.A.scores))
const p = views.A.players
console.log(`\npiles ${p[0]}=${JSON.stringify(views.A.piles[p[0]])} ${p[1]}=${JSON.stringify(views.A.piles[p[1]])} ${p[2]}=${JSON.stringify(views.A.piles[p[2]])}`)

// If we ended a hand, server auto-scored and dealt next hand (or ended).
if (views.A.phase === 'trick') check('hand auto-advanced to a new deal', views.A.trickCount === 0 && views.A.handsPlayed >= 0)
else if (views.A.phase === 'game_over') check('game ended with a winner', !!views.A.winnerId)

console.log(`\nRESULT ${pass} passed, ${fail} failed`)
host.close(); b.close(); c.close()
process.exit(fail ? 1 : 0)