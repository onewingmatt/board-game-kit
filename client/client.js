// Minimal vanilla client — demonstrates the full loop (create/join → start →
// turn → game over → restart) so the skeleton is runnable end-to-end with
// zero build steps. For a real game, replace this with your UI (recent builds
// use React 19 + Vite; the server/shared/test layers carry over unchanged).

const socket = io()
const $ = (id) => document.getElementById(id)

let meId = null
let currentRoom = null

const TOKEN_KEY = 'bgkit-token'
const stored = localStorage.getItem(TOKEN_KEY)

function showToast(msg) {
  const t = $('toast')
  t.textContent = msg
  t.classList.remove('hidden')
  setTimeout(() => t.classList.add('hidden'), 4000)
}

function render() {
  const room = currentRoom
  const inRoom = !!room && room.players.some((p) => p.id === meId)
  $('screen-lobby').classList.toggle('hidden', inRoom)
  $('screen-room').classList.toggle('hidden', !(inRoom && room.phase === 'LOBBY'))
  $('screen-game').classList.toggle('hidden', !(inRoom && room.phase !== 'LOBBY'))
  if (!inRoom || !room) return

  if (room.phase === 'LOBBY') {
    $('room-code').textContent = room.code
    $('room-count').textContent = `${room.players.length} player(s)`
    const list = $('player-list')
    list.innerHTML = ''
    for (const p of room.players) {
      const li = document.createElement('li')
      li.textContent = p.name + (p.isBot ? ' (bot)' : '') + (p.id === meId ? ' — you' : '')
      if (p.id === meId) li.classList.add('you')
      list.appendChild(li)
    }
    $('btn-start').disabled = room.players.length < (room.minPlayers || 2)
  }
}

function renderGame(state) {
  if (!state) return
  const active = state.players[state.currentPlayerIndex]
  $('game-turn').textContent = state.phase === 'GAME_OVER'
    ? `Game over — ${state.players.find((p) => p.id === state.winnerId)?.name ?? '?'} wins`
    : `${active?.name ?? '?'}'s turn (turn ${state.turnCount + 1})`
  $('game-scores').textContent = state.players.map((p) => `${p.name}: ${p.score}`).join('  ·  ')
  const log = $('game-log')
  log.innerHTML = ''
  for (const entry of state.log) {
    const div = document.createElement('div')
    div.textContent = entry.text
    log.appendChild(div)
  }
  log.scrollTop = log.scrollHeight
  $('btn-end-turn').classList.toggle('hidden', state.phase !== 'PLAYING')
  $('btn-end-turn').disabled = state.phase !== 'PLAYING' || active?.id !== meId
  $('btn-again').classList.toggle('hidden', state.phase !== 'GAME_OVER')
}

// ── socket events ─────────────────────────────────────────────────────────
socket.on('room:state', (room) => {
  currentRoom = room
  render()
})

socket.on('player:joined', ({ allPlayers }) => {
  if (currentRoom) currentRoom.players = allPlayers
  render()
})

socket.on('player:self', ({ playerId, reconnectToken }) => {
  meId = playerId
  localStorage.setItem(TOKEN_KEY, reconnectToken)
  render()
})

socket.on('game:state', (state) => renderGame(state))
socket.on('game:over', (state) => renderGame(state))
socket.on('error', (data) => showToast(data.message))

// ── actions ───────────────────────────────────────────────────────────────
$('btn-create').onclick = () => {
  const name = $('player-name').value.trim() || 'Player 1'
  socket.emit('room:create', { playerName: name })
}
$('btn-join').onclick = () => {
  const name = $('player-name').value.trim() || 'Player 1'
  const code = $('join-code').value.trim().toUpperCase()
  if (!code) return showToast('Enter a room code')
  socket.emit('room:join', { code, playerName: name })
}
$('btn-start').onclick = () => socket.emit('game:start')
$('btn-end-turn').onclick = () => socket.emit('game:end-turn')
$('btn-again').onclick = () => socket.emit('game:restart')
$('btn-leave').onclick = () => { socket.emit('room:leave'); currentRoom = null; meId = null; localStorage.removeItem(TOKEN_KEY); render() }
$('btn-copy').onclick = () => {
  if (!currentRoom) return
  navigator.clipboard.writeText(`${location.origin}?code=${currentRoom.code}`).then(
    () => showToast('Link copied — open in another tab and join'),
    () => showToast('Copy failed'),
  )
}

// Reconnect on load using the stored token — 3s timeout guards stale tokens
if (stored) {
  socket.emit('room:reconnect', { token: stored })
  setTimeout(() => {
    if (!currentRoom) localStorage.removeItem(TOKEN_KEY)
  }, 3000)
}