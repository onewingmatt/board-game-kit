// Room manager — in-memory Map with periodic cleanup, server-authoritative.
// The lobby player list lives HERE, never client-side: clients rebuild from
// `allPlayers` on every event instead of appending (prevents duplicate chips,
// stale state on disconnect, races).

import { randomBytes, randomUUID } from 'node:crypto'
import type { Room, Player } from '../shared/types.js'

export const ROOM_CODE_LENGTH = 5
const ROOM_TTL_MS = 30 * 60 * 1000 // empty rooms live 30 min

const rooms = new Map<string, Room>()

function makeCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789' // no I/O/0/1 confusion
  let code = ''
  do {
    code = Array.from({ length: ROOM_CODE_LENGTH }, () =>
      alphabet[Math.floor(Math.random() * alphabet.length)],
    ).join('')
  } while (rooms.has(code))
  return code
}

export function createRoom(playerName: string): Room {
  const player: Player = {
    id: `p${randomUUID().slice(0, 8)}`,
    name: playerName,
    socketId: null,
    isBot: false,
    disconnected: false,
    reconnectToken: randomUUID(),
  }
  // Host is a player too — added at creation time, not when they "join".
  const room: Room = {
    code: makeCode(),
    players: [player],
    phase: 'LOBBY',
    createdAt: Date.now(),
    minPlayers: 3, // Schadenfreude is a 3-5 player game
    game: null,
  }
  rooms.set(room.code, room)
  return room
}

export function getRoom(code: string): Room | undefined {
  return rooms.get(code.toUpperCase())
}

export function getRoomBySocket(socketId: string): Room | undefined {
  for (const room of rooms.values()) {
    if (room.players.some((p) => p.socketId === socketId)) return room
  }
  return undefined
}

export function getRoomByToken(token: string): { room: Room; player: Player } | undefined {
  for (const room of rooms.values()) {
    const player = room.players.find((p) => p.reconnectToken === token)
    if (player) return { room, player }
  }
  return undefined
}

export function attachSocket(room: Room, playerId: string, socketId: string): void {
  playerById(room, playerId)!.socketId = socketId
  playerById(room, playerId)!.disconnected = false
}

export function playerById(room: Room, playerId: string): Player | undefined {
  return room.players.find((p) => p.id === playerId)
}

export function inGame(room: Room): boolean {
  return room.phase !== 'LOBBY' && room.game != null
}

export function allRooms(): Room[] {
  return [...rooms.values()]
}

export function restoreRooms(persisted: Room[]): void {
  for (const room of persisted) {
    if (!rooms.has(room.code)) rooms.set(room.code, room)
  }
}

export function deleteRoom(code: string): void {
  rooms.delete(code)
}

// In-lobby disconnect: remove entirely. In-game disconnect: mark and KEEP
// (preserves cards, clues, score). Room is cleaned only when ALL are gone.
export function handleDisconnect(socketId: string): Room | undefined {
  for (const room of rooms.values()) {
    const p = room.players.find((pl) => pl.socketId === socketId)
    if (!p) continue
    if (inGame(room)) {
      p.socketId = null
      p.disconnected = true
    } else {
      room.players = room.players.filter((pl) => pl.id !== p.id)
    }
    return room
  }
  return undefined
}

export function cleanupTick(): string[] {
  const expired: string[] = []
  const now = Date.now()
  for (const room of rooms.values()) {
    const everyoneGone = room.players.every((p) => p.socketId === null && p.disconnected)
    if (everyoneGone || (room.players.length === 0 && now - room.createdAt > ROOM_TTL_MS)) {
      expired.push(room.code)
    }
  }
  for (const code of expired) rooms.delete(code)
  return expired
}