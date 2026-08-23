// Schadenfreude client — vanilla, talks to the kit Socket.IO server.
const $ = (s) => document.querySelector(s)
const $$ = (s) => [...document.querySelectorAll(s)]

// Suits are distinguished by SYMBOL + LETTER first, color second — colour-blind
// players read the shape, not the hue.
const SUIT = [
  { l: 'S', g: '♠', c: 's0' },
  { l: 'H', g: '♥', c: 's1' },
  { l: 'D', g: '◆', c: 's2' },
  { l: 'C', g: '♣', c: 's3' },
]

let socket
let seat = null // { playerId, token } persisted for reconnect
let room = null
let view = null // SchadenfreudeView

function cardEl(card) {
  const s = SUIT[card.suit]
  const el = document.createElement('span')
  el.className = `card ${s.c}`
  el.dataset.suit = card.suit
  el.dataset.rank = card.rank
  el.innerHTML = `<span class="suit-bar"></span><span class="r">${card.rank}</span><span class="g">${s.g}</span><span class="l">${s.l}</span>`
  if (card.rank <= 3) el.classList.add('bomb')
  return el
}

function nameOf(id) {
  const p = room?.players.find((x) => x.id === id)
  return p ? p.name : id
}

// Engine history uses compact ids + "suit:rank" codes; render them as names + cards.
function fmtLog(line) {
  let s = line
    .replace(/p[0-9a-f]{8}/g, (m) => nameOf(m))
    .replace(/([0-3]):([0-9]+)/g, (_, suit, rank) => SUIT[+suit].g + rank)
  return s
}

function toast(msg, ms = 2600) {
  const t = $('#toast')
  t.textContent = msg
  t.style.display = 'block'
  clearTimeout(toast._t)
  toast._t = setTimeout(() => (t.style.display = 'none'), ms)
}

// -------- lobby --------
function renderLobby() {
  $('#view-lobby').classList.remove('hid')
  $('#view-game').classList.add('hid')
  if (!room) return
  $('#roomCode').textContent = room.code
  $('#lobbyRoom').classList.remove('hid')
  const p = room.players.map((x) => {
    const botBadge = x.isBot ? ' <span class="muted">🤖 ' + (x.difficulty || 'medium') + '</span>' : ''
    return `<span class="seat" style="flex:0 1 auto"><span class="nm">${x.name}</span>${botBadge}</span>`
  })
  $('#lobbyPlayers').innerHTML = p.join('')
  $('#start').disabled = room.players.length < room.minPlayers
  const bc = $('#botControls')
  if (bc) bc.style.display = room.players.length >= 5 ? 'none' : 'flex'
}

// Legal moves for MY hand, computed from the public view (server still enforces).
function legalKeys() {
  if (!view || view.phase !== 'trick') return new Set()
  if (view.players[view.activeIndex] !== view.me) return new Set()
  const k = (c) => `${c.suit}:${c.rank}`
  if (view.trickSuit === null) return new Set(view.hand.map(k)) // leading: play anything
  const hasSuit = view.hand.some((c) => c.suit === view.trickSuit)
  const allowed = view.hand.filter((c) => (hasSuit ? c.suit === view.trickSuit : true))
  return new Set(allowed.map(k))
}

