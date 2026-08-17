# board-game-kit

Starter skeleton for real-time multiplayer web board games. The reusable wheel:
room management, socket wiring, reconnection, SQLite persistence, Docker, and a
socket test harness — all patterns extracted from the Through the Desert,
Sardegna, So Clover!, Medici, and Voodoo Prince builds. Replace the demo engine
and client with your game.

## What's inside

```
shared/types.ts      Wire contract shared by server + client (never drift)
shared/engine.ts     DEMO engine — pure functions, headless-testable. REPLACE ME
server/index.ts      Express + Socket.IO bootstrap, static client, room restore
server/handlers.ts   All socket handlers, try-catch wrapped, server-authoritative
server/room-manager.ts  In-memory Map, cleanup timer, disconnect semantics
server/db.ts         better-sqlite3 write-through, JSON blob per room
client/              Minimal vanilla lobby + game panel (REPLACE ME with React/Vite)
test/engine.test.ts  Vitest unit tests for the engine
test/flow.mjs        Socket flow test — drives a real server end-to-end
Dockerfile           node:22-bookworm-slim + --ignore-scripts (better-sqlite3 safe)
docker-compose.yml   App + persistent data volume
```

## Quick start

```
npm install
npm test          # engine unit tests
npm start         # server on :3001, serve client/
npm run flow      # socket flow test against the running server
```

Play it: open http://localhost:3001 in two tabs, create + join, start, take turns.

## Forking this into a new game

1. **shared/engine.ts** — replace the demo turn-ticker with your game's rules.
   Keep the conventions: pure functions, immutable state updates, injected RNG,
   no socket/UI imports, unit tests before UI. Engine-first, always.
2. **shared/types.ts** — extend Player/Room/GameState with your game's shape
   (cards, board, phase). Every event the server can emit and the client
   listens for goes in the event maps.
3. **server/handlers.ts** — wire your engine to socket events. Follow the guards
   already in place: validate server-side, try-catch every handler, broadcast
   with the null-socketId guard, emit a dedicated `game:over` event (clients
   have separate UI for it).
4. **client/** — replace with your UI (recent builds: React 19 + Vite + Zustand;
   older: vanilla JS + SVG). Client is presentation only — state comes from
   server snapshots. Use the single-viewport layout rule: `height: 100dvh`,
   board sized by height, only the log scrolls.
5. **test/engine.test.ts + test/flow.mjs** — add rules tests derived from the
   rulebook (player-count variations, scoring edge cases), keep the socket flow
   green. Run the full game simulation before touching UI.
6. **Rules of the road**: write SCOPE.md before code; verify the rules against
   the primary source (see board-game-implementation skill); palette-verify
   player colors by CVD simulation, not eyeballs; never ship a visual claim
   untested.

## Deploy

```
rsync -av --exclude node_modules --exclude .git --exclude data ./ user@server:/opt/stacks/<game>/
cd /opt/stacks/<game> && docker compose up -d --build
curl -s localhost:3001/ | head -1   # health check on the box
```

Domain routing: add the resource in the Pangolin DASHBOARD (raw SQL inserts do
NOT push targets to newt clients — the dashboard config-version bump is what
provisions the tunnel). Caddy entry on the app host:

```
game.onewing.top {
    tls internal
    encode gzip zstd
    reverse_proxy localhost:3001
}
```

## Test harness quick ref

- `npm test` — vitest, pure engine assertions (fastest loop).
- `npm run flow` — socket flow against a live server; the first integration
  gate before debugging client rendering. `URL=... npm run flow` for a custom port.
- Engine-level bot sims / full-game sweeps belong next to your engine — see
  the board-game-implementation skill's bot + simulation sections.

## Gotchas baked in

- better-sqlite3 needs bookworm-slim + `--ignore-scripts` (prebuilt binaries) —
  alpine fails with "gyp ERR! find Python".
- `io.to(null).emit()` silently kills broadcasts — the kit guards it.
- Unhandled throws in a socket handler freeze that socket forever — every
  handler is wrapped.
- Host is a player: added to `room.players` at creation, not on a second join.
- In-game disconnect marks `disconnected`; lobby disconnect removes. Room is
  deleted only when everyone is gone.
- Event timestamps are stamped engine-side so reconnects don't lose history.