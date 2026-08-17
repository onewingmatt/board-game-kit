// Socket handlers — registered ONCE per connection, payloads arrive as emit
// args. Every handler wrapped in try-catch: an unhandled throw freezes that
// socket's handlers for the rest of the session, silently.
// Server validates everything; clients never decide rules.

import type { Server, Socket } from 'socket.io'
import { randomUUID } from 'node:crypto'
import * as rooms from './room-manager.js'
import { saveRoom, deleteRoomRow } from './db.js'
import { createGame, endTurn, isGameOver } from '../shared/engine.js'
import type { GameState, Room } from '../shared/types.js'

type IOServer = Server
type IOSocket = Socket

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
    if (room.players.length >= 8) {
      socket.emit('error', { message: 'Room is full' })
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
    const state = room.game as unknown as GameState | null
    if (state) {
      socket.emit('game:state', state)
      if (isGameOver(state)) socket.emit('game:over', state)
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
    const state = createGame(room.players.map((p) => ({ id: p.id, name: p.name })))
    room.game = state
    room.phase = 'PLAYING'
    saveRoom(room)
    broadcast('game:state', room, state)
  })

  safe('game:end-turn', () => {
    const room = rooms.getRoomBySocket(socket.id)
    if (!room || !rooms.inGame(room)) return
    const state = room.game as unknown as GameState
    if (state.phase !== 'PLAYING') return
    const active = state.players[state.currentPlayerIndex]
    const acting = room.players.find((p) => p.socketId === socket.id)
    if (!acting || acting.id !== active.id) return
    const next = endTurn(state)
    room.game = next
    saveRoom(room)
    broadcast('game:state', room, next)
    if (isGameOver(next)) broadcast('game:over', room, next)
  })

  safe('game:restart', () => {
    const room = rooms.getRoomBySocket(socket.id)
    if (!room) return
    const state = createGame(room.players.map((p) => ({ id: p.id, name: p.name })))
    room.game = state
    room.phase = 'PLAYING'
    saveRoom(room)
    broadcast('game:state', room, state)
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