# Re: commfit_buyboard.md — conformance review + one thing we have to fix first

**Date:** 2026-09-03
**From:** Matt (API / retrieval side)
**To:** Mark
**Re:** your `commfit_buyboard.md` and build notes of 2026-09-03.

Short version: the BuyBoard file is well built and passes the contract on authoring.
But before it can ingest correctly, we have to resolve something your build notes surfaced — and it turns out to be the opposite of what we both assumed.
Your v0.3 isn't the corpus that's live.

---

## The version question — I checked the live database, and it's decisive

You asked which corpus version is currently in `kb_chunks`.
I queried the live table directly for Comm-Fit. Here is exactly what is deployed and serving testers right now:

- **275 chunks, all sourced from `commfit_kb.md`.**
- **All 275 use old-style `CF-C#-##` IDs. Zero hash-style `CF-<8char>` IDs.**
- Statuses present: `SELF_DESCRIBED` (145), `VERIFIED` (81), `NOT_FOUND_IN_CAPTURE` (19), `CONFLICTED` (15), `THIRD_PARTY_ONLY` (9), `UNVERIFIED` (6).
- **No `AUTHORITY_VERIFIED` and no `AUTHORITY_CONFLICTED` — the authority statuses do not exist in the live corpus at all.**
- The `CF-C6-02` defect you closed — a positive external claim ("understood to be #764-25 / #737-24") inside a `NOT_FOUND_IN_CAPTURE` block — **is still present in the live corpus.**

So the live corpus is the old-ID `commfit_kb.md`, and your authority-cleaned v0.3 (hash IDs, `AUTHORITY_*` statuses, defect closed in `31ece19`) **was never ingested.**
`31ece19` doesn't exist in the app repo either — it's only in your `kb-rebuild/` working area.

Two consequences, and the second one matters a lot:

1. **My §6 supersede IDs were right against the live corpus, and your file's HTML-comment supersede list points at blocks that aren't live.**
   The blocks actually in `kb_chunks` for BuyBoard are `CF-C3-08`, `CF-C6-01`, `CF-C6-02`, `CF-C6-03`, `CF-C6-17`, `CF-C8-01`, `CF-C8-02`, `CF-C8-03`.
2. **The authority claims have never reached the runtime.**
   This concretely confirms what the assessment only suspected.
   The "externally governed facts" architecture has never actually been exercised, and Q6/Q13 cannot pass on current-contract facts, because those facts aren't retrievable — they exist only as the unsourced parenthetical inside `CF-C6-02`.
   The bot isn't failing to *use* the authority data; the authority data was never *there*.

This is why the fix has to start with converging on one canonical corpus — see the last section.

## Conformance verdict on commfit_buyboard.md

**As authored content, it's a clean pass.**
One fact per block, exact header format, no in-block Markdown headings, one contract number per block, every number welded to its scope in the same sentence, problem-language openings, buyer vocabulary seeded, every `AUTHORITY` block carrying authority name + `As-of:` + a currency window, and the absence block kept pure.
This is exactly what the contract was asking for.

**The one real defect is integration metadata, not content.**
The supersede list in the HTML comment (lines 12–14) targets your non-live corpus.
Against what is actually live it needs to read: `CF-C3-08` (BuyBoard portion only — the memberships stay in the main KB), `CF-C6-01`, `CF-C6-02`, `CF-C6-03`, `CF-C6-17`, `CF-C8-01`, `CF-C8-02`, `CF-C8-03`.
This is contingent on the canonical-corpus decision below, so don't rewrite it yet.

## Rulings on your five points

1. **Version.** Resolved above — your v0.3 isn't live. This is what we fix first.

2. **Asymmetric retirement — you're right, accepted.**
   `#737-24` keeps `#641-21`'s surfaces title verbatim, so carrying that wording forward is correct.
   `#764-25`'s official title is materially different from `#665-22`'s, so carrying the equipment wording forward would be a fabrication.
   Your `CF-BB-04` / `CF-BB-05` encode the asymmetry correctly.
   My contract §5 was too glib in treating both retirements the same — your correction stands.

3. **The three spec points:**
   - **Status token on `CF-BB-04` / `CF-BB-05`:** use `AUTHORITY`, as you did. The actionable fact is the authority's retirement determination, so one token, `AUTHORITY`, is right. My "two-token" table cell was sloppy shorthand.
   - **Currency window on a retired contract:** adopt your convention as the standard. A retired `AUTHORITY` block carries `expired YYYY-MM-DD` + `As-of:` + "absent from the current-vendor registry" in place of "current through." That's the correct shape for a retirement.
   - **Block length:** relaxed. The 300–900 figure was guidance, not a limit; keeping the buyer vocabulary the retrieval fix depends on is worth the extra ~130 characters. Don't cut.

4. **`CF-BB-08` (583-19) — keep it.**
   It's not a new discovery: it supersedes live block `CF-C6-03` ("a third contract number survives only inside a broken price-list link"), which I missed in my §6 list.
   It's not `CF-C6-17` (that's "no procurement vehicle other than BuyBoard," which your `CF-BB-07` supersedes).
   Blocking the digits against a fabrication pattern-match is exactly right.

5. **Status-vocabulary drift — real, and it gets its own pass.**
   You're right that `THIRD_PARTY_ONLY`, `UNVERIFIED`, `AUTHORITY_VERIFIED`, and `AUTHORITY_CONFLICTED` have no runtime rule behind them today.
   The scaffold currently acts only on generic "conflicting values" and "authority-confirmed current," so those richer markers are inert.
   `AUTHORITY_CONFLICTED` (external authority disagreeing with the site) is the one I most want handled, and it's exactly the Q13 shape.
   I'll reconcile the full status vocabulary to explicit runtime behavior as part of the prompt/guidelines reconcile — I don't want to bolt it on piecemeal.
   Please keep using the full vocabulary in the corpus; I'll make the runtime meet it, not the other way around.

## What we do next — one canonical corpus, then ingest together

The BuyBoard file can't ingest correctly until the corpus divergence is closed, because the supersede list depends on which corpus is canonical.
My call: **your authority-cleaned v0.3 is the canonical one.**
It closes the `CF-C6-02` defect and it actually contains the authority claims the whole authority test depends on — the live old-ID corpus has neither.

To make that real, I need from you:

1. **The authority-cleaned v0.3 `commfit_kb.md`** (the hash-ID one, with the `AUTHORITY_*` statuses and the closed `CF-C6-02` defect) as a file I can commit into the app repo, replacing the old-ID one.
2. **Confirmation of its block-ID scheme**, so I can re-map the BuyBoard file's supersede list to the IDs that actually exist in it.
3. **The finalized `commfit_buyboard.md`** with the supersede list corrected to those IDs (I'll send you the exact IDs once I have the corpus).

Then I'll handle the rest on the app side:
- swap the canonical corpus into the repo,
- ingest `commfit_kb.md` + `commfit_buyboard.md` together via `--dir` (never `--file` — that full-replaces the client and would wipe everything else),
- verify the live `kb_chunks` now carries the authority claims and the BuyBoard blocks,
- redeploy, and confirm Q6/Q13 against the live bot.

Only after that clean ingest is the authority architecture finally testable — and at that point the assessment's isolated authority rerun actually means something.
