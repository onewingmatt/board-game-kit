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
let prevView = null // previous game view, for event diffing
let feed = [] // live "what happened" strip (newest first)
let pulseSeat = { id: null, until: 0 } // seat to pulse on trick win
let flashMap = {} // playerId -> ms-epoch to flash their score
const FEED_MAX = 8

function isWildCard(c) { return Number(c.suit) === 4 }
function cardName(c) { return (isWildCard(c) ? '★' : SUIT[c.suit].g) + c.rank }
function cardEl(card) {
  const wild = isWildCard(card)
  const s = wild ? { c: 'wild', g: '★', l: 'W' } : SUIT[card.suit]
  const el = document.createElement('span')
  el.className = `card ${s.c}`
  el.dataset.suit = card.suit
  el.dataset.rank = card.rank
  el.innerHTML = `<span class="suit-bar"></span><span class="r">${card.rank}</span><span class="g">${s.g}</span><span class="l">${s.l}</span>`
  if (card.rank < 0) el.classList.add('bomb') // negatives are the penalty cards
  if (wild) el.classList.add('is-wild')
  return el
}

function nameOf(id) {
  const p = room?.players.find((x) => x.id === id)
  return p ? p.name : id
}

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

// ---- synthesized sound (no asset files) ----
let audioCtx = null
let soundOn = true
try { soundOn = localStorage.getItem('schaden-sound') !== 'off' } catch {}
function ac() {
  if (!audioCtx) {
    try { audioCtx = new (window.AudioContext || window.webkitAudioContext)() } catch { return null }
  }
  if (audioCtx.state === 'suspended') audioCtx.resume()
  return audioCtx
}
function setSound(on) {
  soundOn = !!on
  try { localStorage.setItem('schaden-sound', soundOn ? 'on' : 'off') } catch {}
  const b = $('#volBtn')
  if (b) b.textContent = soundOn ? '🔊 sound' : '🔇 muted'
  if (!soundOn && audioCtx) audioCtx.suspend()
  else if (soundOn) ac()
}
// start audio on first user gesture (autoplay policy)
function armAudio() {
  const c = ac()
  if (!c) return
  const resume = () => { if (soundOn) c.resume() }
  document.addEventListener('pointerdown', resume, { once: true })
  document.addEventListener('keydown', resume, { once: true })
  if (!soundOn && audioCtx) audioCtx.suspend()
}
function blip(freq, when, dur, type, gain) {
  if (!soundOn) return
  const c = ac()
  if (!c) return
  const t0 = c.currentTime + when
  const osc = c.createOscillator()
  const g = c.createGain()
  osc.type = type || 'sine'
  osc.frequency.value = freq
  g.gain.setValueAtTime(gain || 0.05, t0)
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
  osc.connect(g).connect(c.destination)
  osc.start(t0)
  osc.stop(t0 + dur + 0.02)
}
function sndPlay() { blip(520, 0, 0.09, 'triangle', 0.06) }      // a card lands
function sndWin() { blip(392, 0, 0.12, 'sine', 0.07); blip(587, 0.11, 0.18, 'sine', 0.07) } // trick won (G->D)
function sndBust() { blip(196, 0, 0.4, 'sawtooth', 0.06); blip(147, 0.28, 0.45, 'sawtooth', 0.05) } // doom
function sndHand() { blip(523, 0, 0.1, 'sine', 0.06); blip(784, 0.12, 0.14, 'sine', 0.06) } // hand scored

