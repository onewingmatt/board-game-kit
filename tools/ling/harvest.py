#!/usr/bin/env python3
"""Harvest a single Ling one-shot response, strip fences, write engine.ts."""
import json, os, sys, urllib.request

BASE = os.environ.get("LING_BASE_URL", "http://100.71.158.101:8080/v1/chat/completions")
# CLI override: harvest.py <prompt> <out> [--base-url URL]
if "--base-url" in sys.argv:
    idx = sys.argv.index("--base-url")
    BASE = sys.argv[idx + 1]
    del sys.argv[idx:idx+2]
prompt = open(sys.argv[1]).read()
out = sys.argv[2]

payload = {
    "model": "x",
    "messages": [
        {"role": "system", "content":
         "Do NOT use any reasoning or thinking section. Skip deliberation and "
         "directly emit the final answer. No markdown fences."},
        {"role": "user", "content": prompt},
    ],
    "temperature": 0.2,
    "max_tokens": 4000,
}
req = urllib.request.Request(BASE, data=json.dumps(payload).encode(),
                             headers={"Content-Type": "application/json"})
with urllib.request.urlopen(req, timeout=1200) as r:
    d = json.load(r)

msg = d["choices"][0]["message"]
content = msg.get("content", "")
finish = d["choices"][0].get("finish_reason")
tok = d.get("usage", {}).get("completion_tokens")

# Strip a code fence if Ling wrapped it despite the instruction
try:
    stripped = content.strip()
    if stripped.startswith("```"):
        stripped = stripped.split("```", 2)[1]
        if stripped.startswith("ts"):
            stripped = stripped[2:]
        stripped = stripped.strip()
    open(out, "w").write(stripped)
except Exception as e:
    print("HARVEST_ERROR", e)
    sys.exit(2)

print("finish_reason:", finish)
print("completion_tokens:", tok)
print("wrote", out, len(stripped), "bytes")