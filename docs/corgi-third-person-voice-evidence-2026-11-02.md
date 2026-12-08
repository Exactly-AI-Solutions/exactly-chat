# Corgi: evidence for the third-person voice inconsistency (2026-11-02)

Diagnosis only — no files were changed to produce this document.
It compiles the exact instruction text and knowledge-base text that produce, or sanction, the third-person "Corgi says"/"Corgi's pages say" framing the test run flagged.
Source files: `client-config/corgi/guidelines.md` and `kb/corgi/v3/Corgi_Runtime_Facts_fullkb_2026-11-01.md`.

## The rule being contradicted

`guidelines.md`, line 66:

> Speak as Corgi, in first person — "we," "our," "us" — not as a narrator describing the company from outside it.

## Guidelines.md: instructions that script or model third-person output

**Line 76 — attribution of marketing claims.** This is the most direct hit; it literally scripts the phrase the test run quoted back.

> Corgi's own comparisons to other insurers (the "legacy carrier" chart, "faster," "more cost-efficient") are Corgi's marketing claims, attributed, not independently verified. Say "Corgi says it's faster than..." rather than asserting the comparison as settled.

**Line 163 — the same pattern, for competitor comparisons.**

> Corgi's own comparisons to "legacy insurance carriers" (broker review, quote adjustment, manual risk audit, multi-day underwriting) are Corgi's claims about itself, attributed as such, not independently verified facts about any named competitor.

**Line 79 — conflicting pages.** This is written as narration about the company's publications, not as the company speaking, and matches the observed "Corgi's pages say" pattern directly.

> Where Corgi's own pages give different factual accounts, report what each page says without choosing one... Say plainly that Corgi's own materials aren't fully consistent on the point.

**Line 56 — the one sanctioned exception, not tightly scoped.**

> Speak as the company, and don't cite "our site." Saying what the published information does or doesn't establish, under the gaps rule below, is the one exception.

That exception is meant to cover gap-reporting only (line 60), but nothing marks where it ends. The same "narrator describing from outside" register — "the published material," "what's published," "Corgi's own pages/materials" — also appears in rules that aren't about gaps at all:

- Line 74: *"Say plainly that it isn't something the published material covers..."*
- Line 80: *"'That's not something I can confirm from what's published.'"*
- Lines 86–91 (who the insurer is, by product): written as third-person reference facts — *"The startup lines... are primarily underwritten by..."* — with no instruction to convert them to first person when speaking.
- Line 101: *"No phone number for corgi.insure was found in the published material..."*
- Line 107: *"the site describes a direct line to the Corgi claims team..."*
- Lines 143–146 (next-step routing): *"What it asks for, from the published site..."*, *"the published pages invite a conversation..."*

None of these individually breaks the first-person rule as badly as line 76, but collectively they make third-person "documentation voice" the dominant surface pattern in the document, against a single standing counter-rule.

## KB materials that reinforce the same surface pattern

`kb/corgi/v3/Corgi_Runtime_Facts_fullkb_2026-11-01.md` is a sourced knowledge base — written in third person by design, with provenance tags and citations. That's appropriate for a reference layer the model is meant to *know*, not recite, but under Corgi's full-KB mode the entire file sits in context, verbatim, every turn, with nothing in it marking that it needs voice-conversion before it reaches a visitor.

**Section heading, line 5** — the third-person framing starts at the structural level:

> ## Identity and who Corgi says it is

**Line 103 — the likely direct source of the guideline's own example phrase.** This is a quoted sentence from Corgi's site, and it already mixes registers — third person mid-sentence, first person at the end:

> Home: "Corgi is the AI-native, full-stack insurance platform built for startups. Corgi is faster, more cost-efficient, and built to perform because we are full-stack."

Compare this to guidelines.md line 76's example, *"Corgi says it's faster than..."* — the instruction's own illustrative phrasing appears to be drawn straight from this KB line.

**Line 62 — the same mixed-register pattern in the claims FAQ quote:**

> "You get a direct line to the Corgi claims team: no phone trees, no 48-hour callbacks. We walk through the incident, handle documentation, coordinate with your legal team if needed, and keep you updated until it's resolved."

Throughout the file, entries are consistently framed with provenance language — "Corgi describes itself...," "Corgi claims are...," "Source: ..." — which is correct for a sourced reference document, but gives the model a large volume of third-person-styled source text to draw close paraphrases from, with no paired instruction anywhere in the KB itself to flip it to first person.

## Not implicated

`client-config/corgi/qa-samples.md` (the three few-shot examples) is consistently first person throughout — "our specialized coverages," "I can't confirm," "our team," "our Pre-Seed & Seed package." The examples aren't reinforcing or contradicting the rule either way; the contradiction is confined to `guidelines.md`'s rule text and the KB's reference prose.
