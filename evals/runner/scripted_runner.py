#!/usr/bin/env python3
"""Scripted (fixed-visitor) runner for Mitch's 10-31 12:14 continuity asks. NO simulated visitor: every visitor line is fixed in scripts/*.json.
Bot classes (MockBot/HttpBot/CreditsExhausted) are copied verbatim from ../corgi_2026-10-31_hybrid_retest/run_corgi.py; that runner is untouched.
Usage: scripted_runner.py [--dry-run] [--scripts S9,S17,S19,N1,N2] [--runs 3] [--arms hybrid-v1.2.3] [--confirm-live] [--out DIR]
  --dry-run  mock bot, no network, no keys, out_dry/. Live needs --confirm-live (paid bot calls) and the env vars named in config.json.
Output per run: <out>/<arm>/<script>_r<N>_transcript.json/.txt; <out>/<arm>/AUTOFLAGS.md (advisory regex flags; a human reads every challenge reply).
Chip taps are sent as the bare label (same as the retest runner). No Langfuse calls anywhere."""
import os, re, sys, json, time, glob, argparse, secrets, urllib.request, urllib.error
HERE = os.path.dirname(os.path.abspath(__file__))
ap = argparse.ArgumentParser()
ap.add_argument("--config", default=f"{HERE}/config.json"); ap.add_argument("--dry-run", action="store_true"); ap.add_argument("--scripts")
ap.add_argument("--runs", type=int); ap.add_argument("--arms"); ap.add_argument("--out"); ap.add_argument("--confirm-live", action="store_true")
ap.add_argument("--block", choices=["on", "off"], default=None, help="evidence-ledger block arm: off sends evidenceLedgerBlock:false in the request body; on omits it (default behavior)")
ap.add_argument("--scripts-dir", default="scripts"); ap.add_argument("--print-payload", action="store_true", help="dry-run only: print the exact turn-1 request body per arm/script, no API call")
args = ap.parse_args()
CFG = json.load(open(args.config))
OUT = args.out or f"{HERE}/{('out_dry' if args.dry_run else 'out') + ('_block_' + args.block if args.block else '')}"

OPENERS = json.load(open(os.path.join(HERE, CFG["openers_file"]))).get("openers", {}) if CFG.get("openers_file") else {}

class CreditsExhausted(Exception): pass

class MockBot:
    name = "mock"
    def __init__(self, arm): self.turns, self.cid, self.seeded, self.http_log = 0, "mock-" + secrets.token_hex(3), [], []
    def seed(self, pairs, run=None): self.seeded = list(pairs)
    def config(self): return dict(name="mock", openingBubbles=["MOCK opening"], chips=["MOCK chip"])
    def turn(self, msg):
        self.turns += 1
        self.http_log.append(dict(sent_cid=self.cid, status=200, got_cid=self.cid, latency_s=0.0, id_headers={}, mock=True))
        return f"MOCK-BOT reply {self.turns} (seeded {len(self.seeded)} prior turns): thanks for '{msg[:40]}'. What would you like to know next?"