// ---- long-running timestamped log ----
let loglines = []
const LOG_CAP = 200
function logStamp() {
  const d = new Date()
  const p = (n) => String(n).padStart(2, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}
function pushLog(cls, html) {
  loglines.push({ cls, t: logStamp(), html })
  if (loglines.length > LOG_CAP) loglines.splice(0, loglines.length - LOG_CAP)
}
function renderLog() {
  const el = $('#log')
  if (!el) return
  const lastScroll = el.scrollTop, atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 24
  el.innerHTML = loglines.map((l) =>
    `<span class="ln ${l.cls}"><time>${l.t}</time><span class="lt">${l.html}</span></span>`).join('')
  if (atBottom) el.scrollTop = el.scrollHeight
}

// ---- live event feed ----
function pushFeed(cls, html) {
  feed.unshift({ cls, html, t: Date.now() })
  if (feed.length > FEED_MAX) feed.length = FEED_MAX
}
function renderFeed() {
  const el = $('#feed')
  if (!el) return
  el.innerHTML = feed.map((f) => `<span class="fe ${f.cls}">${f.html}</span>`).join('')
}

// Diff prev vs next game view -> a list of events: what just HAPPENED.
function diffEvents(p, n) {
  const evs = []
  if (!p || p.phase !== 'trick') return evs
  // a new play(s) landed this tick
  const prevN = p.currentTrick ? p.currentTrick.length : 0
  if (n.currentTrick.length > prevN) {
    const newest = n.currentTrick.slice(prevN)
    for (const t of newest) {
      const who = nameOf(t.playerId)
      const card = cardName(t.card)
      evs.push({ kind: 'play', html: `<b>${esc(who)}</b> plays ${card}` })
    }
  }
  // a trick resolved: the current trick had plays last tick and is now empty
  // (a resolved trick clears currentTrick and sets lastTrick; winner may repeat)
  if (n.currentTrick.length === 0 && (p.currentTrick.length > 0) && n.lastTrick) {
    const winner = nameOf(n.lastTrick.winnerId)
    evs.push({ kind: 'trick', html: `<b>${esc(winner)}</b> takes the trick` })
  }
  // scoring / busts
  if (n.phase === 'hand_over' || n.phase === 'game_over') {
    for (const pid of n.players) {
      const before = (p.scores && p.scores[pid]) ?? 0
      const after = (n.scores && n.scores[pid]) ?? 0
      if (after !== before) {
        const who = nameOf(pid)
        if (after > 40) evs.push({ kind: 'bust', html: `<b>${esc(who)}</b> crosses 40 at <b>${after}</b>` })
        else evs.push({ kind: 'score', html: `<b>${esc(who)}</b> now <b>${after}</b>`, pid, delta: after - before })
      }
    }
  }
  return evs
}

// Hand-boundary + final-result log entries (deal starts, game over), from prev/next view.
function metaEvents(p, n) {
  const out = []
  const pHands = p ? (p.handsPlayed ?? 0) : 0
  if (p && n.handsPlayed > pHands) {
    const scores = n.players.map((pid) => `${esc(nameOf(pid))} ${n.scores[pid] ?? 0}`).join(' · ')
    out.push({ cls: 'deal', html: `Hand ${n.handsPlayed} scored — ${scores}` })
    sndHand()
  } else if (!p) {
    out.push({ cls: 'deal', html: 'New deal' })
  }
  if (n.phase === 'game_over' && n.winnerId) {
    const w = n.scores[n.winnerId] ?? 0
    const survivors = n.players.filter((x) => (n.scores[x] ?? 0) <= 40)
    let desc = survivors.length === 1 ? 'everyone else busted' : 'highest under 40'
    if (survivors.length === 0) desc = 'lowest score wins'
    out.push({ cls: 'over', html: `<b>${esc(nameOf(n.winnerId))}</b> wins at <b>${w}</b> — ${desc}` })
  }
  return out
}

// Apply events: feed them, pulse/seats, play sounds, timestamp the log.
function consume(evs) {
  const now = Date.now()
  let trickWin = false
  for (const e of evs) {
    if (e.kind === 'play') { pushFeed('play', '<span class="evc">♣</span>' + e.html); pushLog('play', e.html); sndPlay() }
    else if (e.kind === 'trick') { pushFeed('trick', '<span class="evc">◆</span>' + e.html); pushLog('trick', e.html); sndWin(); trickWin = true }
    else if (e.kind === 'score') { pushFeed('score', '<span class="evc">+</span>' + e.html); pushLog('score', e.html); flashMap[e.pid] = now + 900 }
    else if (e.kind === 'bust') { pushFeed('bust', '<span class="evc">⚠</span>' + e.html); pushLog('bust', e.html); sndBust() }
  }
  if (trickWin && view && view.lastTrick) {
    pulseSeat = { id: view.lastTrick.winnerId, until: now + 1400 }
  }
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
  const hasSuit = view.hand.some((c) => !isWildCard(c) && c.suit === view.trickSuit)
  const allowed = view.hand.filter((c) => (hasSuit ? !isWildCard(c) && c.suit === view.trickSuit : true))
  return new Set(allowed.map(k))
}

// -------- game --------
function renderGame() {
  if (!view) return
  $('#view-lobby').classList.add('hid')
  $('#view-game').classList.remove('hid')
  $('#gCode').textContent = room?.code ?? ''
  $('#handNum').textContent = view.handsPlayed + 1

  // seats — pulse the seat that just won a trick, flash a score that just grew
  const now = Date.now()
  const pulseId = pulseSeat.id && now < pulseSeat.until ? pulseSeat.id : null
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
      const pulseCls = pulseId === pid ? ' pulse' : ''
      const flashCls = (flashMap[pid] ?? 0) > now ? ' flash' : ''
      return `<div class="seat ${active ? 'active' : ''}${pulseCls}">\n        <span class="score${flashCls}">${scoreVal}${risk}</span>\n        <span class="nm">${isMe ? '▶ ' : ''}${nameOf(pid)}</span>${botBadge}${disc}\n        <div class="pile">${pile}</div>\n      </div>`
    })
    .join('')
  renderFeed()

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
  const sortedHand = [...view.hand].sort((a, b) => a.suit - b.suit || a.rank - b.rank)
  const handKey = sortedHand.map(c=>`${c.suit}:${c.rank}`).join('|')
  const isNewDeal = handKey !== lastHandKey && view.trickCount===0 && view.currentTrick.length===0
  if (isNewDeal) lastHandKey = handKey
  for (let i=0; i<sortedHand.length; i++) {
    const c = sortedHand[i]
    const el = cardEl(c)
    const ok = legal.has(`${c.suit}:${c.rank}`)
    el.classList.add(ok ? 'legal' : 'illegal')
    if (isNewDeal) { el.classList.add('dealing'); el.style.animationDelay = `${i*38}ms` }
    if (ok) el.addEventListener('click', () => socket.emit('game:play-card', { suit: c.suit, rank: c.rank }))
    handEl.appendChild(el)
  }

  // history log — timestamped event log (renderLog reads loglines)
  renderLog()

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
    const wScore = view.scores[view.winnerId]
    const survivors = view.players.filter((p) => (view.scores[p] ?? 0) <= 40)
    const allBust = survivors.length === 0
    let desc
    if (allBust) desc = 'everyone crossed 40 — lowest score wins'
    else if (survivors.length === 1) desc = 'everyone else crossed 40'
    else desc = 'the highest under 40'
    const won = view.winnerId === view.me
    banner.className = 'banner ' + (won ? 'win' : '')
    banner.textContent = (won ? 'YOU win' : nameOf(view.winnerId) + ' wins') +
      ' at ' + wScore + ' — ' + desc
    banner.classList.remove('hid')
  } else {
    banner.classList.add('hid')
  }
}