// -------- game --------
function renderGame() {
  if (!view) return
  $('#view-lobby').classList.add('hid')
  $('#view-game').classList.remove('hid')
  $('#gCode').textContent = room?.code ?? ''
  $('#handNum').textContent = view.handsPlayed + 1

  // seats
  $('#seats').innerHTML = view.players
    .map((pid, i) => {
      const p = room?.players.find((x) => x.id === pid)
      const active = view.phase !== 'game_over' && i === view.activeIndex
      const isMe = pid === view.me
      const disc = p?.disconnected ? ' <span class="muted">(away)</span>' : ''
      const botBadge = p?.isBot ? ' <span class="muted">🤖</span>' : ''
      const pile = (view.piles[pid] || []).map(cardEl).map((e) => e.outerHTML).join('')
      const scoreVal = view.scores[pid] ?? 0
      const risk = scoreVal > 34 && view.phase !== 'game_over' ? ' <span style="color:var(--bad)">⚠</span>' : ''
      return `<div class="seat ${active ? 'active' : ''}">\n        <span class="score">${scoreVal}${risk}</span>\n        <span class="nm">${isMe ? '▶ ' : ''}${nameOf(pid)}</span>${botBadge}${disc}\n        <div class="pile">${pile}</div>\n      </div>`
    })
    .join('')

  // trick
  const trick =
    view.currentTrick.length === 0
      ? '<span class="muted">new trick — lead anything</span>'
      : view.currentTrick
          .map((t) => `${cardEl(t.card).outerHTML}<div class="who">${nameOf(t.playerId)}</div>`)
          .map((h) => `<div class="play">${h}</div>`)
          .join('')
  $('#trick').innerHTML = trick

  // hand — build DOM nodes with listeners (outerHTML would discard them)
  const handEl = $('#hand')
  handEl.innerHTML = ''
  const legal = legalKeys()
  for (const c of [...view.hand].sort((a, b) => a.suit - b.suit || a.rank - b.rank)) {
    const el = cardEl(c)
    const ok = legal.has(`${c.suit}:${c.rank}`)
    el.classList.add(ok ? 'legal' : 'illegal')
    if (ok) el.addEventListener('click', () => socket.emit('game:play-card', { suit: c.suit, rank: c.rank }))
    handEl.appendChild(el)
  }

  // history log
  const logEl = $('#log')
  if (logEl) {
    const hist = view.history || []
    logEl.innerHTML = hist.slice(-12).map((h) => `<span>${fmtLog(h)}</span>`).join(' · ') || '<span class="muted">—</span>'
  }

  // last completed trick — keep the winner visible until the next play
  const lastTrick = view.lastTrick
  if (lastTrick && lastTrick.plays && lastTrick.plays.length) {
    const who = nameOf(lastTrick.winnerId)
    const cards = lastTrick.plays.map((t) => `<div class="play"><div class="who">${nameOf(t.playerId)}</div>${cardEl(t.card).outerHTML}</div>`).join('')
    $('#lastTrick').innerHTML = `<div class="lastwin"><span class="muted">took the last trick</span> · <b>${who}</b><div class="trick" style="margin-top:6px">${cards}</div></div>`
  } else {
    $('#lastTrick').innerHTML = ''
  }

  // status + winner
  const banner = $('#banner')
  if (view.phase === 'game_over') {
    const won = view.winnerId === view.me
    banner.className = 'banner ' + (won ? 'win' : '')
    const wScore = view.scores[view.winnerId]
    banner.textContent = won
      ? 'YOU win at ' + wScore + ' — the closest under 40'
      : nameOf(view.winnerId) + ' wins at ' + wScore + ' — everyone else crossed 40'
    banner.classList.remove('hid')
  } else {
    banner.classList.add('hid')
  }
  const st = $('#status')
  const actor = view.players[view.activeIndex]
  if (view.phase === 'trick') {
    const meTurn = actor === view.me
    st.className = meTurn ? 'you' : 'muted'
    st.textContent = view.trickSuit === null
      ? (meTurn ? 'You lead. ' : nameOf(actor) + ' leads. ') + 'Trick ' + (view.trickCount + 1)
      : (meTurn ? 'Your turn — must follow ' + SUIT[view.trickSuit].l : nameOf(actor) + "'s turn") +
        ' · trick ' + (view.trickCount + 1)
  } else if (view.phase === 'hand_over') st.textContent = 'Hand scored — dealer rolls again…'
}

function render() {
  if (view) renderGame()
  else renderLobby()
}

// -------- wiring --------
function boot() {
  socket = io()
  socket.on('connect', () => {
    if (seat && !seat._used && seat.token) {
      seat._used = true
      socket.emit('room:reconnect', { token: seat.token })
    }
  })
  socket.on('player:self', (d) => {
    seat = { playerId: d.playerId, token: d.reconnectToken }
    try { localStorage.setItem('schaden-seat', JSON.stringify(seat)) } catch {}
  })
  socket.on('room:state', (r) => { room = r; render() })
  socket.on('player:joined', (d) => {
    if (room && d && Array.isArray(d.allPlayers)) room.players = d.allPlayers
    render()
  })
  socket.on('game:state', (v) => { view = v; render() })
  socket.on('game:over', (v) => { view = v; render() })
  socket.on('error', (d) => toast(d.message || 'Error'))

  $('#create').addEventListener('click', () => {
    socket.emit('room:create', { playerName: $('#name').value.trim() || 'Player' })
  })
  $('#join').addEventListener('click', () => {
    socket.emit('room:join', {
      code: $('#code').value.trim().toUpperCase(),
      playerName: $('#joinName').value.trim() || 'Player',
    })
  })
  $('#copyCode').addEventListener('click', () => {
    navigator.clipboard?.writeText(room?.code || '')
    toast('code copied')
  })
  $('#start').addEventListener('click', () => socket.emit('game:start'))
  $('#restart').addEventListener('click', () => socket.emit('game:restart'))
  $('#leave').addEventListener('click', () => socket.emit('room:leave'))
  const addBot = (d) => socket.emit('room:add-bot', { difficulty: d })
  $('#addBotEasy')?.addEventListener('click', () => addBot('easy'))
  $('#addBotMed')?.addEventListener('click', () => addBot('medium'))
  $('#addBotHard')?.addEventListener('click', () => addBot('hard'))
  $('#removeBot')?.addEventListener('click', () => socket.emit('room:remove-bot'))
}

// restore a seat from a previous visit
try {
  const s = localStorage.getItem('schaden-seat')
  if (s) seat = JSON.parse(s)
} catch {}

boot()
