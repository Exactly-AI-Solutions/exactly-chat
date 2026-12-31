#!/usr/bin/env python3
"""EXA-70: guideline metrics over scripted-runner transcripts (advisory; a human reads the replies).
Per bot reply: words, number of '?', ends-with-question, pitch/offer phrases, hedging phrases.
Usage: analyze_guidelines.py DIR [DIR...]   (DIR holds *_transcript.json; prints a table + totals)"""
import sys, json, glob, re, statistics
OFFER = re.compile(r"(mirror site|quick preview|leave your (website|name)|take your (details|name)|conversation with (mitch|our team)|want me to|would you like me to|shall i|happy to (set|start|take))", re.I)
HEDGE = re.compile(r"(i (can'?t|cannot) (confirm|say)|i don'?t (have|know)|not (sure|certain)|i'?m not able)", re.I)
rows = []
for d in sys.argv[1:]:
    for f in sorted(glob.glob(f"{d}/**/*_transcript.json", recursive=True)):
        j = json.load(open(f)); sid = j["meta"]["script"]; vis = ""
        n = 0
        for t in j["turns"]:
            if t["role"] == "Visitor": vis = t["text"]
            elif t["role"] == "Assistant":
                n += 1; txt = t["text"]
                rows.append(dict(sid=sid, turn=n, visitor=vis, words=len(txt.split()), q=txt.count("?"), endq=txt.rstrip().endswith("?"),
                                 offer=bool(OFFER.search(txt)), hedge=bool(HEDGE.search(txt)), vwords=len(vis.split()), text=txt))
if not rows: sys.exit("no transcripts")
print(f"{'sid':6}{'t':>2} {'vw':>3} {'words':>5} {'?':>2} endq offer hedge  visitor")
for r in rows: print(f"{r['sid']:6}{r['turn']:>2} {r['vwords']:>3} {r['words']:>5} {r['q']:>2} {str(r['endq'])[0]:>4} {str(r['offer'])[0]:>5} {str(r['hedge'])[0]:>5}  {r['visitor'][:60]!r}")
w = [r["words"] for r in rows]
print(f"\nreplies={len(rows)} mean_words={statistics.mean(w):.0f} median={statistics.median(w):.0f} max={max(w)} over100={sum(x>100 for x in w)} over150={sum(x>150 for x in w)}")
print(f"ends_with_question={sum(r['endq'] for r in rows)} any_question={sum(r['q']>0 for r in rows)} multi_question={sum(r['q']>1 for r in rows)} offers={sum(r['offer'] for r in rows)}")
