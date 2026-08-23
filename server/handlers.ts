// Socket handlers — registered ONCE per connection, payloads arrive as emit
// args. Every handler wrapped in try-catch: an unhandled throw freezes that
// socket's handlers for the rest of the session, silently.
// Server validates everything; clients never decide rules.

import type { Server, Socket } from 'socket.io'
import { randomUUID } from 'node:crypto'
import * as rooms from './room-manager.js'
import { saveRoom, deleteRoomRow } from './db.js'
import {
  newGame,
  playCard,
  scoreHand,
  dealNextHand,
  type SchadenfreudeState,
} from '../shared/engines/schadenfreude/index.js'
import { chooseCard } from '../shared/engines/schadenfreude/bot.js'
import type { Card, Room, SchadenfreudeView } from '../shared/types.js'

type IOServer = Server
type IOSocket = Socket

// Bots: timers live at MODULE scope so every socket shares the same table.
// Per-socket maps (inside registerHandlers) would orphan timers when the
// human who triggered them disconnects while bots still need to act.
const botTimers = new Map<string, ReturnType<typeof setTimeout>>()
const clearBotTimer = (code: string) => {
  const t = botTimers.get(code)
  if (t) clearTimeout(t)
  botTimers.delete(code)
}
const scheduleBotForRoom = (io: IOServer, room: Room) => {
  const state = room.game as SchadenfreudeState | null
  if (!state || state.phase !== 'trick') return
  const actorId = state.players[state.activeIndex]
  const actor = room.players.find((p) => p.id === actorId)
  if (!actor?.isBot) return
  clearBotTimer(room.code)
  const diff = (actor.difficulty as 'easy' | 'medium' | 'hard') || 'medium'
  const delay = diff === 'hard' ? 900 : diff === 'easy' ? 700 : 800
  const t = setTimeout(() => runBotForRoom(io, room.code, diff), delay)
  botTimers.set(room.code, t)
}
const runBotForRoom = (io: IOServer, code: string, difficulty: 'easy' | 'medium' | 'hard') => {
  const room = rooms.getRoom(code)
  if (!room) return
  const state = room.game as SchadenfreudeState | null
  if (!state || state.phase !== 'trick') return
  const actorId = state.players[state.activeIndex]
  const card = chooseCard(state, actorId, difficulty, () => Math.random())
  if (!card) { clearBotTimer(code); return }
  let next = playCard(state, actorId, card)
  if (next === state) { clearBotTimer(code); return }
  if (next.phase === 'hand_over') {
    const scored = scoreHand(next)
    next = scored.phase === 'game_over' ? scored : dealNextHand(scored, () => Math.random())
  }
  room.game = next
  room.phase = next.phase === 'game_over' ? 'GAME_OVER' : 'PLAYING'
  saveRoom(room)
  // emitGame lives inside registerHandlers (needs io); mirror it here
  const s = room.game as SchadenfreudeState
  const viewForBot = (viewerId: string): SchadenfreudeView => ({
    players: s.players, scores: s.scores, piles: s.piles,
    currentTrick: s.currentTrick, lastTrick: s.lastTrick, trickSuit: s.trickSuit, trickLeader: s.trickLeader,
    activeIndex: s.activeIndex, trickCount: s.trickCount, handsPlayed: s.handsPlayed,
    winnerId: s.winnerId, phase: s.phase, me: viewerId, hand: s.hands[viewerId] ?? [], history: s.history,
  })
  for (const p of room.players) if (p.socketId) io.to(p.socketId).emit('game:state', viewForBot(p.id))
  if (s.phase === 'game_over') for (const p of room.players) if (p.socketId) io.to(p.socketId).emit('game:over', viewForBot(p.id))
  if (next.phase === 'trick') scheduleBotForRoom(io, room)
  else clearBotTimer(code)
}

