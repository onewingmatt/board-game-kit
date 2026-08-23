function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}
function cardHTML(card) {
  const suitGlyphs = ['♠', '♥', '◆', '♣']
  const suitLetters = ['S', 'H', 'D', 'C']
  const suitIdx = card.suit | 0
  const rank = card.rank | 0
  const isBomb = rank <= 3
  const glyph = suitGlyphs[suitIdx] || '♠'
  const letter = suitLetters[suitIdx] || 'S'
  const cls = 'card s' + suitIdx + (isBomb ? ' bomb' : '')
  return '<span class="' + cls + '" data-suit="' + suitIdx + '" data-rank="' + rank + '"><span class="suit-bar"></span><span class="r">' + rank + '</span><span class="g">' + glyph + '</span><span class="l">' + letter + '</span></span>'
}
function lobbyHTML(room) {
  const code = esc(room.code || '')
  const players = room.players || []
  const min = room.minPlayers || 3
  const need = players.length < min
  const seats = players.map(p => {
    const away = p.disconnected ? ' <span class="muted">(away)</span>' : ''
    const bot = p.isBot ? ' <span class="muted">🤖 ' + esc(p.difficulty || 'medium') + '</span>' : ''
    return '<div class="seat" data-id="' + esc(p.id) + '">' + esc(p.name || p.id) + away + bot + '</div>'
  }).join('')
  const dis = need ? ' disabled' : ''
  const hint = need ? '<span class="muted">need 3-5 players</span>' : ''
  return '<div class="lobby"><div class="room-code" id="roomCodeSpan">' + code + '</div><div class="seats">' + seats + '</div><div class="controls"><button id="startGameBtn"' + dis + '>' + (need ? 'need 3-5 players' : 'Start game') + '</button>' + hint + '<button id="copyCodeBtn">copy code</button></div></div>'
}
function gameHTML(view, room, legalSet) {
  const players = view.players || []
  const scores = view.scores || {}
  const piles = view.piles || {}
  const currentTrick = view.currentTrick || []
  const trickSuit = view.trickSuit
  const activeIndex = view.activeIndex | 0
  const trickCount = view.trickCount | 0
  const handsPlayed = view.handsPlayed | 0
  const winnerId = view.winnerId
  const phase = view.phase
  const me = view.me
  const hand = view.hand || []
  const code = esc((room && room.code) || '')
  const suitNames = ['Spades', 'Hearts', 'Diamonds', 'Clubs']
  const seatHTML = players.map((pid, i) => {
    const rp = (room && room.players || []).find(x => x.id === pid)
    const name = esc((rp && rp.name) || pid)
    const sc = scores[pid] ?? 0
    const cards = (piles[pid] || []).map(c => cardHTML(c)).join('')
    const activeClass = i === activeIndex && phase !== 'game_over' ? ' active' : ''
    const viewerMark = pid === me ? ' ▶' : ''
    const away = rp && rp.disconnected ? ' <span class="muted">(away)</span>' : ''
    const bot = rp && rp.isBot ? ' <span class="muted">🤖</span>' : ''
    return '<div class="seat' + activeClass + '" data-id="' + esc(pid) + '"><span class="nm">' + name + viewerMark + '</span>' + away + bot + '<span class="score">' + sc + '</span><div class="pile">' + cards + '</div></div>'
  }).join('')
  const trickHTML = currentTrick.length
    ? currentTrick.map(t => {
        const rp = (room && room.players || []).find(x => x.id === t.playerId)
        const who = esc((rp && rp.name) || t.playerId)
        return '<div class="play">' + cardHTML(t.card) + '<div class="who">' + who + '</div></div>'
      }).join('')
    : '<span class="muted">lead anything</span>'
  const sortedHand = [...hand].sort((a, b) => a.suit - b.suit || a.rank - b.rank)
  const handHTML = sortedHand.map(c => {
    const key = c.suit + ':' + c.rank
    const ok = legalSet && legalSet.has(key)
    const cls = ok ? 'legal' : 'illegal'
    return '<span class="' + cls + '" data-suit="' + c.suit + '" data-rank="' + c.rank + '">' + cardHTML(c) + '</span>'
  }).join('')
  let status = ''
  if (phase === 'trick') {
    const actor = players[activeIndex]
    const isMe = actor === me
    const actorName = esc(((room && room.players || []).find(x => x.id === actor) || {}).name || actor || '')
    if (trickSuit === null) status = (isMe ? '<b>YOUR TURN</b> — You lead' : actorName + ' leads') + ' · Trick ' + (trickCount + 1)
    else status = (isMe ? '<b>YOUR TURN</b> — must follow ' + suitNames[trickSuit] : actorName + '\'s turn · must follow ' + suitNames[trickSuit]) + ' · Trick ' + (trickCount + 1)
  } else if (phase === 'hand_over') status = 'Hand ' + handsPlayed + ' scored — dealing next hand…'
  else if (phase === 'game_over') status = 'Game over — Hand ' + handsPlayed
  let banner = ''
  if (phase === 'game_over' && winnerId) {
    const rp = (room && room.players || []).find(x => x.id === winnerId)
    const wName = esc((rp && rp.name) || winnerId)
    const wScore = scores[winnerId] ?? 0
    const youWin = winnerId === me ? ' — YOU WIN' : ''
    banner = '<div class="banner win">Winner: ' + wName + ' at ' + wScore + youWin + '</div>'
  }
  return '<div class="game"><div class="row seats">' + seatHTML + '</div>' + banner + '<div class="pane"><div id="status">' + status + '</div><div class="trick" id="trick">' + trickHTML + '</div></div><div class="pane"><div class="muted">Your hand — click a legal card to play</div><div class="hand" id="hand">' + handHTML + '</div></div><div class="muted">Hand ' + (handsPlayed + 1) + ' · Room ' + code + '</div><div class="muted" style="margin-top:6px">' + (view.history || []).slice(-4).map(esc).join(' · ') + '</div></div>'
}
window.SchadenUI = { cardHTML, lobbyHTML, gameHTML }
