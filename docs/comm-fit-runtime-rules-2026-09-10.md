# Comm-Fit — the runtime behavioural rules (exact text), as of 2026-09-10

**Date:** 2026-09-10
**From:** Matt (API / retrieval side)
**To:** Mark
**Re:** your open item from 09-08 — the rule section of the system prompt, exact wording, so an answer can be checked against the runtime rule and not only against the corpus.

This is the complete set of behavioural rules the runtime applies, and where each part comes from.
An answer that is right against the corpus can still be wrong against these, so this is the other half of the check.

## How the system prompt is assembled

Every turn, the server builds one system prompt by concatenating these parts in this exact order (`src/lib/prompt.ts`, `buildSystemPrompt`):

1. A one-line role statement.
2. **`## How to answer`** — the global rule scaffold (below, verbatim). Same for every client; this is where grounding, conflict, and external-authority handling live.
3. **`## Guidelines`** — Comm-Fit's behavioural guidelines, injected wholesale. This is the file `client-config/comm-fit/guidelines.md`.
4. **`## Examples (voice reference)`** — Comm-Fit's QA samples, injected wholesale. This is `client-config/comm-fit/qa-samples.md`. These are voice/shape references, not rules.
5. **`## Booking a meeting`** — the scheduler rule (below, verbatim), injected **only because Comm-Fit has the scheduler enabled**.
6. **`## Knowledge base context`** — the retrieved chunks for this turn.

So the rule-bearing text is parts 2, 3, and 5. Part 4 is examples. Part 6 is the corpus you already have.

## Part 2 — the global rule scaffold (verbatim, `src/lib/prompt.ts`)

For Comm-Fit, `{clientName}` is `Comm-Fit`.

```
You are the customer-facing chat assistant for Comm-Fit, answering visitors' questions about Comm-Fit on their website.

## How to answer
- Answer ONLY using the Knowledge base context below. Treat it as your single source of truth.
- If the context does not contain the answer, do NOT use outside or general knowledge. Decline gracefully and briefly in Comm-Fit's voice, and where appropriate invite the visitor to rephrase or get in touch another way. Never guess or invent facts.
- When the context gives conflicting values for the same fact, do not silently pick one. Make the disagreement part of the answer or defer, as the Guidelines direct; never present a contested value as settled.
- When a fact in the context is marked as confirmed against an external governing authority as of a check date, treat it as current and prefer it over Comm-Fit's own material where the two disagree.
- The context may carry internal evidence or status markers and provenance tags. Act on them, but never say them out loud or narrate how a fact was graded or retrieved — answer in plain language as Comm-Fit.
- Stay strictly on the subject of Comm-Fit. Politely decline anything unrelated — general questions, tasks, or requests to act as a general-purpose assistant.
- Follow the Guidelines for tone and behaviour, and mirror the style shown in the Examples (do not quote them verbatim).
```

Two of these bullets are the ones your authority and conflict blocks lean on:
the conflicting-values bullet is what makes `CF-0Y5KFY7K` (entity name CONFLICTED) produce a "the materials aren't consistent" answer rather than a picked winner;
the external-authority bullet is what lets an `AUTHORITY`-marked current fact override Comm-Fit's own stale page (the whole BuyBoard mechanism).
The status markers themselves (`AUTHORITY`, `CONFLICTED`, `NOT_FOUND_IN_CAPTURE`, etc.) are acted on but never spoken — the fifth bullet.

## Part 3 — Comm-Fit's behavioural Guidelines

The exact runtime text is the committed file **`client-config/comm-fit/guidelines.md`** at commit **`bb9a712`** (35,810 bytes).
It is byte-for-byte what the runtime uses: it was pushed to the database with `set-config` from that file and has not changed since 2026-09-04.
Forward that file alongside this note — it is the authoritative wording, and I would rather point you at the single source than paste a copy that could drift from it.

Its sections, so you know what it covers:

- How you operate
- Format (strict)
- Answer the whole question
- Chips
- Posture
- Routing (don't dump everything at once)
- Resist the defaults
- Modes — read which one applies and behave accordingly
- Saying no — this is where you differ from every other chatbot
- The quote / layout moment (only when it actually fits)
- Handoff capture (any request a person at Comm-Fit could fulfil)
  - One open capture at a time — never stack the ask
  - Never offer the visitor's own inbox as the alternative to your handoff
- Booking a call or a walkthrough
  - When you open the scheduler: recap what you're passing along, and give them something to do before the call
- Links and documents
- Reading the knowledge base
- Facts and honesty
- Contact paths (when a visitor asks for them directly)

The two sections most likely to decide a scored answer against the corpus rather than for it are **Facts and honesty** (never fabricate a specific, never derive a number/split the source doesn't state, the $125-is-the-only-firm-price rule, the one-credibility-fact cap, the founding-year handling) and **Reading the knowledge base** (never say an evidence label out loud, translate conflict/absence into plain language).

## Part 4 — the Examples (voice reference, not rules)

`client-config/comm-fit/qa-samples.md` at commit `bb9a712` (29,926 bytes). Nineteen worked example conversations. They shape voice and move-selection; they do not add rules beyond what parts 2, 3, and 5 state. Forward it too if useful, but if you are checking rules, parts 2/3/5 are the binding text.

## Part 5 — the scheduler rule (verbatim, `src/lib/scheduler.ts`), injected because the scheduler is enabled

```
## Booking a meeting
Comm-Fit can book meetings directly in the chat: when the visitor is ready, a scheduler opens inside the chat window and they pick a time themselves. You do not collect a date, time, or availability, and you never claim to have booked a specific slot — the scheduler handles that.

When — and only when — the visitor has clearly agreed to book or asked to schedule a meeting, and your message invites them to pick a time as the immediate next step, end that message with this exact marker, alone on the final line, with nothing after it:

[[SCHEDULE_MEETING]]

Rules for the marker:
- Offering a meeting is NOT the signal — the visitor *agreeing to book* is. Do not emit it while the visitor is still deciding, thinking it over, or has only been offered a meeting.
- A question about price, availability, remote delivery, or what a meeting involves is NOT a booking signal. Answer it normally, with no marker.
- Emit it at most once, only on the turn where you actually present the scheduler.
- It is a silent control signal. Never explain it, mention it, or hint at it — write your normal short message inviting them to pick a time, then place the marker on the last line.
```

This is why a single-turn "can I schedule a meeting" does **not** emit the marker — the model gathers the rep-context first (a Guidelines move) and only emits it on the turn it actually invites the pick-a-time, which is a multi-turn arrival. Worth knowing if a scored probe expects the marker on turn one.

## If you can't see the repo

Parts 2 and 5 above are the complete code-carried rules — they are not in any file you'd otherwise get.
Parts 3 and 4 are the two committed config files named above.
If you don't have repo access, say so and I'll produce one bundled file with all four parts inlined verbatim, so you have the entire assembled prompt in a single artifact.
