// SQLite persistence — write-through after every mutation, JSON blob per room.
// One `rooms` table with a JSON column: the room shape evolves during dev and
// a schema-per-field would need constant migrations.

import Database from 'better-sqlite3'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import type { Room } from '../shared/types.js'

let db: Database.Database

export function openDb(path = process.env.DB_PATH || 'data/rooms.db'): void {
  mkdirSync(dirname(path), { recursive: true }) // better-sqlite3 does NOT create parent dirs
  db = new Database(path)
  db.pragma('journal_mode = WAL')
  db.exec(`
    CREATE TABLE IF NOT EXISTS rooms (
      code TEXT PRIMARY KEY,
      json TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    )
  `)
}

export function saveRoom(room: Room): void {
  db.prepare(
    `INSERT INTO rooms (code, json, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(code) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at`,
  ).run(room.code, JSON.stringify(room), Date.now())
}

export function deleteRoomRow(code: string): void {
  db.prepare(`DELETE FROM rooms WHERE code = ?`).run(code)
}

export function loadRooms(): Room[] {
  const rows = db.prepare(`SELECT json FROM rooms`).all() as { json: string }[]
  const rooms: Room[] = []
  for (const row of rows) {
    try {
      rooms.push(JSON.parse(row.json) as Room)
    } catch {
      // skip corrupt rows; they'll be overwritten on next save
    }
  }
  return rooms
}