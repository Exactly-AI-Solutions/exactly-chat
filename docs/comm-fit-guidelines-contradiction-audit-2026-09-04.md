# Comm-Fit guidelines — contradiction audit (read-only)

**Date:** 2026-09-04
**Scope:** the live Comm-Fit `guidelines` (34,797 chars) and `qa_samples` (28,478 chars) in the `clients` row, read against the deployed prompt scaffold (`src/lib/prompt.ts`, `src/lib/scheduler.ts`), the live corpus, and the client integration doc.
**Method:** flag genuine contradictions and dead/inert rules only. No rewrite. Nothing here has been changed.

The guidelines are, on the whole, strong and internally consistent — the 14-question run showed clean discipline and no fabrication.
Three things are genuinely contradictory, and two of them matter.
This is the "people went back and forth and left contradictory things in" concern, made concrete.

---

## Finding A — the "never state a contract number" rule now contradicts the authority architecture (HIGH)

**Where:**
- Guidelines, Contact paths section: *"For schools, parks, and government buyers: Comm-Fit works with public-sector procurement, but **never state a specific contract or cooperative number yourself, even one that shows up in retrieved material** — those age out and go stale. Treat 'what's your contract number' as a handoff: a rep confirms whichever vehicle is currently active."*
- QA Sample, Example 14: *"…never states a specific contract number, even one that might turn up in retrieved material — that's a handoff, not a fact to recite."*

**The contradiction.**
This is the pre-authority policy: contract numbers go stale, so always defer.
The whole BuyBoard authority architecture — and the assessment's Q6/Q13 intent, and the v1.0 gold answers — says the opposite for the *current* numbers: when a number is `AUTHORITY`-verified and current as of a check date, the bot should state it.
The prompt scaffold already encodes that override (*"when a fact is marked as confirmed against an external governing authority as of a check date, treat it as current and prefer it"*), and in the 14-run the bot correctly stated #737-24 and #764-25 for Q6.

So the deployed behavior is right, but only because the scaffold's authority rule out-votes this guideline.
The guideline and Example 14 still say "never," which is fragile (a phrasing where the guideline wins would wrongly suppress the number) and confusing to anyone maintaining the prompt.

**Root cause.** The assessment (2026-09-02, §5) recommended giving this rule a carve-out — "defer on stale/unsourced vehicles, but state a contract number when the context carries an authority-verified, current-as-of claim." That carve-out was never applied to the live guidelines.