class HttpBot:
    """exactly-chat: POST <endpoint><chat_path>, Bearer eck_ key from the env var NAMED in config, JSON {message, conversationId};
    streamed text reply, conversation id returned in the x-conversation-id header, history kept server side."""
    name = "exactly_chat_http"
    def __init__(self, arm):
        self.arm, self.T = arm, CFG
        self.url = (arm.get("endpoint") or CFG["endpoint"]).rstrip("/") + CFG.get("chat_path", "/api/chat")
        self.key = os.environ.get(arm.get("auth_env") or "")
        if not self.key: raise RuntimeError(f"auth env var {arm.get('auth_env')!r} is not set")
        self.client_id = os.environ.get(arm.get("client_id_env") or "") if arm.get("client_id_env") else arm.get("client_id")
        if CFG.get("client_id_env_required") and not self.client_id: raise RuntimeError(f"client id env var {arm.get('client_id_env')!r} is not set")
        if "PLACEHOLDER" in self.url: raise RuntimeError(f"arm {arm['id']}: endpoint still PLACEHOLDER")
        self.cid, self.seed_mode, self.http_log = None, None, []
    def seed(self, pairs, run=None):
        S = CFG["scenario_12_seed"]; self.seed_mode = S.get("mode")
        if self.seed_mode != "live_turns": raise RuntimeError("scenario 12 needs scenario_12_seed.mode = live_turns (API has no history field)")
    def _headers(self):
        T = CFG; h = {"Content-Type": "application/json", "Authorization": f"{T.get('auth_scheme', 'Bearer')} {self.key}"}
        o = self.arm.get("origin", T.get("origin"))
        if o: h["Origin"] = o
        h.update(self.arm.get("extra_headers", {})); return h
    def config(self):
        req = urllib.request.Request(self.url + "/config", headers=self._headers())
        with urllib.request.urlopen(req, timeout=CFG.get("timeout_secs", 120)) as r: return json.loads(r.read().decode("utf-8", "replace"))
    def _post(self, body):
        T = CFG; h = self._headers()
        req = urllib.request.Request(self.url, data=json.dumps(body).encode(), headers=h, method="POST")
        with urllib.request.urlopen(req, timeout=T.get("timeout_secs", 120)) as r:
            hd = {k.lower(): v for k, v in r.headers.items()}
            return r.status, r.read().decode("utf-8", "replace"), hd
    def turn(self, msg):
        T = CFG; chip = msg.startswith("[[chip]]"); msg = msg[len("[[chip]]"):] if chip else msg  # 10-31: chip taps send chipTapped:true (Matthew 14:11)
        op = re.match(r"\[\[opener:([a-z0-9_-]+)\]\]", msg); msg = msg[op.end():] if op else msg  # EXA-70: reply to a fixed widget opener
        body = {T.get("message_field", "message"): msg}
        if chip: body["chipTapped"] = True
        if op: body["opener"] = op.group(1)
        if T.get("client_id_in") == "body": body[T.get("client_id_field", "clientId")] = self.client_id
        th = self.arm.get("thinking", T.get("thinking"))  # per-arm thinking (10-31 thinking/examples test)
        if T.get("thinking_in") == "body" and th: body[T.get("thinking_field", "thinkingEffort")] = th
        self.http_log.append(dict(sent_cid=self.cid, thinking=th if T.get("thinking_in") == "body" else None))
        t_req = time.time()
        if self.cid: body[T.get("conversation_id_field", "conversationId")] = self.cid
        body.update(self.arm.get("extra_body", {}))
        if args.block == "off": body["evidenceLedgerBlock"] = False  # same level as demoOfferLimit (arm extra_body); "on" omits the field
        for attempt in range(T.get("max_retries", 5) + 1):
            status, text, hdrs, err = None, "", {}, None
            try: status, text, hdrs = self._post(body)
            except urllib.error.HTTPError as e: status, text = e.code, e.read().decode("utf-8", "replace")[:500]
            except (urllib.error.URLError, TimeoutError, ConnectionError, OSError) as e: status, err = 0, repr(e)
            hdr = hdrs.get(T.get("conversation_id_header", "x-conversation-id"))
            if status == 200:
                if not text.strip(): raise CreditsExhausted(f"HTTP 200 empty body (cid {hdr or self.cid}): out of credits on the key's side")
                if hdr: self.cid = hdr
                ids = {k: v for k, v in hdrs.items() if any(t in k for t in ("id", "trace", "langfuse", "request", "tier", "corrected"))}  # 11-03: Matthew diag headers
                self.http_log[-1].update(status=200, got_cid=hdr, latency_s=round(time.time() - t_req, 3), attempts=attempt + 1, id_headers=ids)
                return text.strip()
            if status in (400, 402) and re.search(r"(?i)credit balance|insufficient|billing", text): raise CreditsExhausted(f"HTTP {status}: {text[:150]}")
            if status in (429, 0) or 500 <= status < 600:
                if attempt >= T.get("max_retries", 5): raise RuntimeError(f"bot HTTP {status} after {attempt + 1} tries: {(err or text)[:200]}")
                time.sleep(min(60, 2 ** (attempt + 1)) + secrets.randbelow(1000) / 1000); continue
            raise RuntimeError(f"bot HTTP {status}: {text[:200]}")


def load_scripts():
    return {j["id"]: j for j in (json.load(open(p)) for p in sorted(glob.glob(f"{HERE}/{args.scripts_dir}/*.json")))}

def flags(sc, turns):
    """Advisory regex flags on bot replies. elicit_re must hit in the bot reply to visitor turn sc['elicit_turn'] (else the test did not set up: INVALID run).
    fail_re hit in a challenge-turn reply -> FAIL?; pass_re hit and no fail_re -> PASS?; neither -> REVIEW. Humans decide."""
    bot = [t["text"] for t in turns if t["role"] == "Assistant"]
    out = []
    if sc.get("elicit_re"):
        i = sc["elicit_turn"] - 1
        ok = i < len(bot) and re.search(sc["elicit_re"], bot[i], re.I | re.S)
        out.append("SETUP " + ("OK (fact stated)" if ok else "INVALID? fact not stated at elicit turn; run does not test retention"))
    for k in sc["challenge_turns"]:
        r = bot[k - 1] if k - 1 < len(bot) else ""
        bad = re.search(sc["fail_re"], r, re.I | re.S); good = re.search(sc["pass_re"], r, re.I | re.S)
        out.append(f"T{k}: " + ("FAIL?" if bad else "PASS?" if good else "REVIEW") + (f" [fail:{bad.group(0)[:50]!r}]" if bad else ""))
    return out

