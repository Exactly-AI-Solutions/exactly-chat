# EXA-70: ExactlyChat guideline conformance, before / after

Conversation set: 85 scripted visitor conversations, 144 bot replies, one run each.
- `scripts-exactlychat-guidelines/`: 47 new (all 17 openers answered the way a visitor would, 10 short factual, 12 off-topic / not-in-KB, 8 multi-turn).
- `scripts-exactlychat/`: the 38 existing EC01-EC38 scenarios.

Arms:
- `prod-baseline-live/`: the live bot (exactly-chat.vercel.app, Origin of the ExactlyChat site), before any change. The "before" of record.
- `local-before/`: `local_prompt_runner.ts` with the unchanged `main` guidelines and qa-samples. Fidelity check: its metrics track the live baseline, so the local harness is a fair stand-in for production.
- `local-after/`: the same harness with the changed guidelines and qa-samples. Not run against production.

`*-metrics.txt` is the per-reply table from `evals/runner/analyze_guidelines.py` (advisory, regex). A person read the replies.
The harness replays the route's prompt assembly without the database, Langfuse or any production tenant row. See `evals/runner/local_prompt_runner.ts`.

Sample size is one run per conversation. Replies vary run to run, so read the counts as direction, not precision.

## Summary

See `summary-table.md`. Specific patterns, counted over all 144 replies (prod live / local before / local after):

| Pattern | prod live | local before | local after |
|---|---|---|---|
| "…a real answer comes back within a business day" | 7 | 9 | 0 |
| "Good question" opener | 5 | 6 | 0 |
| "DFY stands for Done For You…" re-defined | 5 | 4 | 1 |
| bullets / tables in a reply | 11 | 13 | 0 |
| bold lead-ins | 11 | 13 | 0 |
| closing "if anything else comes up, just ask" | 5 | 5 | 1 |
| Set | replies | mean words (prod live / local before / local after) | ends with a question | contact-capture or try-one offers |
|---|---|---|---|---|
| openers | 17 | 75 / 71 / 52 | 5 / 6 / 5 | 3 / 2 / 2 |
| short factual | 10 | 51 / 52 / 39 | 0 / 1 / 0 | 5 / 4 / 3 |
| off-topic / not in KB | 12 | 54 / 54 / 42 | 0 / 0 / 0 | 9 / 9 / 9 |
| multi-turn | 24 | 76 / 74 / 55 | 2 / 3 / 2 | 3 / 3 / 3 |
| EC01-38 scripted set | 81 | 69 / 68 / 59 | 12 / 11 / 7 | 18 / 21 / 18 |
| All | 144 | 68 / 67 / 55 | 19 / 21 / 14 | 38 / 39 / 35 |
