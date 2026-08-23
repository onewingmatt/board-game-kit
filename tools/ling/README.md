# tools/ling — Dreamfyre-driven board game codegen

Scales Ling (16 tok/s on the B580) up from single-file toys to whole games by
generating **one file per one-shot**, file size stays in the range that already
works, and scale comes from repeating across the game's seams.

## Why this shape, not "ask Ling to build the game"

- Ling nails bounded, self-contained artifacts with a tight contract, but has
  subtle logic bugs and costs ~5 min per multi-turn round trip.
- So: the **kit is the spine** (server, socket, persistence, Docker — never
  regenerated). Ling fills only the per-game **organs**: the types contract,
  engine modules, client views, bot archetypes.
- **Contract-first:** the human/fast-model writes `types` + a written spec +
  the vitest edge cases BEFORE emission. `tsc --strict` is the cross-file glue —
  never rely on Ling to remember shapes across files; the compiler enforces them.
- **You patch, Ling doesn't.** Bugs Ling makes (uninitialized state, one-direction
  logic) are 1-2 lines. Patch with the fast model; only re-emit Ling when the
  whole concept is wrong.
- Depth (architecture, debugging, scoring) lives on the fast model; bulk surface
  (many scenes, cards, bots) lives on Ling, fired in parallel batches.

## Files

- `harvest.py <prompt_file> <out>` — single one-shot; strips fences, writes file.
- `generate.py <game> [--parallel N] [--only a,b]` — manifest-driven batch driver.
- `games/<game>/manifest.json` — lists every file to emit + its emit/contract.
- `prototypes/` — one-off experiments proving the shape (auction engine).

## The funnel for a file

1. Write the contract + vitest edge cases (fast model). Tests gate acceptance.
2. `generate.py` fires the one-shot(s) in parallel; harvests; reports finish_reason.
3. `npm run typecheck` then `npx vitest run <file.test.ts>` — milliseconds.
4. Fast-model patches the 1-2-line bugs; re-run. Re-emit only on concept-level fail.

## Manifest schema

```json
{
  "base_url": "http://HOST:8080/v1/chat/completions",
  "files": {
    "shared/engines/myengine.ts": {
      "emit": "You are writing a single TypeScript module...",
      "contract": "export type ... ===",
      "max_tokens": 4000
    }
  }
}
```

## Scaling rules learned

- Generation size per file should stay ~500-2000 tokens. Bigger files → split.
- Cross-file contract lives in `shared/types.ts`; generate independent files
  against it, let `tsc` arbitrate.
- Injected-RNG + pure functions means the engine is exhaustively testable fast,
  which neutralizes Ling's one-directional-logic weakness.
- Parallel batches queue on the single server; total throughput is fixed, but
  wall-clock beats sequential round-trips — fire-and-forget N files, harvest later.