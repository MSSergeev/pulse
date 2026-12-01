"""A session's tokens from its transcripts, subagents included.

A model reply is written to the transcript as several rows with one message.id and the same
usage, so the last row of each id is taken. Who spent what is not counted here: the mod reads
Claude Code's own cost estimate for that.
"""

import glob
import json
import os
import sys

KEYS = ("input_tokens", "output_tokens", "cache_read_input_tokens", "cache_creation_input_tokens")

config = os.environ.get("CLAUDE_CONFIG_DIR") or os.path.expanduser("~/.claude")
main = glob.glob(os.path.join(config, "projects", "*", f"{sys.argv[1]}.jsonl"))
files = list(main)
for m in main:
    files += glob.glob(os.path.join(m[: -len(".jsonl")], "subagents", "*.jsonl"))

last = {}
for path in files:
    with open(path, encoding="utf-8", errors="replace") as f:
        for line in f:
            if '"usage"' not in line:
                continue
            try:
                row = json.loads(line)
            except ValueError:
                continue
            message = row.get("message")
            if row.get("type") == "assistant" and isinstance(message, dict) and isinstance(message.get("usage"), dict):
                last[(path, message.get("id"))] = [message["usage"].get(k) or 0 for k in KEYS]

total = [0] * len(KEYS)
for counts in last.values():
    total = [a + b for a, b in zip(total, counts)]

print(json.dumps({"total": total}))