let lastHandKey = ''
function render() {
  const app = document.getElementById('app')
  if (app) app.classList.toggle('lobby-mode', !view)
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
  socket.on('game:state', (v) => {
    const evs = diffEvents(prevView, v)
    const metas = metaEvents(prevView, v)
    view = v
    prevView = v
    consume(evs)
    for (const m of metas) pushLog(m.cls, m.html)
    render()
  })
  socket.on('game:over', (v) => {
    const evs = diffEvents(prevView, v)
    const metas = metaEvents(prevView, v)
    view = v
    prevView = v
    consume(evs)
    for (const m of metas) pushLog(m.cls, m.html)
    render()
  })
  socket.on('error', (d) => toast(d.message || 'Error'))
  armAudio()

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
  $('#start').addEventListener('click', () => { feed = []; loglines = []; prevView = null; socket.emit('game:start') })
  $('#rulesBtn').addEventListener('click', () => $('#rulesModal').classList.remove('hid'))
  $('#rulesClose').addEventListener('click', () => $('#rulesModal').classList.add('hid'))
  $('#rulesModal').addEventListener('click', (e) => { if (e.target === $('#rulesModal')) $('#rulesModal').classList.add('hid') })
  $('#restart').addEventListener('click', () => { feed = []; loglines = []; prevView = null; socket.emit('game:restart') })
  $('#volBtn').addEventListener('click', () => setSound(!soundOn))
  const vb = $('#volBtn')
  if (vb) vb.textContent = soundOn ? '🔊 sound' : '🔇 muted'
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