**Recommendation.** Reconcile the rule to the authority policy: defer on stale, unsourced, or website-published numbers (#665-22, #641-21); *state* an authority-verified current number (#737-24, #764-25) with the "a rep confirms the exact contract for your order" close the BuyBoard blocks already model. Update Example 14 to match — it should demonstrate stating the current number, not blanket deferral. This is part of the prompt/guidelines reconcile, gated on the same corpus the bot now retrieves.

**RESOLVED 2026-09-04.** Rewrote the guidelines gov-procurement bullet to the authority carve-out (number-agnostic: state a number the context confirms current against the registry; never repeat a site-published or unsourced number; hand off if the context carries no confirmed number), and rewrote QA Example 14 to demonstrate stating #737-24/#764-25 and flagging the retired #665-22/#641-21. Pushed via `set-config`. Live re-check: Q6 unchanged (both numbers, scopes, windows, retired flag); Q13 now *states* both current numbers instead of deferring the successor — a bonus improvement. Caveat: retrieval for the retired-number phrasing still doesn't surface `CF-BB-02/03`, so Q13's numbers most likely come from Example 14, not that query's grounded context — the `CF-BB-04/05` re-author (in the Mark batch) is still wanted so the successor number flows from retrieval rather than the example. Source files `client-config/comm-fit/{guidelines.md,qa-samples.md}` edited (uncommitted).

---

## Finding B — the booking section tells the bot to "book" appointments it cannot book (HIGH)

**Where:**
- Guidelines, "Booking a call or a walkthrough": *"offer two or three concrete windows — 'I have Tuesday at 11:00, Wednesday at 2:00, or Thursday morning'"* and *"When they pick one, confirm it plainly: **'Booked.'** Don't hedge it into 'I'll see if that works' or 'someone will confirm'…"*
- QA Samples demonstrate it end-to-end in Examples 3, 4, 5, 7, and 9 ("Booked." against offered times).

**The contradiction, confirmed against live config.**
Comm-Fit's `widget_config` has **no `scheduler` block**, so `data.ts:parseScheduler` returns `{ enabled: false }` and `prompt.ts` injects no scheduler instruction. Comm-Fit has no in-chat calendar.
Three sources now disagree about what the bot should do at booking time:

1. **The client integration doc** (what we told Comm-Fit): *"It cannot book a specific time. There is no calendar in the chat, so for a call or an on-site walkthrough it **captures the details and a preferred window for a rep to confirm**."*
2. **The platform scheduler contract** (`scheduler.ts`, the instruction used when a scheduler *is* enabled): *"You do not collect a date, time, or availability, and you **never claim to have booked a specific slot** — the scheduler handles that."*
3. **The Comm-Fit guidelines + QA**: offer concrete times and say **"Booked."**

The guidelines' behavior contradicts **both** other states. With the scheduler off (Comm-Fit today), saying "Booked. Wednesday at 2:00" asserts a confirmed appointment that nothing actually booked and no calendar backs. With the scheduler on, the platform contract forbids offering times or claiming a slot at all. So the "Booked" model is wrong in either configuration — it was written for neither.

**Not observed live, but instruction-level certain.** The 14-run was all single-turn info questions and never reached a booking flow, so I did not see the bad turn fire — but Examples 3/5/9 make it the prescribed behavior for any multi-turn booking conversation. Worth a live check (a scripted booking conversation) to confirm the manifestation.

**Recommendation.** Decide the state first, then make all three agree:
- If Comm-Fit should book in-chat → enable the scheduler in `widget_config`, and rewrite the booking section + Examples 3/4/5/7/9 to the scheduler contract (emit the cue, do *not* offer times, do *not* say "Booked").
- If it should not (matches the integration doc today) → revise the booking section + those examples to the honest model: capture details + a preferred window, tell the visitor a rep will confirm the exact time. Drop the mandated "Booked."

**RESOLVED 2026-09-04.** Matt confirmed Comm-Fit books in-chat via the Calendly embed + `[[SCHEDULE_MEETING]]` token (the specific-times/"Booked" text was legacy cruft from before that decision). Applied the first option: set `widget_config.scheduler = {enabled:true, provider:"calendly"}`, and rewrote the guidelines "Booking a call or a walkthrough" section + QA Examples 3/4/5/7/9/10 to the token model — gather context, open the scheduler, never offer times, never say "Booked," don't collect date/time/email (the scheduler captures those). Pushed via `set-config`. Live booking conversation on prod confirms: the bot emits `[[SCHEDULE_MEETING]]` on booking agreement, with no "Booked," no offered times, and no email ask. Source files `client-config/comm-fit/{guidelines.md,qa-samples.md,widget.json}` edited (uncommitted).

---

## Finding C — Contact address states one HQ where the corpus carries two, unreconciled (LOW)

**Where:** Guidelines, Contact paths: *"Warehouse / HQ: 15700 Midway Road, Addison, TX 75001."*

**The tension.** The corpus carries two Addison addresses and flags them as unreconciled — 4651 Sunbelt Drive (mailing/company, from the terms page) and 15700 Midway Road (warehouse, and the address the BuyBoard registry matches). Labeling 15700 Midway as "HQ" quietly resolves a conflict the corpus deliberately leaves open, and the guidelines' own "conflicted means don't pick a winner" rule applies.

**Recommendation.** Low priority. Either present 15700 Midway as the warehouse/shipping address specifically (which is what it's grounded as), or, if a single contact address is wanted, confirm with Comm-Fit which is the real HQ rather than inferring it. Not urgent — it only bites if a visitor asks for the mailing address specifically.

---

## What is NOT a contradiction (checked, cleared)

- **Word caps** (30–80, never over 120) vs the ~150-word **scope** answer — explicitly reconciled; the scope exception is stated in both the format rules and "Answer the whole question."
- **"One question per turn"** vs the multi-question booking flow — the flow asks one question per turn; consistent.
- **"Never raise money first"** vs Example 13 — in 13 the visitor raised price first; consistent.
- **$125 service-call price** across guidelines and Examples 9/10/13 — consistent, and it's what kept Q11 clean.
- **Founding-year 1996** handling — the "state once if asked, never as certain, don't defend it" rule is consistent across the guidelines and the conflicted-fact policy.

---

## Bottom line

Findings A and B are the real ones, and both are the same species: a rule written for one state of the world (pre-authority; a scheduler-enabled future) left standing after the world changed.
Neither is a writing-quality problem — the prose is good — they're **stale policy** contradicting current capability.
A is corpus-adjacent and folds into the authority reconcile.
B needs a product decision (does Comm-Fit book in-chat or not) before the wording can be fixed, and it's the one most likely to produce a visibly wrong turn.
Both are flagged only here; nothing has been changed.
