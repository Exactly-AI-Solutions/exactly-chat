# Comm-Fit — two re-authors, exact wording (deferred to post-blind-run)

**Date:** 2026-09-09, updated 2026-09-10 with the exact wording you asked for.
**From:** Matt (API / retrieval side)
**To:** Mark
**Re:** `CF-BKXR5HSA` and `CF-SN4AKQVK` — the retrieval-coverage reframes.

You're right on both corrections, and thanks for checking rather than taking it on trust.

- **The wording wasn't where I pointed you.** Rather than send you doc-hunting across the several 09-04 notes, here is the exact wording, freshly derived against the current v1.0 blocks (both are byte-for-byte their original openings, so nothing has drifted). Lift it directly.
- **The question numbers were from the retired 14-question set.** From here I'll name the blocks, not Q-numbers — `CF-BKXR5HSA` and `CF-SN4AKQVK`. Thanks for translating on your side.

**Timing: agreed, both are deferred to after the blind run.** Your reasoning is right and it's mine too — both blocks are load-bearing in the scoring keys, editing either changes retrieval on a scored question, and that forces a re-ingest and a new build ID, which restarts Mitch's sequence at step 2. Hold the freeze at the 09-08 hash. These are logged open-and-deferred, not falling off the list — which was my only concern.

**Consolidation is Mitch's call, agreed.** The `CF-SN4AKQVK` / `CF-0YTV5D0E` sibling pair sits in different containers by design and is cited in his scoring key, so merging it is his decision, not ours. The reframe below does **not** merge them — it only reframes `CF-SN4AKQVK`'s opening. If Mitch later says merge, that's a separate edit.

Both reframes are opening-and-header only. No grounded fact is added, changed, or removed — the point is purely that the block wins the query a buyer actually types.

---

## `CF-BKXR5HSA` — so it wins a "what do we replace vs keep" query

Replace the current block with:

> **[CF-BKXR5HSA] Deciding what fitness equipment to replace, repair, or keep — the Facility Wellness Assessment — SELF_DESCRIBED — C7**
> When a facility is renovating or refreshing and needs to decide which equipment to replace, which to repair, and which to keep, Comm-Fit runs a Facility Wellness Assessment built around that question. Verbatim on scope: "The Comm-Fit Facility Wellness Assessment reviews: Equipment condition and age; Service history and response patterns; Preventative maintenance coverage; Reporting and issue visibility; Equipment usage distribution." Offered "to identify gaps in service coverage and response." So the criteria Comm-Fit actually weighs are condition, age, service history, maintenance coverage, issue visibility, and how heavily each piece is used. No fee is stated either way.
> Source: comm-fit.com/fitness-facility-equipment; comm-fit.com/cost-of-fitness-equipment-downtime
> As of: 2026-08-29

The verbatim scope quote and both source URLs are unchanged. The only additions are the problem-language opening and the plain restatement of the criteria as a list — no decision rule is asserted that the source doesn't already list.

## `CF-SN4AKQVK` — so it wins a "past clients / examples / references" query

Replace the current block with:

> **[CF-SN4AKQVK] Named client / project examples / references a visitor can be pointed to — Lincoln Property Company — SELF_DESCRIBED — C3**
> When a visitor asks for past clients, references, project examples, or a case study similar to their own, this is what the site actually carries: one named client, Lincoln Property Company, and only as a testimonial signature — not a written case study. Verbatim: "Comm-Fit is great! We always get prompt, courteous, and professional service from them. And, their product lines are solid and the equipment performs well. Our properties are very happy with the service Comm-Fit provides!" — attributed to "Lincoln Property Company". No individual is named, no date, no property, and no outcome figure. It is the only named-customer attribution on the site.
> Source: comm-fit.com/about-us
> As of: 2026-08-29

The testimonial quote is verbatim and unchanged. The opening reframes it onto the buyer's question while keeping every honest limit — testimonial signature, not a case study, no project detail. I deliberately did **not** add "multifamily operator" or any descriptor of Lincoln Property that isn't in the capture, and I did **not** touch `CF-0YTV5D0E`.

If any wording here reads wrong to you, push back — you own the corpus. Apply them whenever you next revise the KB after the run, not before.
