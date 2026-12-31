# EXA-71: shorter ExactlyChat replies, before / after

Same 85 scripted conversations as EXA-70 (144 bot replies, one run each), plus one new regression conversation, NK13 (visitor says "We sell vitamins, DTC").
- Before: the live bot after the EXA-70 deploy (`live-postdeploy-baseline-metrics.txt`).
- After: `local_prompt_runner.ts` with this branch's guidelines and qa-samples (`local-after-metrics.txt`). Not run against production.
- `compare.txt`: `compare_lengths.py` output (excludes NK13 so both arms cover the same 144 replies).
- `longest-replies.md`: the eight longest live replies next to the same turn after.
- `nk13-regression/NK13.md`: the vitamins/DTC regression, live (3 runs), local on main config, and after.

Full transcripts are not committed (local scratch only).
One run per conversation, so read the numbers as direction.
"10 pages" in the "figures not in KB" line is a false positive from "5 to 10 pages".
