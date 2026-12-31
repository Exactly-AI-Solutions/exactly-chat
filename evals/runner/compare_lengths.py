#!/usr/bin/env python3
"""EXA-71: length + KB-bounded comparison of scripted-runner transcript dirs.
Usage: compare_lengths.py KB.md LABEL=DIR [LABEL=DIR...] [--exclude NK13]
Per arm: replies, mean/median/p90/max words, share <=40 / >100, EXA-70 pattern counts, and unsupported figures
(any $amount, percentage or number-with-unit in a reply that does not appear in the KB or in the visitor's own text)."""
import sys, json, glob, re, statistics
args = sys.argv[1:]
excl = set()
if "--exclude" in args:
    i = args.index("--exclude"); excl = set(args[i+1].split(",")); args = args[:i] + args[i+2:]
kb = open(args[0]).read().lower()
PAT = {
 "business_day": re.compile(r"business day", re.I), "good_question": re.compile(r"^good question", re.I),
 "bullets": re.compile(r"^\s*([-*•]|\d+\.)\s", re.M), "bold": re.compile(r"\*\*"),
 "just_ask": re.compile(r"(let me know if|just ask|feel free to ask|anything else)", re.I),
 "cant_promise": re.compile(r"can'?t promise", re.I),
}
FIG = re.compile(r"\$[\d,]+(?:\.\d+)?|\d+(?:\.\d+)?\s?%|\b\d[\d,]*\s?(?:days?|hours?|weeks?|months?|pages?|minutes?|years?)\b", re.I)
def pct(v, p): v = sorted(v); return v[min(len(v)-1, round(p/100*(len(v)-1)))]
for a in args[1:]:
    label, d = a.split("=", 1); rows = []
    for f in sorted(glob.glob(f"{d}/**/*_transcript.json", recursive=True)):
        j = json.load(open(f)); sid = j["meta"]["script"]
        if sid in excl: continue
        vis = ""
        for t in j["turns"]:
            if t["role"] == "Visitor": vis += " " + t["text"]
            elif t["role"] == "Assistant": rows.append((sid, t["text"], vis.lower()))
    w = [len(t.split()) for _, t, _ in rows]
    c = {k: sum(bool(p.search(t)) for _, t, _ in rows) for k, p in PAT.items()}
    c["ends_q"] = sum(t.rstrip().endswith("?") for _, t, _ in rows)
    bad = []
    for sid, t, v in rows:
        for m in FIG.findall(t):
            n = re.sub(r"\s+", " ", m.lower())
            if n not in kb and n not in v and n.replace(" ", "") not in kb.replace(" ", ""): bad.append((sid, m))
    print(f"{label}: replies={len(w)} mean={statistics.mean(w):.1f} median={statistics.median(w):.0f} p90={pct(w,90)} max={max(w)} "
          f"<=40w={sum(x<=40 for x in w)/len(w):.0%} >100w={sum(x>100 for x in w)}")
    print("  " + " ".join(f"{k}={v}" for k, v in c.items()))
    print(f"  figures not in KB/visitor text: {len(bad)} {bad[:8]}")
