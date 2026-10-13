# Reunited Clothing — Test 2 Critique: Issues and Fixes

**2026-10-13 · Matt**

## Summary

A round of live testing on 2026-10-12 (screenshots in `kb/reunited/test_2/`) found Reunited performing noticeably worse than Exactly's other three chatbots.
The reviewer's verdict was "definitely not mitch mode."
Six distinct problems were called out, with timestamps between 10:28 and 10:55.
This document records what each problem actually was, what in the live prompt caused it, what was changed, and what's still open.

Two files were edited: `client-config/reunited/guidelines.md` (the behavior rules the bot follows) and `client-config/reunited/qa-samples.md` (the few-shot examples it's shown).
Both are loaded by the live bot.
The `kb/reunited/` canonicals and test suites referenced below are **not** loaded by the bot — see the dedicated section on that below, since the reviewer's notes raised the question directly.

## The six issues, and what caused each one

### 1. Answers too long

The reviewer's note: "this could get cut 50% — all this answer should be doing is briefly tell them expertise, capabilities; get visitor to go further."

The screenshot in question shows a retail-path opening reply that runs three full paragraphs: factory network and QA, then logistics, then a full paragraph on CAD, 3D design, and live-model fitting — before finally asking one question.

The cause was traced to `guidelines.md`'s routing section, which read: "Don't dump every capability at once — but inside the path they picked, be complete."
"Be complete" was winning out over the stated 200-word cap, and the model was pulling in bullets that belong to the *Brand/DTC* lead-with list (CAD, 3D tools, trend research) even though the visitor was on the *retail buyer* path.
An earlier version of the behavior doc (`kb/reunited/reunited_clothing_behaviour_v0.5.1_mirror_p1.md`, line 85) had the stricter original wording: "Load only the matched path. Do not dump all six."
That line was softened somewhere between that draft and the current `guidelines.md`.

**Fix applied:** reverted to the stricter instruction — load only the matched path's own bullets, never borrow from another path's list, and don't dump every bullet even within the matched path.
`qa-samples.md`'s Example 1 now carries an explicit "wrong reply" callout showing the exact failure mode (borrowing Brand/DTC bullets onto the retail path).

### 2. Punctuation

The reviewer's note: "this sentence needs better punctuation — it's very hard to read and possibly grammatically incorrect."

No single screenshot isolates this cleanly enough to name the exact sentence, but it's a predictable side effect of issue #1.
The longer and more clause-stacked a reply gets, the more likely a run-on or a missing comma becomes.

**Fix applied:** no separate rule was added for this one.
The expectation is that shorter, single-idea-per-sentence replies (a direct consequence of the #1 fix) reduce the run-on risk on their own.
This is worth re-checking once the other fixes are live, rather than patching in isolation.

### 3. Invasive questions

The reviewer's note, on a collaboration inquiry: "terribly invasive. implying that the visitor needs to PROVE they have rights and funding."

The screenshot shows the bot asking, in one turn, as a bulleted list: who's funding the collection, where it's selling, and who holds the rights and approval authority — fired at a visitor who had only just said "I want to see collaborations."

The cause was `guidelines.md`'s onboarding-sequence line for the collaboration path: "who funds the collection and holds the rights, and where it will sell, first."
That line was written as a single step, and the model rendered it as three simultaneous questions.
Nothing in the prompt said these had to be asked one at a time, and nothing gated them on the visitor having actually expressed interest in a collection yet.

**Fix applied:** the onboarding-sequence line now explicitly says to ask funding, rights, and selling channel one at a time across separate turns, and only once the visitor has shown real interest — a role answer like "I'm a talent rep" is not by itself treated as that signal.
Two new `qa-samples.md` examples (23 and 24) show the right shape — one question, gated on interest, asked across turns — next to the wrong shape it replaces.

### 4. Pushing

The reviewer's note: "very long answers that continue to PUSH for answers. i never expressed intent or interest... any visitor would've exited the chatbot and probably the site after the first or second turn."

This shares its root cause with #3 — question-stacking — plus an unprompted Fashionista citation about Lane Bryant and Olivia Culpo volunteered before the visitor asked for any evidence.

The deeper gap here is a rule Reunited never had, even though it already exists for two other Exactly clients.
`client-config/comm-fit/guidelines.md` and `client-config/howorth-francis/guidelines.md` both carry: "One question per turn, placed at the end.
No warmup openers, no throat-clearing, no stacking a second question behind the first."
Comm-Fit's guidelines go further, with a dedicated "never stack the ask" section built from its own earlier testing: ending a turn with multiple asks reads as a form, no matter how reasonable each individual ask is on its own.
Reunited's `guidelines.md` only had the weaker "never two calls to action in one message," which doesn't stop three sub-questions bundled into what still reads, technically, as one call to action.

**Fix applied:** added the same one-question-per-turn rule to `guidelines.md`, worded to explicitly call out bundled sub-questions as a violation even when they're dressed up as a single bulleted ask.

### 5. Booking: contact info before a date, days instead of dates, "too casual"

The reviewer's note: "don't ask for contact info, until they have committed to a date/time... you should be offering dates, not just days. too casual."

This is the one issue where the screenshot was not a deviation from the prompt.
Both `qa-samples.md` (Example 18, already live before this review) and `kb/reunited/Reunited_Canonicals_1-9_v0_3_p1.md` (not live, but reviewed as part of this pass) book in the exact order the reviewer flagged: confirm role, get name, get email, *then* offer times, then mark it booked.
Both also offer day-of-week plus a time ("Tuesday 10am ET"), never a calendar date.
The bot did what both references tell it to do.

**No fix applied yet.** This isn't a bug — it's a deliberate, previously-approved design choice (the booking flow in `qa-samples.md` was part of the original client setup commit, and the canonicals' version was Mitch-approved on 2026-09-28).
Reversing the order, or switching to real calendar dates, is a product decision that changes an already-signed-off flow, not a prompt-drift fix.
It's flagged here for sign-off rather than changed unilaterally.

### 6. Tone ("you have a call — save it for then")

The reviewer's note: asked "what else do you do" after booking, and got a reply she called "shockingly rude."

Neither `guidelines.md` nor the canonicals nor the 27 commercial test cases in `kb/reunited/reunited_clothing_commercial_followup_tests_v0_1.md` and its addendum cover what the bot should do with a question *after* a meeting is already booked.
This isn't prompt drift — it's a genuine coverage gap. Nothing told the bot what to do here, in either direction.

**Fix applied:** added an explicit rule — once a conversation is booked, keep answering questions normally; only point to the call when the visitor is asking about the call itself, or something genuinely needs a live judgment call, never as a way to dodge a question that could just be answered.
`qa-samples.md` Example 25 shows the right shape next to the wrong one.

## Would ingesting the canonicals or test files into the KB have prevented this?

This was asked directly, so it's worth answering precisely rather than folding into the table above.

The short answer is: partially, and not by ingesting them.
`Reunited_Canonicals_1-9_v0_3_p1.md` says explicitly, in its own header, that it is "not loaded by `api/chat.py`: builder QA scripts, not bot content."
Both test files say the same thing about themselves: "Builder QA only; do not ingest as company facts."
None of the three files were ever meant to become retrievable KB chunks.
The real counterfactual isn't "ingest them," it's "run them as acceptance checks before launch," which is also literally what the test file instructs: "Run them against the actual configured mirror after ingestion."

Breaking that down by issue:

- **Issues #1, #3, #4 (length, stacking, pushing):** running the canonicals as a pre-launch check would very likely have caught these.
  Every one of the nine canonical conversations is short, and asks exactly one question per turn, with no exceptions.
  The gap between that style and what shipped is large enough that a side-by-side comparison — or folding tightened versions into `qa-samples.md`, which is what this fix pass did — would have surfaced the drift before a client saw it.
- **Issue #5 (booking order):** no, the canonicals would not have caught this.
  They model the identical order and the identical day-not-date phrasing that got flagged.
  Running them as a check would have passed, because the thing being checked for was the thing that needed to change.
- **Issue #6 (tone after booking):** no, this one is a missing test case, not a missed one.
  None of the 27 commercial follow-up tests, the 3 addendum tests, or the 9 canonicals cover a question asked after booking.

## Files changed

- `client-config/reunited/guidelines.md` — added the one-question-per-turn rule, restored the stricter "load only the matched path" instruction, rewrote the collaboration onboarding sequence to ask funding/rights/selling one at a time and only after a real interest signal, and added the post-booking "keep answering normally" rule.
- `client-config/reunited/qa-samples.md` — added a "wrong reply" callout to Example 1 (path-bullet borrowing), and added three new examples: #23 (collaboration path with no interest signal yet), #24 (funding/rights asked one at a time), and #25 (post-booking question answered, not deflected).

## Open items

1. **Booking order and date format (issue #5).** Needs a product decision, since it reverses a previously-approved flow in both `qa-samples.md` and the Mitch-approved canonicals.
   The options are: keep the current order, or switch to offering times first and collecting name/email once a slot is picked, and switch from day-of-week to an actual calendar date.
2. **Punctuation (issue #2).** No direct fix was made.
   Worth a re-check once the above changes are live, to see whether shorter replies resolved it on their own or whether a dedicated rule is still needed.
3. **Test coverage backfill.** The commercial follow-up test suite and its addendum are strong on pricing/MOQ/timeline discipline but have no case for post-booking behavior, and no case for question-stacking or cross-path bullet-borrowing.
   Worth adding three new test cases there (mirroring the three new `qa-samples.md` examples) so future regressions in this area get caught by the same QA process that already exists for the commercial layer.