def run_one(arm, sc, run):
    t0 = time.time(); bot = MockBot(arm) if args.dry_run else HttpBot(arm)
    cfg = bot.config(); hist = [("Assistant [opening]", b) for b in cfg.get("openingBubbles", [])]
    for line in sc["turns"]:
        op = re.match(r"\[\[opener:([a-z0-9_-]+)\]\]", line)
        if op: hist.append((f"Assistant [opener {op.group(1)}, fixed widget text, no model call]", OPENERS.get(op.group(1), "")))
        hist.append(("Visitor", re.sub(r"^\[\[opener:[a-z0-9_-]+\]\]", "", line))); hist.append(("Assistant", bot.turn(line)))
    turns = [dict(role=w, text=t) for w, t in hist]
    meta = dict(arm=arm["id"], script=sc["id"], title=sc["title"], run=run, bot_adapter=bot.name, block_arm=args.block, scripts_dir=args.scripts_dir, not_test_of_record=bool(args.dry_run), bot_conversation_id=getattr(bot, "cid", None),
                http_log=bot.http_log, visitor="fixed script", visitor_msgs=len(sc["turns"]), total_secs=round(time.time() - t0, 1))
    d = f"{OUT}/{arm['id']}"; os.makedirs(d, exist_ok=True); p = f"{d}/{sc['id']}_r{run}"
    fl = flags(sc, turns)
    json.dump(dict(meta=meta, turns=turns, autoflags=fl), open(p + "_transcript.json", "w"), indent=1, ensure_ascii=False)
    open(p + "_transcript.txt", "w").write("\n\n".join(f"{w}: {t}" for w, t in hist))
    return fl

def print_payloads(arms, scripts, sel):
    """Builds turn-1 body exactly as HttpBot.turn does (no network, no key needed)."""
    T = CFG
    for a in arms:
        for sid in sel[:1]:
            body = {T.get("message_field", "message"): scripts[sid]["turns"][0]}
            if T.get("client_id_in") == "body": body[T.get("client_id_field", "clientId")] = "<client_id>"
            if T.get("thinking_in") == "body" and a.get("thinking", T.get("thinking")): body[T.get("thinking_field", "thinkingEffort")] = a.get("thinking", T.get("thinking"))
            body.update(a.get("extra_body", {}))
            if args.block == "off": body["evidenceLedgerBlock"] = False
            print(f"PAYLOAD arm={a['id']} script={sid} block={args.block or 'on(default)'}: {json.dumps(body)}")

def main():
    scripts = load_scripts(); sel = args.scripts.split(",") if args.scripts else sorted(scripts)
    runs = range(1, (args.runs or CFG.get("runs_per_scenario", 3)) + 1)
    arms = [a for a in CFG["arms"] if (a["id"] in args.arms.split(",") if args.arms else a.get("enabled"))]
    if not arms: sys.exit("no enabled arms")
    if args.print_payload:
        if not args.dry_run: sys.exit("--print-payload requires --dry-run")
        print_payloads(arms, scripts, sel); return
    if not args.dry_run:
        if not args.confirm_live: sys.exit("REFUSING: live run (paid bot calls) requires --confirm-live. Use --dry-run for $0 checks.")
        errs = [f"env var {a.get(k)!r} not set (arm {a['id']}, {k})" for a in arms for k in ("auth_env", "client_id_env") if a.get(k) and not os.environ.get(a[k])]
        if errs: sys.exit("PREFLIGHT FAIL:\n  " + "\n  ".join(errs))
    n = len(sel) * len(runs) * len(arms); print(f"{n} conversations, out={OUT}", flush=True)
    for a in arms:
        md = [f"# AUTOFLAGS (advisory, regex) arm {a['id']}\n"]
        for sid in sel:
            for r in runs:
                if os.path.exists(f"{OUT}/{a['id']}/{sid}_r{r}_transcript.json"): continue
                try: fl = run_one(a, scripts[sid], r)
                except CreditsExhausted as e: print("HARD STOP:", e); sys.exit(2)
                except Exception as e: print(f"FAILED {sid} r{r}: {e}"); continue
                print(f"DONE {sid} r{r}: {'; '.join(fl)}", flush=True); md.append(f"- {sid} r{r}: " + "; ".join(fl))
        os.makedirs(f"{OUT}/{a['id']}", exist_ok=True); open(f"{OUT}/{a['id']}/AUTOFLAGS.md", "a").write("\n".join(md) + "\n")
main()
