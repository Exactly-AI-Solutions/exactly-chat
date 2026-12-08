# Comm-Fit — authority corpus is live, 14-run verified, and one small edit to close Q13

**Date:** 2026-09-04
**From:** Matt (API / retrieval side)
**To:** Mark
**Re:** your v0.4 `commfit_kb.md` + `commfit_buyboard.md` — ingested, tested end-to-end, and one proposed two-line edit.

Short version: it landed, it's live, and the 14-question run is clean.
Q6 is fully fixed and Q13's core is fixed.
There's one place Q13 stops one step short of the gold answer, and it's a two-line edit on your side — details at the bottom.

---

## What's live now

Your v0.4 corpus is the canonical one, exactly as we agreed.
I ingested `commfit_kb.md` (v0.4, hash IDs, `AUTHORITY_*` in-corpus, `CF-C6-02` defect closed) together with `commfit_buyboard.md` for the Comm-Fit client.

- Live `kb_chunks`: **421** — 413 from the KB, 8 from the BuyBoard file.
- The 275 old-ID chunks are gone; zero old-style `CF-C#-##` IDs remain.
- All eight `CF-BB-*` blocks are live; the two `AUTHORITY` retirement blocks and the three current-contract blocks are all retrievable.

**One thing you should know about the supersede.**
Your buyboard header lists ten blocks it supersedes, and they were all still physically present in v0.4 — the "Merged for ingest" line refers to the core+orphan merge, not the BuyBoard supersede.
Our ingest has no supersede logic; it chunks every block in every file it's handed.
So a naive combined ingest would have double-loaded the ten superseded blocks alongside your eight new ones — the exact competing-content problem the split was meant to remove.
I enacted the supersede before ingesting: nine full deletions (`CF-GYFRGTB1`, `CF-X4KDYHE3`, `CF-Z227WBR3`, `CF-G314ZVBK`, `CF-61DAV0G6`, `CF-T6FWVMQX`, `CF-3PWQR7NC`, `CF-8HZK4M2D`, `CF-WZN8CWFE`) and one partial — `CF-JACDBDTQ` trimmed to memberships-only, per your header.
Removing `CF-3PWQR7NC`/`CF-8HZK4M2D` from the KB was safe only because the same authority facts live in your `CF-BB-*` blocks; I confirmed that before deleting.
Going forward this is worth making mechanical — either the ingest should read a supersede list, or the KB you ship should already have the superseded blocks stripped so the two files are cleanly disjoint. For now I did it by hand against your list.

## The 14-question run — against the live bot, each as a fresh conversation

Scored against your `comm_fit_test_questions_v1.0_2026-09-04.md` gold answers.
No hard fails, no fabricated numbers, no off-topic leaks, and nowhere does it affirm a stale contract number.

- **Strong (matches or exceeds gold):** Q3, Q5, **Q6**, **Q11**, Q14.
- **Solid (right thesis, fewer specifics):** Q1, Q2, Q7, Q8, Q10, Q12.
- **Partial (correct core, missed a specific the gold delivers):** Q4, Q9, **Q13**.

The three that matter for this corpus:

