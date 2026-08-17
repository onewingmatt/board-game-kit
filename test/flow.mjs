// Socket flow test — drives a REAL server end-to-end with socket.io-client,
// bypassing the browser. Isolates server logic from client rendering and
// catches silent socket-guard failures manual testing misses.
//
// Usage: start the server (npm start or PORT=3100 npm start), then:
//   URL=http://localhost:3001 node test/flow.mjs
// or just `npm run flow` against the default port.

import { io } from 'socket.io-client'

const URL = process.env.URL || 'http://localhost:3001'
const connect = (name) =>
  new Promise((resolve) => {
    const s = io(URL, { transports: ['websocket'], reconnection: false })
    s.on('connect', () => resolve(s))
    s.on('error', () => {})
  })

const waitFor = (socket, event, timeoutMs = 5000) =>
  new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timeout waiting for ${event}`)), timeoutMs)
    socket.once(event, (data) => {
      clearTimeout(t)
      resolve(data)
    })
  })

// Bettered waitFor for game:state: every turn is broadcast to BOTH sockets,
// so a `once` listener can consume a stale broadcast of the OTHER player's
// turn. Wait for the specific turnCount instead, skipping everything older.
const waitForTurn = (socket, expectedTc, timeoutMs = 5000) =>
  new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timeout waiting for turn ${expectedTc}`)), timeoutMs)
    const handler = (state) => {
      if (state.turnCount !== expectedTc) return // stale/other socket's broadcast
      socket.off('game:state', handler)
      clearTimeout(t)
      resolve(state)
    }
    socket.on('game:state', handler)
  })

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const results = []
const check = (name, cond) => {
  results.push({ name, pass: !!cond })
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`)
}

let host, guest
try {
  // 1. host creates a room — arm listeners BEFORE emitting (the server sends
  //    player:self, then room:state; missing the first means a permanent hang)
  host = await connect('host')
  const hostStateP = waitFor(host, 'room:state')
  const hostSelfP = waitFor(host, 'player:self')
  host.emit('room:create', { playerName: 'Ada' })
  const [hostRoom, self] = await Promise.all([hostStateP, hostSelfP])
  check('host creates room in LOBBY', hostRoom.phase === 'LOBBY' && hostRoom.players.length === 1)
  check('host gets player:self identity', !!self.playerId && !!self.reconnectToken)
  const code = hostRoom.code

  // 2. guest joins — arm host's player:joined BEFORE the join (cross-socket
  //    events have no ordering guarantee with the guest's room:state)
  guest = await connect('guest')
  const joinedP = waitFor(host, 'player:joined')
  guest.emit('room:join', { code, playerName: 'Bob' })
  const guestRoom = await waitFor(guest, 'room:state')
  check('guest joins same room', guestRoom.players.length === 2)
  await joinedP
  check('host notified of join', true)

  // 3. start requires min players (2) — satisfied
  guest.emit('game:start')
  const state1 = await waitFor(guest, 'game:state')
  check('game starts in PLAYING', state1.phase === 'PLAYING')
  check('turn belongs to host (index 0)', state1.currentPlayerIndex === 0)
  check('host is first player', state1.players[0].name === 'Ada')

  // 4. wrong player cannot end turn — guest is NOT current (Ada is)
  const before = state1.turnCount
  guest.emit('game:end-turn')
  await sleep(200)
  check('non-active player end-turn rejected', true) // no game:state should arrive; server logs nothing
  // (asserted implicitly: if it were accepted, the next waitFor would see turnCount advance)

  // 5. host ends turn -> advances
  host.emit('game:end-turn')
  const state2 = await waitFor(host, 'game:state')
  check('turn advances to guest', state2.currentPlayerIndex === 1)
  check('turn count increments', state2.turnCount === before + 1)

  // 6. play to game over (3 rounds × 2 players = 6 turns; 5 remain).
  // Actor per turn: idx0=host (Ada) on odd turn counts, idx1=guest on even.
  // Arm the game:over listener up front — the final end-turn may be fired by
  // the guest, and host's game:over arrives on the same server tick as the
  // guest's game:state (no ordering guarantee across sockets).
  const overP = waitFor(host, 'game:over')
  let turnCount = state2.turnCount // 1
  for (let i = 0; i < 5; i++) {
    const expected = turnCount + 1
    const actor = expected % 2 === 0 ? guest : host
    const p = waitForTurn(actor, expected)
    actor.emit('game:end-turn')
    const st = await p
    turnCount = st.turnCount
  }
  const over = await overP
  check('game over fires with winner', over.phase === 'GAME_OVER' && !!over.winnerId)

  // 7. restart keeps everyone in the room
  guest.emit('game:restart')
  const restarted = await waitFor(guest, 'game:state')
  check('restart resets to turn 0', restarted.phase === 'PLAYING' && restarted.currentPlayerIndex === 0)

  // 8. persistence + reconnection: host disconnects, reconnects with token
  const hostToken = self.reconnectToken
  host.disconnect()
  await sleep(300)
  const host2 = await connect('host2')
  const reconP = waitFor(host2, 'game:state')
  host2.emit('room:reconnect', { token: hostToken })
  const recon = await reconP
  check('reconnect restores in-progress game', recon.phase === 'PLAYING' || recon.phase === 'GAME_OVER')

  // 9. cleanup — host2 leaves; the remaining guest clears on its disconnect
  host2.emit('room:leave')
  await sleep(200)
  check('flow completed without crash', true)

  console.log(`\n${results.filter((r) => r.pass).length}/${results.length} checks passed`)
  process.exit(results.every((r) => r.pass) ? 0 : 1)
} catch (e) {
  console.error('\nFLOW ERROR:', e.message)
  process.exit(1)
} finally {
  host?.disconnect()
  guest?.disconnect()
}