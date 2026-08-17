import express from 'express'
import { createServer } from 'node:http'
import { Server } from 'socket.io'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { openDb, loadRooms } from './db.js'
import { registerHandlers } from './handlers.js'
import { cleanupTick, restoreRooms } from './room-manager.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PORT = Number(process.env.PORT) || 3001

openDb()
const app = express()
app.use(express.static(path.join(__dirname, '..', 'client')))

const httpServer = createServer(app)
const io = new Server(httpServer, {
  transports: ['websocket', 'polling'],
})

// Restore persisted rooms on startup. Production games may want to drop
// stale in-progress games past a time cutoff before calling restoreRooms.
const restored = loadRooms()
restoreRooms(restored)
console.log(`[board-game-kit] restored ${restored.length} persisted room(s)`)

io.on('connection', (socket) => {
  registerHandlers(io, socket)
})

// Periodic cleanup of dead rooms
setInterval(() => {
  const expired = cleanupTick()
  if (expired.length) console.log(`[board-game-kit] cleaned ${expired.length} stale room(s)`)
}, 5 * 60 * 1000)

httpServer.listen(PORT, () => {
  console.log(`[board-game-kit] server running on port ${PORT}`)
})