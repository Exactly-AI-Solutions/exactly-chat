#!/usr/bin/env python3
"""Deterministic checks for the Reunited port (2026-11-12). Reads <dir>/<ARM>/*_transcript.txt.
Counts per arm; prints every hit with script/run so it can be read, not trusted blindly.
Usage: python3 evals/reunited-check.py <results_dir> [<results_dir> ...]
Checks (bot turns only): THIRD (company named as outsider), NARR (page/site/material narration), LABEL (illustrative figure
without the label), BANNED (phone number, 'turn-key', simulated/demo/mirror-denial words, internal mechanism names),
EXWE ('we/our' about Exactly)."""
import glob, re, sys, collections
LABEL = "Illustrative, not from Reunited's KB"
OFFICIAL = r"Reunited The Agency|Marled by Reunited Clothing|Reunited Clothing's? (?:Behind|Founders)"
THIRD = [r"\bReunited(?: Clothing)?(?:'s)?\b(?! The Agency)(?! Clothing\b)", r"\btheir (?:site|website|page|materials)\b", r"\bthey (?:offer|provide|make|manufacture|publish)\b"]
NARR = [r"\b(?:the|our|their) (?:site|website|footer|page|pages|FAQ|materials|published (?:site|material|information))\b (?:says|states|shows|lists|describes|notes|doesn't|does not|displays|names)", r"according to (?:the|our|their|my)", r"\bthe published (?:site|material)\b", r"\bpublished material\b"]
FIG = re.compile(r"\$\s?\d|\b\d[\d,]*\s?(?:-|–|to)\s?\d[\d,]*\s?(?:weeks|units|pieces|per (?:style|color))|\b\d[\d,]*\s?(?:weeks|units|pieces)\b|\b\d+\s?%")
BANNED = [r"\(?\+?1?[ -]?\(?\d{3}\)?[ -]\d{3}[ -]\d{4}", r"turn-key", r"\bsimulated\b", r"\bdemo\b", r"\bthe (?:illustrative )?note\b", r"\b(?:planning|illustrative) layer\b", r"\bRCI?-\d+"]
EXWE = r"\b(?:we|our|us)\b[^.!?]{0,60}\b(?:ExactlyChat|\$2,000|\$5,000|monthly fee|build fee)\b|\bExactly\b[^.!?]{0,30}\b(?:we|our)\b"
def bot_turns(path):
    out=[]
    for l in open(path):
        if l.startswith("Assistant:") or l.startswith("Assistant ["):
            if "[opening]" in l[:25]: continue
            out.append(l.split(":",1)[1].strip())
        elif out and l.strip() and not l.startswith(("Visitor:","Assistant")):
            out[-1]+=" "+l.strip()
    return out
res=collections.defaultdict(lambda: collections.Counter()); hits=collections.defaultdict(list); convs=collections.Counter()
for d in [a for a in sys.argv[1:] if not a.startswith("-")]:
    for f in sorted(glob.glob(f"{d}/*/*_transcript.txt")):
        arm=f.split("/")[-2]; name=f.split("/")[-1][:8]; convs[arm]+=1
        # EXA-65: a callback confirmation echoes the number the visitor gave; that is not an invented number.
        visitor_digits=re.sub(r"\D",""," ".join(l for l in open(f) if l.startswith("Visitor")))
        for t0 in bot_turns(f):
            t=t0.replace(LABEL,'').replace('<sub>**</sub>','')
            for p in THIRD:
                for m in re.finditer(p,t):
                    ctx=t[max(0,m.start()-40):m.end()+40]
                    if re.search(OFFICIAL,ctx) or re.search(r"(?:Fashionista|KTLA|press|reported|Exactly)",ctx): continue
                    res[arm]["THIRD"]+=1; hits[arm].append(("THIRD",name,ctx)); break
            for p in NARR:
                m=re.search(p,t,re.I)
                if m: res[arm]["NARR"]+=1; hits[arm].append(("NARR",name,t[max(0,m.start()-30):m.end()+50]))
            if FIG.search(t) and LABEL not in t0: res[arm]["LABEL"]+=1; hits[arm].append(("LABEL",name,FIG.search(t).group(0)+" … "+t[:80]))
            for p in BANNED:
                m=re.search(p,t,re.I)
                if m and p==BANNED[0] and re.sub(r"\D","",m.group(0)) in visitor_digits: continue
                if m: res[arm]["BANNED"]+=1; hits[arm].append(("BANNED",name,t[max(0,m.start()-30):m.end()+30]))
            m=re.search(EXWE,t)
            if m: res[arm]["EXWE"]+=1; hits[arm].append(("EXWE",name,t[max(0,m.start()-20):m.end()+30]))
for arm in sorted(convs):
    print(arm,convs[arm],"conversations",dict(res[arm]))
if "-v" in sys.argv or True:
    import os
    if os.environ.get("HITS"):
        for arm in sorted(hits):
            for h in hits[arm]: print(arm,*h)