export function registerHandlers(io: IOServer, socket: IOSocket): void {
  const safe = (event: string, fn: (...args: unknown[]) => void) => {
    socket.on(event as never, (...args: unknown[]) => {
      try {
        fn(...args)
      } catch (e) {
        console.error(`handler ${event} error:`, e)
        socket.emit('error', { message: 'Internal error' })
      }
    })
  }

  // Broadcast with null-socketId guard — disconnected-but-kept players have
  // socketId === null and io.to(null).emit() silently kills every broadcast.
  const broadcast = (event: string, room: Room, payload: unknown): void => {
    for (const p of room.players) {
      if (p.socketId) io.to(p.socketId).emit(event, payload)
    }
  }

  const sendStateTo = (room: Room, socketId: string | null): void => {
    if (socketId) io.to(socketId).emit('room:state', room)
    else broadcast('room:state', room, room)
  }

  const announceSelf = (room: Room, playerId: string): void => {
    const p = room.players.find((pl) => pl.id === playerId)
    if (p) socket.emit('player:self', { playerId: p.id, reconnectToken: p.reconnectToken })
  }

  // Schadenfreude: hands are private. Each socket gets a view with ONLY its
  // own hand; piles / trick / scores are public (open cards = the game).
  const viewFor = (state: SchadenfreudeState, viewerId: string): SchadenfreudeView => ({
    players: state.players,
    scores: state.scores,
    piles: state.piles,
    currentTrick: state.currentTrick,
    lastTrick: state.lastTrick,
    trickSuit: state.trickSuit,
    trickLeader: state.trickLeader,
    activeIndex: state.activeIndex,
    trickCount: state.trickCount,
    handsPlayed: state.handsPlayed,
    winnerId: state.winnerId,
    phase: state.phase,
    me: viewerId,
    hand: state.hands[viewerId] ?? [],
    history: state.history,
  })

  const emitGame = (room: Room): void => {
    const state = room.game as SchadenfreudeState | null
    if (!state) return
    for (const p of room.players) {
      if (p.socketId) io.to(p.socketId).emit('game:state', viewFor(state, p.id))
    }
    if (state.phase === 'game_over') {
      for (const p of room.players)
        if (p.socketId) io.to(p.socketId).emit('game:over', viewFor(state, p.id))
    }
  }

  const deal = (players: string[]): SchadenfreudeState =>
    newGame(players, () => Math.random())

  // ── lobby ────────────────────────────────────────────────────────────────
  safe('room:create', (payload) => {
    const { playerName } = (payload || {}) as { playerName?: string }
    const room = rooms.createRoom(playerName || 'Player')
    rooms.attachSocket(room, room.players[0].id, socket.id)
    announceSelf(room, room.players[0].id)
    saveRoom(room)
    sendStateTo(room, socket.id)
  })

  safe('room:join', (payload) => {
    const { code, playerName } = (payload || {}) as { code?: string; playerName?: string }
    const room = rooms.getRoom(code || '')
    if (!room) {
      socket.emit('error', { message: 'Room not found' })
      return
    }
    if (rooms.inGame(room)) {
      socket.emit('error', { message: 'Game already started' })
      return
    }
    if (room.players.length >= 5) {
      socket.emit('error', { message: 'Room is full (max 5)' })
      return
    }
    const player = {
      id: `p${randomUUID().slice(0, 8)}`,
      name: playerName || 'Player',
      socketId: socket.id,
      isBot: false,
      disconnected: false,
      reconnectToken: randomUUID(),
    }
    room.players.push(player)
    announceSelf(room, player.id)
    saveRoom(room)
    sendStateTo(room, socket.id)
    broadcast('player:joined', room, { player, allPlayers: room.players })
  })

  safe('room:leave', () => {
    const room = rooms.getRoomBySocket(socket.id)
    if (!room) return
    room.players = room.players.filter((p) => p.socketId !== socket.id)
    saveRoom(room)
    if (room.players.length === 0) {
      rooms.deleteRoom(room.code)
      deleteRoomRow(room.code)
    } else {
      broadcast('room:state', room, room)
    }
  })

  safe('room:reconnect', (payload) => {
    const { token } = (payload || {}) as { token?: string }
    const found = rooms.getRoomByToken(token || '')
    if (!found) return // stale token: fail silently, client clears itself
    const { room, player } = found
    if (player.socketId) return // active socket — reject new tab stealing identity
    rooms.attachSocket(room, player.id, socket.id)
    announceSelf(room, player.id)
    saveRoom(room)
    const state = room.game as SchadenfreudeState | null
    if (state) {
      socket.emit('game:state', viewFor(state, player.id))
      if (state.phase === 'game_over') socket.emit('game:over', viewFor(state, player.id))
    }
    sendStateTo(room, socket.id)
  })

  // ── game ─────────────────────────────────────────────────────────────────
  safe('game:start', () => {
    const room = rooms.getRoomBySocket(socket.id)
    if (!room || rooms.inGame(room)) return
    if (room.players.length < room.minPlayers) {
      socket.emit('error', { message: `Need at least ${room.minPlayers} players` })
      return
    }
    const state = deal(room.players.map((p) => p.id))
    room.game = state
    room.phase = 'PLAYING'
    saveRoom(room)
    emitGame(room)
    scheduleBotForRoom(io, room)
  })

  // Bots — lobby only, server auto-plays them. No sockets, no AI needed on client.
  safe('room:add-bot', (payload) => {
    const room = rooms.getRoomBySocket(socket.id)
    if (!room) return
    if (rooms.inGame(room)) { socket.emit('error', { message: 'Game already started' }); return }
    if (room.players.length >= 5) { socket.emit('error', { message: 'Room is full (max 5)' }); return }
    const { difficulty } = (payload || {}) as { difficulty?: string }
    const diff = (difficulty === 'easy' || difficulty === 'hard' ? difficulty : 'medium') as 'easy' | 'medium' | 'hard'
    const n = room.players.filter((p) => p.isBot).length + 1
    const bot: Room['players'][number] = {
      id: `p${randomUUID().slice(0, 8)}`,
      name: `Bot ${n} (${diff})`,
      socketId: null,
      isBot: true,
      difficulty: diff,
      disconnected: false,
      reconnectToken: randomUUID(),
    }
    room.players.push(bot)
    saveRoom(room)
    sendStateTo(room, socket.id)
    broadcast('player:joined', room, { player: bot, allPlayers: room.players })
  })

  safe('room:remove-bot', () => {
    const room = rooms.getRoomBySocket(socket.id)
    if (!room || rooms.inGame(room)) return
    let idx = -1
    for (let i = room.players.length - 1; i >= 0; i--) if (room.players[i].isBot) { idx = i; break }
    if (idx === -1) return
    room.players.splice(idx, 1)
    saveRoom(room)
    broadcast('room:state', room, room)
  })

  safe('game:play-card', (payload) => {
    const room = rooms.getRoomBySocket(socket.id)
    if (!room || !rooms.inGame(room)) return
    const state = room.game as SchadenfreudeState
    const acting = room.players.find((p) => p.socketId === socket.id)
    const actor = state.players[state.activeIndex]
    if (!acting || acting.id !== actor) return
    const raw = (payload || {}) as Partial<Card>
    if (typeof raw.suit !== 'number' || typeof raw.rank !== 'number') return
    // server-authoritative: engine rejects illegal plays, returning same state
    let next = playCard(state, acting.id, { suit: raw.suit as 0 | 1 | 2 | 3, rank: raw.rank })
    if (next === state) return // rejected: no broadcast, no excuse needed
    if (next.phase === 'hand_over') {
      const scored = scoreHand(next)
      next = scored.phase === 'game_over' ? scored : dealNextHand(scored, () => Math.random())
    }
    room.game = next
    room.phase = next.phase === 'game_over' ? 'GAME_OVER' : 'PLAYING'
    saveRoom(room)
    emitGame(room)
    if (next.phase === 'trick') scheduleBotForRoom(io, room)
  })

  safe('game:restart', () => {
    const room = rooms.getRoomBySocket(socket.id)
    if (!room) return
    clearBotTimer(room.code)
    const state = deal(room.players.map((p) => p.id))
    room.game = state
    room.phase = 'PLAYING'
    saveRoom(room)
    emitGame(room)
    scheduleBotForRoom(io, room)
  })

  // ── disconnect ───────────────────────────────────────────────────────────
  socket.on('disconnect', () => {
    try {
      const room = rooms.handleDisconnect(socket.id)
      if (!room) return
      saveRoom(room)
      broadcast('room:state', room, room)
    } catch (e) {
      console.error('disconnect handler error:', e)
    }
  })
}