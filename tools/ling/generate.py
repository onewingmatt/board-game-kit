#!/usr/bin/env python3
"""
tools/ling/generate.py — batch one-shot codegen for a game's files.

Reads a game manifest (manifest.json) under tools/ling/games/<game>/ that lists
every file Ling should emit. Each file's entry carries its own output-instruction
+ contract, so files are generated independently (no cross-file memory) and
verified by the real toolchain afterward.

Usage:
    python3 generate.py <game> [--parallel N] [--only fileA,fileB]

A game manifest looks like:
{
  "base_url": "http://100.71.158.101:8080/v1/chat/completions",
  "files": {
    "shared/engines/<name>.ts": {
      "emit": "You are writing a single TypeScript module... contract below:",
      "contract": "export type Rng = () => number; ... ",
      "max_tokens": 4000
    }
  }
}
"""
import argparse, concurrent.futures, json, os, re, sys, urllib.request

def one_shot(base_url, model, emit, contract, max_tokens, target, timeout=1500):
    prompt = emit + "\n\nCONTRACT (emit exactly these, unchanged):\n\n" + contract + \
        "\n\nOUTPUT REQUIREMENTS: emit ONLY the finished artifact, verbatim, with no " \
        "code fences, no markdown, no lead-in or trailing commentary. The entire " \
        "response is saved literally to the target file."
    payload = {
        "model": model,
        "messages": [
            {"role": "system", "content":
             "Do NOT use any reasoning or thinking section. Skip deliberation and "
             "directly emit the final answer. No markdown fences."},
            {"role": "user", "content": prompt},
        ],
        "temperature": 0.2,
        "max_tokens": max_tokens,
    }
    req = urllib.request.Request(base_url, data=json.dumps(payload).encode(),
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        d = json.load(r)
    content = d["choices"][0]["message"].get("content", "")
    finish = d["choices"][0].get("finish_reason")
    tok = d.get("usage", {}).get("completion_tokens")
    out = content.strip()
    if out.startswith("```"):
        out = out.split("```", 2)[1]
        if out.startswith(("ts", "typescript", "js", "javascript")):
            out = out.split("\n", 1)[1]
        out = out.strip()
    os.makedirs(os.path.dirname(target), exist_ok=True)
    with open(target, "w") as f:
        f.write(out)
    return target, finish, tok

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("game")
    ap.add_argument("--parallel", type=int, default=3)
    ap.add_argument("--only", default="")
    ap.add_argument("--base-url", dest="base_url", default=None,
                    help="Override LLM base URL (or set LING_BASE_URL env). Default: manifest base_url / Dreamfyre")
    args = ap.parse_args()

    root = os.path.join(os.path.dirname(__file__), "games", args.game)
    manifest = json.load(open(os.path.join(root, "manifest.json")))
    base_url = args.base_url or os.environ.get("LING_BASE_URL") or manifest.get("base_url",
                            "http://100.71.158.101:8080/v1/chat/completions")
    model = manifest.get("model", "x")
    only = {s for s in args.only.split(",") if s} if args.only else None

    jobs = []
    for target, spec in manifest["files"].items():
        if only and target not in only:
            continue
        jobs.append((target, spec))

    print(f"Emitting {len(jobs)} file(s) -> Ling ({base_url}) parallel={args.parallel}")
    results = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=args.parallel) as ex:
        futs = {ex.submit(one_shot, base_url, model, spec["emit"], spec["contract"],
                          spec.get("max_tokens", 4000), target): target for target, spec in jobs}
        for fut in concurrent.futures.as_completed(futs):
            target = futs[fut]
            try:
                t, finish, tok = fut.result()
                flag = "OK " if finish == "stop" else f"WARN({finish})"
                print(f"  [{flag}] {t}  tokens={tok}")
                results.append((t, finish == "stop"))
            except Exception as e:
                print(f"  [FAIL] {target}: {e}")
                results.append((target, False))

    bad = [t for t, ok in results if not ok]
    print(f"\nDone. {len(results)-len(bad)}/{len(results)} clean.")
    if bad:
        print("Not clean-finish:", bad)
        sys.exit(1)

if __name__ == "__main__":
    main()