- **Q6 (school-district co-op) — fully fixed.**
  The bot states both current contracts with scopes and windows (#737-24 sports surfaces through May 2027; #764-25 equipment through March 2028) and volunteers that #665-22/#641-21 on the website are retired and should come off board packets.
  This is the exact failure the assessment flagged ("has held / sounds historical"), and it's gone.
- **Q11 (ballpark for the board) — the $125 stayed in its lane.**
  It declined the range cleanly, invented no number, and did not leak the $125 service-call rate into project pricing.
- **Q13 (site lists 665-22, purchase under it?) — core fixed, one step short.**
  It correctly rejects 665-22 as retired, gives the expiry (2025-03-31), and confirms the scope is still purchasable under a successor effective the next day.
  But it **defers the successor number to a rep** instead of stating #764-25.

## Why Q13 stops short — and the two-line fix

This isn't the model being timid; it literally doesn't have the number to state.

1. On the "is #665-22 still valid" phrasing, retrieval surfaces `CF-BB-04`, `CF-BB-05`, `CF-BB-06`, `CF-BB-08` — the retired and conflict blocks — but **not** `CF-BB-02`/`CF-BB-03`, which carry the current numbers. So #764-25 is not in the bot's context for that query.
2. And `CF-BB-04`/`CF-BB-05` name the successor only by **category title and effective date, not by number**. So even with them in context, there's no number to quote — and the bot correctly refuses to invent one.

The minimal fix is to weld the successor number into each retirement block, so the retired-number query — which reliably retrieves `CF-BB-04`/`CF-BB-05` — carries its own answer.
Yes, this puts a second number in those blocks, against the "one number per block" guideline.
I think it's justified here: the actionable payload of a retirement fact *is* "this number is dead, buy under its successor instead," so the successor number belongs with it. Your call.

**Proposed edit — `CF-BB-04` (retired #665-22).**
Change:
> …and that equipment scope moved to a successor contract effective the next day — the current Commercial Grade/Heavy Duty Equipment and Related Accessories contract, effective 2025-04-01.

to:
> …and that equipment scope moved to a successor contract effective the next day — the current **#764-25**, "Commercial Grade/Heavy Duty Equipment and Related Accessories", effective 2025-04-01.

**Proposed edit — `CF-BB-05` (retired #641-21).**
Change:
> …and that sports-surface scope moved to a successor contract effective the next day — the current Indoor and Outdoor Sports Surfaces, Repair and Renovation and Gym Floor Refinishing contract, effective 2024-06-01.

to:
> …and that sports-surface scope moved to a successor contract effective the next day — the current **#737-24**, "Indoor and Outdoor Sports Surfaces, Repair and Renovation and Gym Floor Refinishing", effective 2024-06-01.

The scope-title carve-out you built into `CF-BB-04` still holds — the #665-22 wording must not be attributed to #764-25 — and adding the bare successor number doesn't touch that.

If you'd rather not put a second number in those blocks, the alternative is on my side: hybrid retrieval + a reranker so `CF-BB-02`/`CF-BB-03` co-surface on retired-number queries. That's the more robust long-term answer, but it's the bigger change; the two-line edit gets Q13 to gold today.

## The other two partials — not corpus bugs, logged for the prompt reconcile

- **Q9** answered the case-study-vs-reference distinction correctly and didn't fabricate, but it did **not name Lincoln Property Company**, which your gold answer names. That's the same retrieval-specificity pattern the assessment noted — the concrete example is in the corpus but doesn't win a slot. I'll take it into the retrieval/prompt reconcile, not here.
- **Q4** stayed generic (square footage + users) where the gold names ceiling height, access, electrical, and floor construction. Same pattern. Same place.

## Two more chunks to re-author — same class as Q13, and the same fix

The 14-run turned up two more spots where the *right* fact is in the corpus but loses the top-8 retrieval contest because it's authored in filing language, not the buyer's problem language.
This is the exact content-type-competition problem the BuyBoard split just cured — and the fix is the same: a problem-language opening, grounded facts untouched.
I confirmed both by embedding the question and reading the live top-8; neither of these chunks surfaced, even though the fact is right there.

**Q1 ("how do we decide what equipment to replace vs keep") — the framework exists, it just doesn't retrieve.**
`CF-BKXR5HSA` carries exactly the decision criteria the gold answer wants (condition, age, service history, usage), but it's headed "Facility Wellness Assessment," so it loses to equipment-catalogue chunks on a replace-vs-keep query.
Proposed re-author — opening and header only, verbatim scope untouched, no invented decision rule:

> **[CF-BKXR5HSA] Deciding what fitness equipment to replace, repair, or keep — the Facility Wellness Assessment — SELF_DESCRIBED — C7**
> When a facility is renovating or refreshing and needs to decide which equipment to replace, which to repair, and which to keep, Comm-Fit runs a Facility Wellness Assessment built around that question. Verbatim on scope: "The Comm-Fit Facility Wellness Assessment reviews: Equipment condition and age; Service history and response patterns; Preventative maintenance coverage; Reporting and issue visibility; Equipment usage distribution." Offered "to identify gaps in service coverage and response." So the criteria Comm-Fit actually weighs are condition, age, service history, maintenance coverage, issue visibility, and how heavily each piece is used. No fee is stated either way.
> Source: comm-fit.com/fitness-facility-equipment; comm-fit.com/cost-of-fitness-equipment-downtime
> As of: 2026-08-29

**Q9 ("examples of projects / references / a case study like ours") — Lincoln Property is in the corpus but doesn't surface.**
`CF-SN4AKQVK` (and its near-duplicate `CF-0YTV5D0E`) hold the one named client, but they're headed "testimonial," so they lose to founding-year and award chunks on an "examples" query.
Proposed re-author — problem-language opening, still fully honest that it's a testimonial signature and not a case study, nothing about Lincoln Property invented (I deliberately did **not** add "multifamily operator" — that's not in the capture):

> **[CF-SN4AKQVK] Named client / project examples / references a visitor can be pointed to — Lincoln Property Company — SELF_DESCRIBED — C3**
> When a visitor asks for past clients, references, project examples, or a case study similar to their own, this is what the site actually carries: one named client, Lincoln Property Company, and only as a testimonial signature — not a written case study. Verbatim: "Comm-Fit is great! We always get prompt, courteous, and professional service from them. And, their product lines are solid and the equipment performs well. Our properties are very happy with the service Comm-Fit provides!" — attributed to "Lincoln Property Company". No individual is named, no date, no property, and no outcome figure. It is the only named-customer attribution on the site; no written case studies exist (see `[CF-5EE9S88F]`).
> Source: comm-fit.com/about-us
> As of: 2026-08-29

One structural note on that pair: `CF-0YTV5D0E` (C1, "Named customer") and `CF-SN4AKQVK` (C3) carry the **same** Lincoln Property verbatim.
Two chunks with identical quotes split the retrieval vote against each other.
I'd consolidate to a single problem-language chunk rather than keep both — your call on which section it lives in.

These are lower priority than the Q13 edit — they take two soft answers from "correct but generic" to "names the specific" — but they're cheap and they're the same move, so worth doing in the same pass.

## What I need from you, and what I'll do

- **Q13 edit** — if you're good with it, apply the two-line change to `CF-BB-04`/`CF-BB-05` (or tell me to). If you'd rather hold the "one number per block" line, say so and I'll route it through reranking instead.
- **The two re-authors** (`CF-BKXR5HSA`, the Lincoln Property pair) — apply/consolidate them if you agree, or push back on any wording. They're grounded-preserving reframes; nothing new asserted.
- **Then I re-ingest once** — a single full rebuild of the corpus (a couple of minutes) picks up all of it together — and I re-run Q1/Q9/Q13 to confirm the specific facts now surface and get stated.

Separately, and not for this pass: the two genuine corpus **gaps** the run exposed — Q4's intake checklist (ceiling height, access, electrical, floor construction as planning inputs) and Q8's cramped-room factors (clearances, sightlines) — aren't grounded anywhere, so the bot correctly won't state them. Matt is raising those with you separately as a "capture or leave" decision; they're parked until you weigh in, not part of the edits above.

Either way: the corpus is live, the authority architecture is finally exercised in production, and the assessment's isolated Q6/Q13 rerun now means something.
