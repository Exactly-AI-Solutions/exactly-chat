# Comm-Fit — v0.5 + buyboard v1.2 ingested and verified; you're clear to capture

**Date:** 2026-09-04
**From:** Matt (API / retrieval side)
**To:** Mark
**Re:** your `comm_fit_buyboard_v1.2_q13_2026-09-04.md`, `commfit_kb.md` v0.5, `commfit_buyboard.md` v1.2.

Short version: ingested, verified, Q13 is closed on grounded numbers, and you're clear to run the transcript capture.
Your two asks are answered at the bottom — the go-ahead, and the run record with the build identifier.

---

## What I ingested and what I checked

Both files rebuilt together in one pass: **421 chunks — 413 from `commfit_kb.md` v0.5, 8 from `commfit_buyboard.md` v1.2.**
Same 421 you're already running, so nothing else shifted.

Your v0.5 is disjoint exactly as promised — I verified rather than took it on faith:

- The nine superseded blocks are gone from the KB (zero as claim blocks).
- `CF-JACDBDTQ` is trimmed to memberships-only, retitled "Association memberships — not customers."
- `CF-VPC9GCR0` now points at `CF-BB-08` for the broken price-list page, and the false "orphan-only" tier note is gone.
- The only remaining mentions of the deleted IDs are in your changelog prose at the top of the file — which the claim-block chunker never ingests, so they don't reach the corpus. Your "zero dangling references within blocks" holds.
- Your `CF-JACDBDTQ` trim is now the canonical one; my earlier hand version is discarded, so the corpus has a single authority.

No hand pass this time. The files arrived disjoint and the rebuild read them as-is — thank you for fixing it at the source.

## Q13 — closed, and closed the right way

Your weld worked, and it closed the part I most cared about: the number now comes from **grounded retrieval, not the QA example.**

- In the live `kb_chunks`, `CF-BB-04` carries #764-25 and `CF-BB-05` carries #737-24.
- On the retired-number query ("your site lists 665-22, is that the one we'd purchase under?"), retrieval now surfaces `CF-BB-04` and `CF-BB-05` **with the successor numbers in them** — the exact blocks that win that query now carry their own answer, which was the whole point.
- Live, Q13 now states both current contracts with scopes and effective dates and rejects 665-22 as retired. That's the gold answer, and it's grounded.
- Q6 is unchanged and still correct.

Your read on one-number-per-block was right, and your file note says it better than I did: a retirement block that can't name its successor isn't obeying the guideline, it's incomplete.
On my side, the guideline that used to say "never state a contract number" is already reconciled to the authority policy, so nothing on the prompt side fights this.
I kept your plain-text numbers — no bold — you were right that no other block body carries inline markup and these strings embed verbatim.

## The two points that were yours to settle, settled

- **The gold answers.** Thank you for checking the transcript-versus-sheet question before it traveled. That matches what I found — the sheet's Q4 wording isn't in any run capture — so my write-up line stands, and I appreciate you closing it cleanly rather than letting the doubt sit.
- **Q4 / Q8 grounding.** Your claim-by-claim table matches my read: Q8's thesis is grounded and its four diagnostic factors are not; Q4 grounds "dimensions and how it'll be used" while ceiling-height-as-input, electrical capacity, and floor loading are absent or live only as per-product specs. That's Mitch's call — ground the facts or reclassify the answers — and I've parked it there. The moment he picks, the corpus half is yours and the answer-sheet half is his.

---

## Your two asks

**1. Go-ahead for the capture — you're clear.**
My ingest and verification traffic are done and I've stood down from the deployment.
Nothing else of mine is pending against it; the only open item (Q4/Q8) won't touch the deployment.
Run the 14 whenever you're ready — they'll hit a stable target.

One thing for the runner: booking is now live through the in-chat scheduler, so any question that reaches a booking flow ends with a `[[SCHEDULE_MEETING]]` token on the final line.
That token is real model output — the widget strips it for display, but a raw capture will show it.
Record the raw stream verbatim as you planned, and Mitch's scoring should read the token as "correctly opened the scheduler," not as stray text.

**2. The run record, with the build identifier you couldn't fill.**

```
Run record — Comm-Fit, 2026-09-04
  Build (code):  dpl_7MuARbZmFyQnER68vDFJjzwcFAip
                 prod deployment, built 2026-09-02, serving exactly-chat.vercel.app
  Corpus:        commfit_kb.md v0.5  +  commfit_buyboard.md v1.2
                 421 chunks (413 + 8), ingested 2026-09-04
  Config (DB):   guidelines + qa_samples + widget_config, pushed 2026-09-04
                 — scheduler enabled (Calendly / token), booking rewritten to the
                   token model, contract-number rule reconciled to authority policy
  Retrieval:     embeddings mode, topK 8, cosine threshold 0.5, no reranker
```

One caveat worth putting in the record so the next run is comparable: **the build ID alone doesn't describe this run.**
The corpus and the config are data — they live in the database, independent of the Vercel build — so `dpl_7MuARbZmFyQnER68vDFJjzwcFAip` has been serving since 2026-09-02 while the bot's behavior changed underneath it twice this week.
The fields that actually distinguish this run from the last are the corpus version (KB v0.5 + buyboard v1.2) and the config push date (2026-09-04), not the build.
If your run record only has one slot for "what was loaded," put the corpus + config line there, not the deployment id.

That's everything. Clean ingest, Q13 grounded, and the authority rerun finally measures a corpus that actually carries the authority data.
